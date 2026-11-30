"""SIMULATED provider tests against a local fake HTTP server only.

These tests never contact OVHcloud and are not hosted API or local-model acceptance.
"""
from __future__ import annotations

import asyncio
import json
import os
import threading
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from unittest.mock import patch

from bean_ai.core import AppConfig
from bean_ai.providers import (
    OVHCloudProviderError,
    OVHCloudQwenProvider,
    select_provider_from_environment,
)
from bean_ai.runtime import InferenceCancelled, InferenceRequest
from bean_ai.system import LocalAIPlatform


class _FakeState:
    def __init__(self) -> None:
        self.requests: list[dict] = []
        self.status = 200
        self.events = [
            {"choices": [{"delta": {"content": "hello "}}]},
            {"choices": [{"delta": {"content": "world"}}]},
            {"choices": [], "usage": {"prompt_tokens": 12, "completion_tokens": 2, "total_tokens": 14}},
        ]
        self.delay = 0.0
        self.lock = threading.Lock()


class _FakeServer:
    def __init__(self, state: _FakeState) -> None:
        class Handler(BaseHTTPRequestHandler):
            def do_POST(self):
                length = int(self.headers.get("Content-Length", "0"))
                raw = self.rfile.read(length)
                with state.lock:
                    state.requests.append({
                        "path": self.path,
                        "authorization": self.headers.get("Authorization", ""),
                        "payload": json.loads(raw),
                    })
                    status = state.status
                    events = list(state.events)
                    delay = state.delay
                if status != 200:
                    self.send_response(status)
                    self.send_header("Content-Type", "application/json")
                    self.end_headers()
                    self.wfile.write(b'{"error":"not surfaced to clients"}')
                    return
                self.send_response(200)
                self.send_header("Content-Type", "text/event-stream")
                self.send_header("Cache-Control", "no-cache")
                self.end_headers()
                import time
                for event in events:
                    if delay:
                        time.sleep(delay)
                    try:
                        self.wfile.write(b"data: " + json.dumps(event).encode() + b"\n\n")
                        self.wfile.flush()
                    except (BrokenPipeError, ConnectionResetError):
                        return
                try:
                    self.wfile.write(b"data: [DONE]\n\n")
                    self.wfile.flush()
                except (BrokenPipeError, ConnectionResetError):
                    pass

            def log_message(self, *_args):
                pass

        self.server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.server.daemon_threads = True
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        self.url = f"http://127.0.0.1:{self.server.server_port}/v1"

    def close(self) -> None:
        self.server.shutdown()
        self.server.server_close()
        self.thread.join(timeout=2)


class SimulatedOVHProviderTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.state = _FakeState()
        self.server = _FakeServer(self.state)
        self.addCleanup(self.server.close)
        self.provider = OVHCloudQwenProvider(
            "fake-secret-never-log", base_url=self.server.url, _allow_test_loopback_http=True,
            max_output_tokens=256, timeout_seconds=3,
        )
        self.request = InferenceRequest(
            model_id="Qwen3.5-9B", prompt="hello", max_tokens=9000,
            messages=({"role": "system", "content": "test"},
                      {"role": "user", "content": "hello"}),
        )

    async def test_stream_maps_tokens_usage_and_caps_request(self):
        events = [event async for event in self.provider.stream("RIISHE", self.request)]
        self.assertEqual([event.kind for event in events], ["started", "token", "token", "done"])
        self.assertEqual("".join(event.text for event in events), "hello world")
        self.assertTrue(events[0].metadata["remote_processing"])
        self.assertEqual(events[-1].metadata["usage_total_tokens"], 14)
        self.assertEqual(self.provider.usage_metadata()["prompt_tokens"], 12)
        self.assertEqual(len(self.state.requests), 1)
        request = self.state.requests[0]
        self.assertEqual(request["path"], "/v1/chat/completions")
        self.assertEqual(request["authorization"], "Bearer fake-secret-never-log")
        self.assertEqual(request["payload"]["model"], "Qwen3.5-9B")
        self.assertEqual(request["payload"]["max_tokens"], 256)
        self.assertTrue(request["payload"]["stream"])
        self.assertTrue(request["payload"]["stream_options"]["include_usage"])

    async def test_readiness_is_no_io_and_token_not_repr_or_error(self):
        self.assertTrue(self.provider.readiness().ready)
        self.assertEqual(self.state.requests, [])
        self.assertNotIn("fake-secret-never-log", repr(self.provider))
        self.state.status = 401
        with self.assertRaises(OVHCloudProviderError) as caught:
            _ = [event async for event in self.provider.stream("RIISHE", self.request)]
        self.assertIn("access token", str(caught.exception))
        self.assertNotIn("fake-secret-never-log", str(caught.exception))
        self.assertEqual(len(self.state.requests), 1)

    async def test_closing_stream_after_started_aborts_and_cleans_request(self):
        self.state.delay = 0.15
        stream = self.provider.stream("RIISHE", self.request)
        first = await anext(stream)
        self.assertEqual(first.kind, "started")
        await stream.aclose()
        self.assertEqual(self.provider._active, {})

    async def test_pre_cancel_makes_no_http_request(self):
        cancel = asyncio.Event()
        cancel.set()
        with self.assertRaises(InferenceCancelled):
            _ = [event async for event in self.provider.stream("RIISHE", self.request, cancel=cancel)]
        self.assertEqual(self.state.requests, [])

    async def test_cancel_aborts_active_http_request(self):
        self.state.delay = 0.15
        cancel = asyncio.Event()

        async def consume():
            async for event in self.provider.stream("RIISHE", self.request, cancel=cancel):
                if event.kind == "token":
                    cancel.set()

        with self.assertRaises(InferenceCancelled):
            await consume()
        self.assertEqual(len(self.state.requests), 1)

    async def test_timeout_is_reported_without_retry(self):
        self.provider.timeout_seconds = 1.0
        self.state.delay = 1.2
        with self.assertRaises(OVHCloudProviderError) as caught:
            _ = [event async for event in self.provider.stream("RIISHE", self.request)]
        self.assertEqual(caught.exception.code, "timeout")
        self.assertEqual(len(self.state.requests), 1)

    async def test_slow_stream_cannot_extend_total_timeout_by_trickling(self):
        self.provider.timeout_seconds = 1.0
        self.state.delay = 0.65
        with self.assertRaises(OVHCloudProviderError) as caught:
            _ = [event async for event in self.provider.stream("RIISHE", self.request)]
        self.assertIn("timeout", caught.exception.code)
        self.assertEqual(len(self.state.requests), 1)

    async def test_context_bound_and_no_automatic_retries(self):
        long_prompt = "p" * (64 * 1024 + 1)
        oversized_prompt = InferenceRequest(
            model_id="Qwen3.5-9B", prompt=long_prompt, max_tokens=3,
            messages=({"role": "system", "content": "test"},
                      {"role": "user", "content": long_prompt}),
        )
        with self.assertRaises(OVHCloudProviderError):
            _ = [event async for event in self.provider.stream("RIISHE", oversized_prompt)]
        self.assertEqual(self.state.requests, [])
        oversized = InferenceRequest(
            model_id="Qwen3.5-9B", prompt="hello", max_tokens=3,
            messages=tuple({"role": "user", "content": "x"} for _ in range(33)),
        )
        with self.assertRaises(OVHCloudProviderError):
            _ = [event async for event in self.provider.stream("RIISHE", oversized)]
        self.state.status = 429
        with self.assertRaises(OVHCloudProviderError) as caught:
            _ = [event async for event in self.provider.stream("RIISHE", self.request)]
        self.assertIn("rate limit or quota", str(caught.exception))
        self.assertEqual(len(self.state.requests), 1)

    async def test_missing_credential_and_fixed_endpoint_validation(self):
        missing = OVHCloudQwenProvider(None, base_url=self.server.url, _allow_test_loopback_http=True)
        self.assertFalse(missing.readiness().ready)
        with self.assertRaises(OVHCloudProviderError):
            _ = [event async for event in missing.stream("RIISHE", self.request)]
        with self.assertRaises(ValueError):
            OVHCloudQwenProvider("secret", base_url="https://attacker.example/v1")
        with self.assertRaises(ValueError):
            OVHCloudQwenProvider("secret", base_url="https://oai.endpoints.kepler.ai.cloud.ovh.net/redirect/v1")
        with self.assertRaises(ValueError):
            OVHCloudQwenProvider("secret", base_url="https://oai.endpoints.kepler.ai.cloud.ovh.net:8443/v1")
        with self.assertRaises(ValueError):
            OVHCloudQwenProvider("secret", max_output_tokens=4097)


