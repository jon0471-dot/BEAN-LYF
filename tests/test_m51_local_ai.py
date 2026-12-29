"""M5.1 adapter checks; synthetic GGUF data is not real-model evidence."""
from __future__ import annotations

import asyncio
import hashlib
import json
import os
import signal
import struct
import tempfile
import unittest
from unittest import mock
from pathlib import Path

from bean_ai.conversation import ConversationError, RiiSheConversationService
from bean_ai.core import AppConfig
from bean_ai.gguf import GGUFError, GGUFIdentity, read_gguf_identity
from bean_ai.hardware import HardwareSnapshot
from bean_ai.llama_server import (
    LLAMA_CPP_BUILD_NUMBER,
    LLAMA_CPP_SOURCE_COMMIT,
    LlamaCppServerBackend,
    LlamaCppServerConfig,
    _ModelProcessLock,
    _sse_events,
)
from bean_ai.memory import MemoryStore
from bean_ai.models import ModelManifest, RegisteredModel
from bean_ai.resources import ResourceAdmissionError
from bean_ai.runtime import InferenceError, InferenceRequest, RuntimeEvent
from bean_ai.system import LocalAIPlatform


def _gguf_string(value: str) -> bytes:
    encoded = value.encode("utf-8")
    return struct.pack("<Q", len(encoded)) + encoded


def _synthetic_gguf(architecture: str = "qwen35", file_type: int = 14,
                    context_length: int = 262_144, eos_token_id: int = 1) -> bytes:
    entries = [
        (_gguf_string("general.architecture"), struct.pack("<I", 8), _gguf_string(architecture)),
        (_gguf_string("general.file_type"), struct.pack("<I", 4), struct.pack("<I", file_type)),
        (_gguf_string(f"{architecture}.context_length"), struct.pack("<I", 4), struct.pack("<I", context_length)),
        (_gguf_string("tokenizer.ggml.model"), struct.pack("<I", 8), _gguf_string("qwen")),
        (_gguf_string("tokenizer.ggml.pre"), struct.pack("<I", 8), _gguf_string("qwen2")),
        (_gguf_string("tokenizer.ggml.tokens"), struct.pack("<I", 9),
         struct.pack("<IQ", 8, 2) + _gguf_string("<bos>") + _gguf_string("<eos>")),
        (_gguf_string("tokenizer.chat_template"), struct.pack("<I", 8),
         _gguf_string("{{ messages[0].role }} {{ messages[0].content }}")),
        (_gguf_string("tokenizer.ggml.bos_token_id"), struct.pack("<I", 4), struct.pack("<I", 0)),
        (_gguf_string("tokenizer.ggml.eos_token_id"), struct.pack("<I", 4), struct.pack("<I", eos_token_id)),
    ]
    return (b"GGUF" + struct.pack("<IQQ", 3, 0, len(entries))
            + b"".join(key + kind + value for key, kind, value in entries))


