"""RIISHE local RPC integration tests; generation uses a deterministic test double."""
from __future__ import annotations

import asyncio
import json
import signal
import subprocess
import sys
import tempfile
import time
import unittest
import uuid
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

from bean_ai.core import AppConfig
from bean_ai.runtime import InferenceCancelled, RuntimeEvent
from bean_ai.system import LocalAIPlatform


class RiisheRPCIntegrationTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self) -> None:
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.config = AppConfig(self.root / "data", (self.root / "models",))

    @staticmethod
    def _rpc(address: str, token: str, method: str, params: dict | None = None) -> dict:
        body = json.dumps({"id": "test", "method": method, "params": params or {}}).encode()
        request = Request(
            address + "/rpc", data=body, method="POST",
            headers={"Authorization": "Bearer " + token, "Content-Type": "application/json"},
        )
        with urlopen(request, timeout=3) as response:
            return json.loads(response.read())

    async def _call(self, server, method: str, params: dict | None = None) -> dict:
        return await asyncio.to_thread(self._rpc, server.address, server.token, method, params)

    async def test_service_status_and_history_api_require_explicit_consent(self) -> None:
        platform = LocalAIPlatform(self.config)
        await platform.start()
        server = platform.start_rpc()
        try:
            health = await asyncio.to_thread(urlopen, server.address + "/health", timeout=3)
            with health:
                self.assertEqual(json.loads(health.read())["status"], "alive")

            def malformed_request() -> int:
                request = Request(
                    server.address + "/rpc", data=b"{not-json", method="POST",
                    headers={"Authorization": "Bearer " + server.token,
                             "Content-Type": "application/json"},
                )
                try:
                    urlopen(request, timeout=3)
                except HTTPError as error:
                    return error.code
                return 0

            self.assertEqual(await asyncio.to_thread(malformed_request), 400)
            def unknown_request() -> int:
                request = Request(
                    server.address + "/rpc",
                    data=json.dumps({"id": "unknown", "method": "not.a.real.method", "params": {}}).encode(),
                    method="POST", headers={"Authorization": "Bearer " + server.token,
                                             "Content-Type": "application/json"},
                )
                try:
                    urlopen(request, timeout=3)
                except HTTPError as error:
                    return error.code
                return 0

            self.assertEqual(await asyncio.to_thread(unknown_request), 404)
            status = await self._call(server, "riishe.status")
            self.assertEqual(status["result"]["specialist"], "RIISHE")
            self.assertFalse(status["result"]["available"])
            self.assertFalse(status["result"]["operational"])
            self.assertEqual(status["result"]["model_install_state"], "missing")
            self.assertIn("not installed", status["result"]["reason"])
            rejected = await self._call(server, "riishe.chat.start", {
                "conversation_id": "no-model", "prompt": "must not fabricate", "history_consent": False,
            })
            self.assertEqual(rejected["result"]["status"], "unavailable")

            platform.memory.save_conversation_message("thread-a", "user", "private question", approved=True)
            platform.memory.save_conversation_message("thread-b", "user", "second thread", approved=True)
            denied = await self._call(server, "riishe.conversations.list", {"history_consent": False})
            self.assertEqual(denied["result"]["status"], "denied")
            listed = await self._call(server, "riishe.conversations.list", {"history_consent": True})
            self.assertEqual(
                {item["conversation_id"] for item in listed["result"]["conversations"]},
                {"thread-a", "thread-b"},
            )
            unread = await self._call(server, "riishe.conversations.get", {
                "conversation_id": "thread-a", "history_consent": False,
            })
            self.assertEqual(unread["result"]["status"], "denied")
            read = await self._call(server, "riishe.conversations.get", {
                "conversation_id": "thread-a", "history_consent": True,
            })
            self.assertEqual(read["result"]["messages"][0]["content"], "private question")
            switched = await self._call(server, "riishe.conversations.get", {
                "conversation_id": "thread-b", "history_consent": True,
            })
            self.assertEqual(switched["result"]["messages"][0]["content"], "second thread")
            no_confirm = await self._call(server, "riishe.conversations.delete", {
                "conversation_id": "thread-a", "history_consent": True, "confirmed": False,
            })
            self.assertEqual(no_confirm["result"]["status"], "denied")
            deleted = await self._call(server, "riishe.conversations.delete", {
                "conversation_id": "thread-a", "history_consent": True, "confirmed": True,
            })
            self.assertEqual(deleted["result"]["deleted_messages"], 1)
            self.assertEqual(platform.memory.list_conversations()[0]["conversation_id"], "thread-b")
        finally:
            await platform.close()

    async def test_invalid_riishe_manifest_is_reported_distinct_from_missing_model(self) -> None:
        model_root = self.config.model_dirs[0]
        model_root.mkdir(parents=True, exist_ok=True)
        (model_root / "riishe-qwen35-invalid.bean-model.json").write_text("{invalid", encoding="utf-8")
        platform = LocalAIPlatform(self.config)
        await platform.start()
        server = platform.start_rpc()
        try:
            status = await self._call(server, "riishe.status")
            result = status["result"]
            self.assertEqual(result["model_install_state"], "invalid")
            self.assertIn("failed verification", result["reason"])
            self.assertFalse(result["available"])
        finally:
            await platform.close()

    async def test_chat_jobs_stream_events_and_propagate_cancel(self) -> None:
        platform = LocalAIPlatform(self.config)
        await platform.start()
        server = platform.start_rpc()
        calls: list[tuple[str, str, bool]] = []

        def available(_params):
            return {
                "specialist": "RIISHE", "available": True, "operational": False,
                "route_status": "configured_unverified", "model_installed": True,
                "model_verified": True, "runtime_configured": True,
                "model_loaded": False, "generation_active": False, "reason": "",
            }

        async def fake_stream_chat(*, conversation_id, prompt, user_approved_history, max_tokens, cancel):
            calls.append((conversation_id, prompt, user_approved_history))
            yield RuntimeEvent("started", "mock-request", model_id="test-model")
            yield RuntimeEvent("token", "mock-request", text="x" * 1_100_000, model_id="test-model")
            if prompt == "cancel me":
                while not cancel.is_set():
                    await asyncio.sleep(0.005)
                raise InferenceCancelled("cancelled by test")
            yield RuntimeEvent("token", "mock-request", text="response", model_id="test-model")
            yield RuntimeEvent("done", "mock-request", model_id="test-model")

        platform._rpc_riishe_status = available
        platform.stream_chat = fake_stream_chat
        try:
            invalid = await self._call(server, "riishe.chat.start", {
                "conversation_id": "thread-1", "prompt": "  ", "history_consent": False,
            })
            self.assertEqual(invalid["result"]["status"], "error")

            accepted = await self._call(server, "riishe.chat.start", {
                "conversation_id": "thread-1", "prompt": "hello", "history_consent": True,
            })
            request_id = accepted["result"]["request_id"]
            self.assertEqual(len(request_id), 32)
            cursor = 0
            events = []
            for _ in range(100):
                polled = await self._call(server, "riishe.chat.poll", {
                    "request_id": request_id, "cursor": cursor,
                })
                result = polled["result"]
                events.extend(result["events"])
                cursor = result["cursor"]
                if result["status"] != "running" and not result["has_more"]:
                    break
                await asyncio.sleep(0.01)
            self.assertEqual(result["status"], "completed")
            streamed = "".join(event["text"] for event in events)
            self.assertEqual(len(streamed), 1_100_008)
            self.assertTrue(streamed.endswith("response"))
            self.assertEqual(calls[-1], ("thread-1", "hello", True))
            await self._call(server, "riishe.chat.close", {"request_id": request_id})

            accepted_cancel = await self._call(server, "riishe.chat.start", {
                "conversation_id": "thread-2", "prompt": "cancel me", "history_consent": False,
            })
            cancel_id = accepted_cancel["result"]["request_id"]
            await asyncio.sleep(0.03)
            canceled = await self._call(server, "riishe.chat.cancel", {"request_id": cancel_id})
            self.assertTrue(canceled["result"]["cancelled"])
            for _ in range(100):
                polled = await self._call(server, "riishe.chat.poll", {
                    "request_id": cancel_id, "cursor": 0,
                })
                if polled["result"]["status"] != "running":
                    break
                await asyncio.sleep(0.01)
            self.assertEqual(polled["result"]["status"], "cancelled")
            self.assertEqual(calls[-1], ("thread-2", "cancel me", False))
        finally:
            await platform.close()

    async def test_serve_command_publishes_authenticated_loopback_and_cleans_connection_file(self) -> None:
        connection_file = self.root / "ui" / "connection.json"
        process_options = {}
        if sys.platform == "win32":
            process_options["creationflags"] = subprocess.CREATE_NEW_PROCESS_GROUP
        process = subprocess.Popen(
            [sys.executable, "-m", "bean_ai", "serve", "--data-dir", str(self.root / "service-data"),
             "--model-dir", str(self.root / "empty-models"), "--connection-file", str(connection_file)],
            cwd=Path(__file__).resolve().parents[1], stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True,
            **process_options,
        )
        try:
            deadline = time.monotonic() + 8
            while time.monotonic() < deadline and process.poll() is None and not connection_file.exists():
                await asyncio.sleep(0.02)
            self.assertTrue(connection_file.is_file(), "service did not publish its connection metadata")
            connection = json.loads(connection_file.read_text(encoding="utf-8"))
            self.assertTrue(connection["url"].startswith("http://127.0.0.1:"))
            self.assertTrue(connection["token"])
            status = await asyncio.to_thread(
                self._rpc, connection["url"], connection["token"], "riishe.status", {},
            )
            self.assertFalse(status["result"]["available"])
            creature_id = str(uuid.uuid4())
            identity = {
                "contract": "bean.creature.identity", "schema_version": 1,
                "creature_id": creature_id, "profile_schema": 3, "life_revision": 1,
                "name": "Restart specimen", "description": "Disposable service-restart fixture",
            }
            physical = {"needs": {}, "development": {}, "habitat_id": "restart-habitat"}
            life_event = {
                "schema_version": 1, "event_id": str(uuid.uuid4()), "sequence": 1,
                "creature_id": creature_id, "kind": "life.snapshot",
                "payload": {"identity": identity, "physical": physical},
            }
            self._rpc(connection["url"], connection["token"], "creature.sync.apply", {
                "contract_version": 1, "event": life_event,
            })
            knowledge_event = {
                "schema_version": 1, "event_id": str(uuid.uuid4()), "sequence": 2,
                "creature_id": creature_id, "kind": "knowledge.add",
                "payload": {"item_id": str(uuid.uuid4()), "source": "restart acceptance",
                            "text": "Persist once across service restarts", "owner_confirmed": True},
            }
            # Deliberately do not record the successful response as a client
            # acknowledgement. After restart, replay the same durable outbox
            # event as the lost-ack retry path would.
            self._rpc(connection["url"], connection["token"], "creature.sync.apply", {
                "contract_version": 1, "event": knowledge_event,
            })
            with self.assertRaises(HTTPError):
                await asyncio.to_thread(
                    self._rpc, connection["url"], "invalid-token", "riishe.status", {},
                )
        finally:
            if process.poll() is None:
                if sys.platform == "win32" and hasattr(signal, "CTRL_BREAK_EVENT"):
                    process.send_signal(signal.CTRL_BREAK_EVENT)
                else:
                    process.terminate()
            stdout, stderr = await asyncio.to_thread(process.communicate, timeout=8)
        self.assertEqual(process.returncode, 0, stderr)
        self.assertFalse(connection_file.exists())
        self.assertNotIn(connection["token"], stdout + stderr)
        with self.assertRaises(URLError):
            await asyncio.to_thread(urlopen, connection["url"] + "/health", timeout=2)

        restarted = subprocess.Popen(
            [sys.executable, "-m", "bean_ai", "serve", "--data-dir", str(self.root / "service-data"),
             "--model-dir", str(self.root / "empty-models"), "--connection-file", str(connection_file)],
            cwd=Path(__file__).resolve().parents[1], stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True,
            **process_options,
        )
        try:
            deadline = time.monotonic() + 8
            while time.monotonic() < deadline and restarted.poll() is None and not connection_file.exists():
                await asyncio.sleep(0.02)
            self.assertTrue(connection_file.is_file(), "service did not republish connection metadata after restart")
            new_connection = json.loads(connection_file.read_text(encoding="utf-8"))
            self.assertNotEqual(new_connection["token"], connection["token"])
            restarted_status = await asyncio.to_thread(
                self._rpc, new_connection["url"], new_connection["token"], "riishe.status", {},
            )
            self.assertFalse(restarted_status["result"]["available"])
            replay = await asyncio.to_thread(
                self._rpc, new_connection["url"], new_connection["token"], "creature.sync.apply",
                {"contract_version": 1, "event": knowledge_event},
            )
            self.assertEqual(replay["result"]["status"], "success")
            self.assertTrue(replay["result"]["duplicate"], "replayed lost acknowledgement must be idempotent")
            brain = await asyncio.to_thread(
                self._rpc, new_connection["url"], new_connection["token"], "creature.brain.get",
                {"contract_version": 1, "creature_id": creature_id},
            )
            self.assertEqual(brain["result"]["last_sequence"], 2)
            self.assertEqual(len(brain["result"]["brain"]["knowledge"]), 1)
            self.assertEqual(brain["result"]["brain"]["knowledge"][0]["id"], knowledge_event["payload"]["item_id"])
        finally:
            if restarted.poll() is None:
                if sys.platform == "win32" and hasattr(signal, "CTRL_BREAK_EVENT"):
                    restarted.send_signal(signal.CTRL_BREAK_EVENT)
                else:
                    restarted.terminate()
            restart_stdout, restart_stderr = await asyncio.to_thread(restarted.communicate, timeout=8)
        self.assertEqual(restarted.returncode, 0, restart_stderr)
        self.assertNotIn(new_connection["token"], restart_stdout + restart_stderr)
        self.assertFalse(connection_file.exists())


if __name__ == "__main__":
    unittest.main()