class SimulatedRemoteRPCConsentTests(unittest.IsolatedAsyncioTestCase):
    async def test_rpc_requires_remote_consent_and_only_forwards_active_thread_context(self):
        state = _FakeState()
        fake = _FakeServer(state)
        self.addCleanup(fake.close)
        with patch.dict(os.environ, {
            "BEAN_RIISHE_PROVIDER": "ovhcloud",
            "OVH_AI_ENDPOINTS_ACCESS_TOKEN": "simulated-rpc-token",
        }, clear=False):
            root = __import__("tempfile").TemporaryDirectory()
            self.addCleanup(root.cleanup)
            platform = LocalAIPlatform(AppConfig(__import__("pathlib").Path(root.name) / "data", ()))
            await platform.start()
            self.addAsyncCleanup(platform.close)
            platform.riishe_provider = OVHCloudQwenProvider(
                "simulated-rpc-token", base_url=fake.url, _allow_test_loopback_http=True,
            )
            rpc = platform.start_rpc()
            self.addAsyncCleanup(asyncio.to_thread, rpc.stop)

            def call(method: str, params: dict) -> dict:
                from urllib.request import Request, urlopen
                payload = json.dumps({"id": 7, "method": method, "params": params}).encode()
                req = Request(rpc.address + "/rpc", data=payload, method="POST", headers={
                    "Authorization": "Bearer " + rpc.token,
                    "Content-Type": "application/json",
                })
                with urlopen(req, timeout=4) as response:
                    return json.loads(response.read())["result"]

            provider_status = await asyncio.to_thread(call, "riishe.status", {})
            self.assertTrue(provider_status["credential_configured"])
            self.assertNotIn("simulated-rpc-token", json.dumps(provider_status))

            denied = await asyncio.to_thread(call, "riishe.chat.start", {
                "conversation_id": "thread-a", "prompt": "do not send", "history_consent": False,
            })
            self.assertEqual(denied["status"], "denied")
            self.assertEqual(state.requests, [])

            active_context = [
                {"role": "user", "content": "active question"},
                {"role": "assistant", "content": "active answer"},
            ]
            accepted = await asyncio.to_thread(call, "riishe.chat.start", {
                "conversation_id": "thread-a", "prompt": "follow up", "history_consent": False,
                "remote_consent": True, "context_messages": active_context,
            })
            self.assertEqual(accepted["status"], "accepted")
            request_id = accepted["request_id"]
            for _ in range(100):
                result = await asyncio.to_thread(call, "riishe.chat.poll", {
                    "request_id": request_id, "cursor": 0,
                })
                if result["status"] != "running":
                    break
                await asyncio.sleep(0.01)
            self.assertEqual(result["status"], "completed")
            self.assertEqual(len(state.requests), 1)
            sent = state.requests[0]["payload"]["messages"]
            self.assertEqual([item["role"] for item in sent], ["system", "user", "assistant", "user"])
            self.assertEqual([item["content"] for item in sent[1:]], [
                "active question", "active answer", "follow up",
            ])
            self.assertNotIn("other conversation", json.dumps(sent))
            self.assertEqual(tuple(platform.memory.list_conversations()), ())


class ProviderSelectionTests(unittest.TestCase):
    def test_default_local_and_unknown_selection_fails(self):
        prior = os.environ.pop("BEAN_RIISHE_PROVIDER", None)
        try:
            self.assertEqual(select_provider_from_environment(), "local")
            os.environ["BEAN_RIISHE_PROVIDER"] = "OVHcloud"
            self.assertEqual(select_provider_from_environment(), "ovhcloud")
            os.environ["BEAN_RIISHE_PROVIDER"] = "automatic"
            with self.assertRaises(ValueError):
                select_provider_from_environment()
        finally:
            os.environ.pop("BEAN_RIISHE_PROVIDER", None)
            if prior is not None:
                os.environ["BEAN_RIISHE_PROVIDER"] = prior