class GGUFIdentityTests(unittest.TestCase):
    def test_reads_only_bounded_identity_metadata(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "fixture.gguf"
            path.write_bytes(_synthetic_gguf())
            identity = read_gguf_identity(path)
        self.assertEqual((identity.architecture, identity.quantization), ("qwen35", "Q4_K_S"))
        self.assertEqual(identity.context_length, 262_144)
        self.assertEqual(identity.tensor_count, 0)  # synthetic header, not an inferable model
        self.assertEqual((identity.tokenizer_model, identity.tokenizer_pre), ("qwen", "qwen2"))
        self.assertEqual((identity.token_count, identity.bos_token_id, identity.eos_token_id), (2, 0, 1))
        self.assertTrue(identity.chat_template_sha256)
        self.assertGreater(identity.chat_template_bytes, 0)

    def test_rejects_token_ids_outside_vocabulary(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "fixture.gguf"
            path.write_bytes(_synthetic_gguf(eos_token_id=2))
            with self.assertRaisesRegex(GGUFError, "EOS token ID"):
                read_gguf_identity(path)

    def test_rejects_truncated_and_unknown_quantization(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "fixture.gguf"
            path.write_bytes(_synthetic_gguf()[:-2])
            with self.assertRaises(GGUFError):
                read_gguf_identity(path)
            path.write_bytes(_synthetic_gguf(file_type=999))
            with self.assertRaisesRegex(GGUFError, "unrecognized file_type"):
                read_gguf_identity(path)


class RuntimeDefaultsTests(unittest.TestCase):
    def test_cli_and_adapter_defaults_use_conservative_4096_context(self) -> None:
        from bean_ai.__main__ import _parser

        parser = _parser()
        chat = parser.parse_args([
            "chat", "--data-dir", "data", "--model-dir", "models", "--llama-server", "llama-server",
            "--conversation-id", "default-context", "--prompt", "hello",
        ])
        serve = parser.parse_args([
            "serve", "--data-dir", "data", "--model-dir", "models", "--connection-file", "connection.json",
        ])
        infer = parser.parse_args([
            "infer", "--data-dir", "data", "--model-dir", "models", "--specialist", "RIISHE",
            "--model-id", "riishe-qwen35-9b-q4km", "--prompt", "hello",
        ])
        self.assertEqual(chat.context_size, 4096)
        self.assertEqual(serve.context_size, 4096)
        self.assertEqual(infer.context_size, 4096)
        self.assertEqual(LlamaCppServerConfig("llama-server").context_size, 4096)


class InferenceRequestChatValidationTests(unittest.TestCase):
    def test_chat_messages_and_generation_options_are_validated(self) -> None:
        request = InferenceRequest(
            "test-qwen", "latest prompt", messages=({"role": "user", "content": "hello"},),
            top_p=0.8, stop=("END",), seed=7,
        )
        request.validate()
        with self.assertRaises(ValueError):
            InferenceRequest("test-qwen", "", messages=({"role": [], "content": "hello"},)).validate()
        with self.assertRaises(ValueError):
            InferenceRequest("test-qwen", "", messages=({"role": "tool", "content": "hello"},)).validate()
        with self.assertRaises(ValueError):
            InferenceRequest("test-qwen", "hello", top_p=0).validate()


class LlamaServerAdapterTests(unittest.IsolatedAsyncioTestCase):
    def _registered_fixture(self, root: Path, *, arch: str = "qwen35") -> RegisteredModel:
        model_path = root / "model.gguf"
        model_path.write_bytes(_synthetic_gguf(architecture=arch))
        digest = hashlib.sha256(model_path.read_bytes()).hexdigest()
        manifest = ModelManifest.from_dict({
            "model_id": "riishe-qwen", "version": "fixture-1", "model_file": model_path.name,
            "sha256": digest, "architecture": arch, "model_format": "gguf",
            "modalities": ["text"], "capabilities": ["RIISHE"], "license_id": "Apache-2.0",
            "source": "https://huggingface.co/Qwen/Qwen3.5-9B", "publisher": "Qwen",
            "runtime": "llama.cpp-server", "minimum_ram_bytes": 1024, "minimum_vram_bytes": 0,
            "metadata": {
                "quantization": "Q4_K_S", "upstream_model_id": "Qwen/Qwen3.5-9B",
                "upstream_revision": "c202236235762e1c871ad0ccb60c8ee5ba337b9a",
                "conversion_source": "operator-verified conversion", "conversion_revision": "operator-verified revision",
            },
        })
        return RegisteredModel(manifest, root, model_path, digest)

    async def test_same_model_has_single_per_user_process_lock_and_releases_cleanly(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            model = root / "locked-model.gguf"
            model.write_bytes(b"test-only placeholder; this lock test never loads it")
            with mock.patch("bean_ai.llama_server.tempfile.gettempdir", return_value=directory):
                first = _ModelProcessLock.acquire(model)
                try:
                    with self.assertRaises(OSError):
                        _ModelProcessLock.acquire(model)
                finally:
                    first.release()
                second = _ModelProcessLock.acquire(model)
                second.release()

    def test_server_environment_preserves_windows_system_root_and_excludes_secrets(self) -> None:
        with mock.patch.dict(os.environ, {"SYSTEMROOT": r"C:\Windows", "PRIVATE_TOKEN": "excluded"}, clear=True):
            self.assertEqual(LlamaCppServerBackend._minimal_environment(), {"SYSTEMROOT": r"C:\Windows"})

    @unittest.skipUnless(os.environ.get("BEAN_LLAMA_CPP_SERVER"), "pinned llama-server integration executable not configured")
    async def test_real_server_model_load_failure_is_reaped_and_restartable(self) -> None:
        """Negative real-process check only: the synthetic header is not inferable."""
        executable = Path(os.environ["BEAN_LLAMA_CPP_SERVER"]).resolve(strict=True)
        original_spawn = asyncio.create_subprocess_exec
        children = []

        async def capture_spawn(*args, **kwargs):
            child = await original_spawn(*args, **kwargs)
            children.append(child)
            return child

        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            registered = self._registered_fixture(root)
            identity = read_gguf_identity(registered.model_path)
            backend = LlamaCppServerBackend(LlamaCppServerConfig(
                executable, device_mode="cpu", context_size=4096,
                startup_timeout_seconds=10, shutdown_timeout_seconds=2,
            ))
            with mock.patch("bean_ai.llama_server.asyncio.create_subprocess_exec", side_effect=capture_spawn):
                for _attempt in range(2):
                    with self.assertRaisesRegex(InferenceError, "exited during startup") as failure:
                        await backend._ensure_started(registered, identity)
                    self.assertIn("failed to load model", str(failure.exception))
                    self.assertEqual(len(children), _attempt + 1)
                    self.assertIsNotNone(children[-1].returncode)
                    self.assertFalse(backend._process)
                    self.assertIsNone(backend._port)
                    self.assertIsNone(backend._model_process_lock)
                    self.assertNotIn("listening on", backend._logs().lower())
            await backend.close()
            self.assertIsNone(backend._process)
            self.assertIsNone(backend._port)

    async def test_version_probe_requires_both_build_and_source_pin(self) -> None:
        config = LlamaCppServerConfig("unused")
        backend = LlamaCppServerBackend(config)
        backend._resolve_executable = lambda: str(Path(__file__).resolve())
        outputs = [
            f"version: 1.1.0-dev (build 12853, commit {LLAMA_CPP_SOURCE_COMMIT[:9]})",
            f"version: 1.1.0-dev (build 12854, commit 00000000)",
            f"version: 1.1.0-dev (build 12854, commit {LLAMA_CPP_SOURCE_COMMIT[:9]})",
        ]

        async def probe(args: list[str], timeout: float = 15.0):
            text = outputs.pop(0)
            return type("Probe", (), {"returncode": 0, "stdout": text, "stderr": ""})()

        backend._run_probe = probe
        with self.assertRaisesRegex(InferenceError, "build mismatch"):
            await backend._verify_runtime()
        with self.assertRaisesRegex(InferenceError, "build mismatch"):
            await backend._verify_runtime()
        await backend._verify_runtime()
        self.assertIn("build 12854", backend._runtime_version)
        self.assertIn(LLAMA_CPP_SOURCE_COMMIT[:7], backend._runtime_version)

    async def test_runtime_binary_hash_is_pinned_for_backend_lifetime(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            executable = Path(directory) / "llama-server"
            executable.write_bytes(b"trusted pinned runtime test bytes")
            executable.chmod(0o755)
            backend = LlamaCppServerBackend(LlamaCppServerConfig(executable))

            async def probe(args: list[str], timeout: float = 15.0):
                if args != ["--version"]:
                    raise AssertionError(args)
                text = f"version: 1.1.0-dev (build 12854, commit {LLAMA_CPP_SOURCE_COMMIT[:9]})"
                return type("Probe", (), {"returncode": 0, "stdout": text, "stderr": ""})()

            backend._run_probe = probe
            await backend._verify_runtime()
            self.assertEqual(backend._runtime_sha256, hashlib.sha256(executable.read_bytes()).hexdigest())
            executable.write_bytes(b"changed after verification")
            with self.assertRaisesRegex(InferenceError, "changed after this platform verified"):
                await backend._verify_runtime()

    async def test_model_identity_and_declared_quantization_must_match(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            registered = self._registered_fixture(root)
            backend = LlamaCppServerBackend(LlamaCppServerConfig("unused"))
            identity = await backend._validate_model(registered)
            self.assertEqual(identity.architecture, "qwen35")
            wrong = self._registered_fixture(root, arch="not-supported")
            with self.assertRaisesRegex(InferenceError, "Unsupported GGUF architecture"):
                await backend._validate_model(wrong)

    async def test_http_client_connects_to_loopback_with_bounded_json(self) -> None:
        observed: dict[str, object] = {}

        async def handle(reader: asyncio.StreamReader, writer: asyncio.StreamWriter) -> None:
            request_line = await reader.readline()
            headers: dict[str, str] = {}
            while line := await reader.readline():
                if line in {b"\r\n", b"\n"}:
                    break
                key, _, value = line.partition(b":")
                headers[key.decode().lower()] = value.decode().strip()
            length = int(headers.get("content-length", "0"))
            observed["request_line"] = request_line.decode().strip()
            observed["host"] = headers.get("host")
            observed["authorization"] = headers.get("authorization")
            observed["body"] = await reader.readexactly(length) if length else b""
            body = b"{\"ok\":true}"
            writer.write(b"HTTP/1.1 200 OK\r\nContent-Length: " + str(len(body)).encode()
                         + b"\r\nConnection: close\r\n\r\n" + body)
            await writer.drain()
            writer.close()
            await writer.wait_closed()

        server = await asyncio.start_server(handle, "127.0.0.1", 0)
        backend = LlamaCppServerBackend(LlamaCppServerConfig("unused"))
        backend._port = server.sockets[0].getsockname()[1]
        try:
            status, body = await backend._request_bytes("POST", "/v1/test", {"prompt": "local"}, 2.0)
        finally:
            server.close()
            await server.wait_closed()
        self.assertEqual(status, 200)
        self.assertEqual(body, b"{\"ok\":true}")
        self.assertEqual(observed["request_line"], "POST /v1/test HTTP/1.1")
        self.assertEqual(observed["host"], f"127.0.0.1:{backend._port}")
        self.assertIsNone(observed["authorization"])
        self.assertEqual(observed["body"], b'{"prompt":"local"}')

    async def test_windows_shutdown_requests_ctrl_break_before_force_kill(self) -> None:
        class FakeProcess:
            pid = 1234
            returncode = None

            def __init__(self) -> None:
                self.signals: list[int] = []
                self.terminated = False

            def send_signal(self, value: int) -> None:
                self.signals.append(value)
                self.returncode = 0

            def terminate(self) -> None:
                self.terminated = True

            async def wait(self) -> int:
                return self.returncode or 0

        backend = LlamaCppServerBackend(LlamaCppServerConfig("unused"))
        process = FakeProcess()
        backend._process = process  # type: ignore[assignment]
        expected_signal = 1
        with mock.patch("bean_ai.llama_server.os.name", "nt"), mock.patch.object(
            signal, "CTRL_BREAK_EVENT", expected_signal, create=True,
        ):
            await backend._stop_process()
        self.assertEqual(process.signals, [expected_signal])
        self.assertFalse(process.terminated)
        self.assertIsNone(backend._process)

    async def test_server_logs_are_unique_and_capture_offload_counts(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            backend = LlamaCppServerBackend(LlamaCppServerConfig("unused", log_dir=directory))
            backend._open_log_file()
            log_path = Path(backend._log_path)
            reader = asyncio.StreamReader()
            reader.feed_data(b"llm_load_tensors: offloaded 32/32 layers to GPU\n")
            reader.feed_eof()
            await backend._pump_logs(reader, "stderr")
            backend._close_log_file()
            self.assertEqual((backend._gpu_layers_reported, backend._gpu_layers_total), (32, 32))
            self.assertIn("offloaded 32/32 layers to GPU", log_path.read_text(encoding="utf-8"))
            with self.assertRaises(FileExistsError):
                log_path.open("x", encoding="utf-8")

    async def test_command_uses_only_loopback_and_explicit_cpu_mode(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            registered = self._registered_fixture(Path(directory))
            backend = LlamaCppServerBackend(LlamaCppServerConfig("unused"))
            backend._resolve_executable = lambda: "/trusted/llama-server"
            argv = backend._command(registered)
            self.assertEqual(argv[argv.index("--host") + 1], "127.0.0.1")
            self.assertEqual(argv[argv.index("--port") + 1], "0")
            self.assertEqual(argv[argv.index("--device") + 1], "none")
            self.assertEqual(argv[argv.index("--n-gpu-layers") + 1], "0")
            self.assertIn("--no-webui", argv)

    async def test_props_must_report_pinned_build_model_and_context(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            registered = self._registered_fixture(Path(directory))
            backend = LlamaCppServerBackend(LlamaCppServerConfig("unused", context_size=8192))
            props = {
                "build_info": f"{LLAMA_CPP_BUILD_NUMBER}-{LLAMA_CPP_SOURCE_COMMIT[:7]}",
                "model_path": str(registered.model_path),
                "model_alias": registered.manifest.model_id,
                "default_generation_settings": {"n_ctx": 8192},
            }
            backend._validate_loaded_props(props, registered)
            props["build_info"] = "b1-deadbeef"
            with self.assertRaisesRegex(InferenceError, "build identity"):
                backend._validate_loaded_props(props, registered)

    async def test_stream_maps_local_sse_to_token_and_completion_events(self) -> None:
        class FakeWriter:
            def close(self) -> None:
                pass

            async def wait_closed(self) -> None:
                pass

        with tempfile.TemporaryDirectory() as directory:
            registered = self._registered_fixture(Path(directory))
            backend = LlamaCppServerBackend(LlamaCppServerConfig("unused"))
            backend._runtime_version = f"{LLAMA_CPP_BUILD_NUMBER} {LLAMA_CPP_SOURCE_COMMIT[:7]}"

            async def validate(_registered):
                return GGUFIdentity(3, "qwen35", "Q4_K_S", 262_144, 0)

            async def start(_registered, _identity):
                return None

            async def count(_messages, _model_id, _deadline):
                return 5

            backend._validate_model = validate
            backend._ensure_started = start
            backend._count_prompt_tokens = count
            backend._wait_task = asyncio.get_running_loop().create_future()
            payload = (b'data: {"id":"fake-id","choices":[{"delta":{"content":"hello"}}]}\n\n'
                       b"data: [DONE]\n\n")
            reader = asyncio.StreamReader()
            reader.feed_data(payload)
            reader.feed_eof()

            async def fake_open(*args, **kwargs):
                return reader, FakeWriter(), 200, {"content-length": str(len(payload))}

            backend._open_http = fake_open
            request = InferenceRequest(
                registered.manifest.model_id, "hello", messages=({"role": "user", "content": "hello"},),
            )
            try:
                events = [event async for event in backend.stream(
                    registered, request, "request-1", asyncio.Event(),
                )]
            finally:
                backend._wait_task.cancel()
                await asyncio.gather(backend._wait_task, return_exceptions=True)
            self.assertEqual([event.kind for event in events], ["started", "token", "done"])
            self.assertEqual(events[1].text, "hello")
            self.assertEqual(events[-1].metadata["input_tokens"], 5)
            self.assertTrue(events[0].metadata["local_only"])

    async def test_cuda_requires_device_specific_inventory_and_positive_layers(self) -> None:
        with self.assertRaises(ValueError):
            LlamaCppServerConfig("unused", device_mode="cuda", gpu_layers=0)
        config = LlamaCppServerConfig("unused", device_mode="cuda", gpu_layers=4)
        hardware = HardwareSnapshot("test", "x86_64", 8, 16_000, 8_000, (), ())
        backend = LlamaCppServerBackend(config, hardware)
        backend._resolve_executable = lambda: str(Path(__file__).resolve())

        async def version_probe(args: list[str], timeout: float = 15.0):
            return type("Probe", (), {
                "returncode": 0,
                "stdout": f"version: {LLAMA_CPP_BUILD_NUMBER} (commit {LLAMA_CPP_SOURCE_COMMIT[:7]})",
                "stderr": "",
            })()

        backend._run_probe = version_probe
        with self.assertRaisesRegex(ResourceAdmissionError, "no NVIDIA CUDA-capable GPU"):
            await backend._verify_runtime()


class SSETests(unittest.IsolatedAsyncioTestCase):
    async def test_sse_data_lines_and_done_are_decoded(self) -> None:
        async def chunks():
            yield b"data: {\"id\":\"a\",\n"
            yield b"data: \"choices\":[]}\r\n\r\ndata: [DONE]\r\n\r\n"

        events = [event async for event in _sse_events(chunks(), 4096)]
        self.assertEqual(events, ['{"id":"a",\n"choices":[]}', "[DONE]"])

    async def test_sse_event_bound_is_enforced(self) -> None:
        async def chunks():
            yield b"data: " + b"x" * 1_048_580 + b"\n\n"

        with self.assertRaisesRegex(InferenceError, "SSE line"):
            _ = [event async for event in _sse_events(chunks(), 2_000_000)]


class ConversationConsentTests(unittest.IsolatedAsyncioTestCase):
    async def test_history_is_loaded_and_saved_only_when_this_call_approves(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            memory = MemoryStore(Path(directory) / "memory.sqlite")
            requests: list[InferenceRequest] = []

            async def fake_stream(specialist: str, request: InferenceRequest, **kwargs):
                requests.append(request)
                yield RuntimeEvent("started", "request-1", model_id=request.model_id)
                yield RuntimeEvent("token", "request-1", text="answer", model_id=request.model_id)
                yield RuntimeEvent("done", "request-1", model_id=request.model_id)

            service = RiiSheConversationService(memory, fake_stream)
            first = [event async for event in service.stream_turn(
                model_id="riishe-qwen", conversation_id="thread-1", prompt="first", user_approved_history=True,
            )]
            self.assertTrue(first[-1].metadata["memory_persisted"])
            second = [event async for event in service.stream_turn(
                model_id="riishe-qwen", conversation_id="thread-1", prompt="second", user_approved_history=False,
            )]
            self.assertFalse(second[-1].metadata["memory_persisted"])
            self.assertEqual([m["content"] for m in requests[1].messages], [
                service.DEFAULT_SYSTEM_PROMPT, "second",
            ])
            third = [event async for event in service.stream_turn(
                model_id="riishe-qwen", conversation_id="thread-1", prompt="third", user_approved_history=True,
            )]
            self.assertTrue(third[-1].metadata["memory_persisted"])
            self.assertEqual([m["content"] for m in requests[2].messages], [
                service.DEFAULT_SYSTEM_PROMPT, "first", "answer", "third",
            ])
            memory.close()

    async def test_empty_explicit_system_prompt_is_rejected(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            memory = MemoryStore(Path(directory) / "memory.sqlite")

            async def never_stream(*args, **kwargs):
                yield RuntimeEvent("done", "unused")

            service = RiiSheConversationService(memory, never_stream)
            with self.assertRaises(ConversationError):
                _ = [event async for event in service.stream_turn(
                    model_id="riishe-qwen", conversation_id="thread", prompt="hello", system_prompt="",
                )]
            memory.close()

    async def test_platform_chat_uses_only_registered_riishe_route(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            base = Path(directory)
            model_dir = base / "models"
            model_dir.mkdir()
            model_path = model_dir / "model.gguf"
            model_path.write_bytes(_synthetic_gguf())
            digest = hashlib.sha256(model_path.read_bytes()).hexdigest()
            manifest = ModelManifest.from_dict({
                "model_id": "riishe-qwen", "version": "fixture-1", "model_file": model_path.name,
                "sha256": digest, "architecture": "qwen35", "model_format": "gguf",
                "modalities": ["text"], "capabilities": ["RIISHE"], "license_id": "Apache-2.0",
                "source": "https://huggingface.co/Qwen/Qwen3.5-9B", "publisher": "Qwen",
                "runtime": "llama.cpp-server", "minimum_ram_bytes": 1024, "minimum_vram_bytes": 0,
                "metadata": {
                    "quantization": "Q4_K_S", "upstream_model_id": "Qwen/Qwen3.5-9B",
                    "upstream_revision": "c202236235762e1c871ad0ccb60c8ee5ba337b9a",
                    "conversion_source": "fixture", "conversion_revision": "fixture",
                },
            })
            (model_dir / "model.bean-model.json").write_text(
                json.dumps(manifest.to_dict()), encoding="utf-8",
            )
            platform = LocalAIPlatform(
                AppConfig(base / "data", (model_dir,)),
                llama_server=LlamaCppServerConfig("unused"),
            )
            await platform.start()
            backend = platform.runtime._backends["llama.cpp-server"]

            async def fake_backend_stream(registered, request, request_id, cancel):
                self.assertEqual(request.messages[-1]["content"], "hello RIISHE")
                yield RuntimeEvent("started", request_id, model_id=request.model_id)
                yield RuntimeEvent("token", request_id, text="answer", model_id=request.model_id)
                yield RuntimeEvent("done", request_id, model_id=request.model_id)

            backend.stream = fake_backend_stream
            try:
                events = [event async for event in platform.stream_chat(
                    conversation_id="thread", prompt="hello RIISHE", user_approved_history=False,
                )]
                self.assertEqual([event.kind for event in events], ["started", "token", "done"])
                self.assertFalse(events[-1].metadata["memory_persisted"])
            finally:
                await platform.close()



class SpecialistConversationRoutingTests(unittest.IsolatedAsyncioTestCase):
    async def test_giftz_uses_its_own_route_and_default_system_prompt(self):
        with tempfile.TemporaryDirectory() as folder:
            memory = MemoryStore(Path(folder) / "memory.sqlite")
            selected = []

            async def fake_stream(specialist_id, request, *, cancel=None, queue_timeout=None):
                selected.append(specialist_id)
                self.assertEqual(specialist_id, "GIFTZ")
                self.assertIn("programming", request.messages[0]["content"].lower())
                yield RuntimeEvent("started", "request", model_id="giftz-test")
                yield RuntimeEvent("token", "request", text="def answer(): pass", model_id="giftz-test")
                yield RuntimeEvent("done", "request", model_id="giftz-test")

            try:
                service = RiiSheConversationService(memory, fake_stream)
                events = [event async for event in service.stream_turn(
                    specialist_id="GIFTZ", model_id="giftz-test",
                    conversation_id="giftz-thread", prompt="Write a function",
                )]
                self.assertEqual(selected, ["GIFTZ"])
                self.assertEqual([event.kind for event in events], ["started", "token", "done"])
                self.assertEqual(events[-1].metadata["memory_persisted"], False)
            finally:
                memory.close()


if __name__ == "__main__":
    unittest.main()
