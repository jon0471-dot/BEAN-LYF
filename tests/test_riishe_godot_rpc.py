"""Integration mode: production Godot/RPC/runtime route with a test-only runtime backend."""
from __future__ import annotations

import asyncio
import hashlib
import json
import os
import re
import subprocess
import tempfile
import unittest
import urllib.error
import urllib.request
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

from bean_ai.core import AppConfig
from bean_ai.runtime import InferenceCancelled, RuntimeEvent
from bean_ai.system import LocalAIPlatform


class _IntegrationOnlyRuntimeBackend:
    """Injected at the runtime backend seam; never registered in production."""

    backend_id = "llama.cpp-server"

    def __init__(self) -> None:
        self.config = SimpleNamespace(executable=os.sys.executable)
        self._runtime_version = "integration-only fake; not llama.cpp"
        self._loaded_key = None
        self.requests = []

    async def stream(self, registered, request, request_id, cancel):
        self.requests.append((request.prompt, tuple(dict(item) for item in request.messages)))
        yield RuntimeEvent("started", request_id, model_id=request.model_id)
        if request.prompt == "cancel this test turn":
            while not cancel.is_set():
                await asyncio.sleep(0.005)
            raise InferenceCancelled("test-only cancellation")
        if request.prompt == "malformed empty completion":
            yield RuntimeEvent("done", request_id, model_id=request.model_id)
            return
        yield RuntimeEvent("token", request_id, text="RIISHE test ", model_id=request.model_id)
        await asyncio.sleep(0.02)
        yield RuntimeEvent("token", request_id, text="stream complete.", model_id=request.model_id)
        yield RuntimeEvent("done", request_id, model_id=request.model_id)

    async def close(self):
        return None

ROOT = Path(__file__).resolve().parents[1]
GODOT = os.environ.get("RIISHE_GODOT_BIN", "")


@unittest.skipUnless(GODOT and Path(GODOT).is_file(), "official Godot binary not configured")
class RiisheGodotRPCIntegrationTests(unittest.IsolatedAsyncioTestCase):
    async def test_real_creature_brain_godot_client_syncs_recovers_and_isolates(self) -> None:
        with tempfile.TemporaryDirectory(prefix="bean-creature-godot-rpc-") as temporary:
            base = Path(temporary)
            platform = LocalAIPlatform(AppConfig(base / "data", (base / "models",)))
            await platform.start()
            server = platform.start_rpc()
            try:
                home = base / "godot-home"
                home.mkdir()
                env = os.environ.copy()
                env.update({
                    "HOME": str(home), "XDG_DATA_HOME": str(home / ".local" / "share"),
                    "XDG_CONFIG_HOME": str(home / ".config"), "XDG_CACHE_HOME": str(home / ".cache"),
                    "GODOT_SILENCE_ROOT_WARNING": "1",
                })
                result = await asyncio.to_thread(
                    subprocess.run,
                    [GODOT, "--headless", "--path", str(ROOT / "app"), "--script",
                     "res://tests/creature_brain_rpc_checks.gd", "--", server.address, server.token],
                    cwd=ROOT, env=env, capture_output=True, text=True, timeout=180, check=False,
                )
                self.assertEqual(result.returncode, 0, result.stdout + "\\n" + result.stderr)
                self.assertIn("CREATURE GODOT RPC CHECKS:", result.stdout)
                self.assertIn("0 failed", result.stdout)
            finally:
                await platform.close()

    async def test_real_frontend_client_streams_displays_switches_and_deletes(self) -> None:
        with tempfile.TemporaryDirectory(prefix="riishe-godot-rpc-") as temporary:
            base = Path(temporary)
            model_dir = base / "test-model"
            model_dir.mkdir()
            model_path = model_dir / "test-only-fixture.gguf"
            model_path.write_bytes(b"TEST FIXTURE ONLY: never parsed, loaded, or used for inference")
            digest = hashlib.sha256(model_path.read_bytes()).hexdigest()
            manifest = {
                "model_id": "riishe-test-fixture", "version": "test-only-1",
                "model_file": model_path.name, "sha256": digest,
                "architecture": "test-fixture", "model_format": "gguf",
                "modalities": ["text"], "capabilities": ["RIISHE"],
                "license_id": "test-only", "source": "test fixture; no upstream model",
                "publisher": "BEAN LYF tests", "runtime": "llama.cpp-server",
                "minimum_ram_bytes": 1, "minimum_vram_bytes": 0, "metadata": {},
            }
            (model_dir / "test.bean-model.json").write_text(json.dumps(manifest), encoding="utf-8")
            injected_backend = _IntegrationOnlyRuntimeBackend()
            platform = LocalAIPlatform(AppConfig(base / "data", (model_dir,)))
            # Replace only the production llama.cpp backend constructor while the real
            # composition root, specialist router, InferenceRuntime, conversation
            # service, authenticated RPC server, and Godot client remain unchanged.
            with patch("bean_ai.system.LlamaCppServerBackend", return_value=injected_backend):
                platform.llama_server_config = object()
                await platform.start()
            server = platform.start_rpc()
            platform.memory.save_conversation_message(
                "seed-thread", "user", "seed history", approved=True,
            )
            try:
                with urllib.request.urlopen(server.address + "/health", timeout=3) as response:
                    self.assertEqual(json.loads(response.read())["status"], "alive")
                denied = urllib.request.Request(
                    server.address + "/rpc", data=b'{"method":"riishe.status","params":{}}',
                    headers={"Authorization": "Bearer invalid"}, method="POST",
                )
                with self.assertRaises(urllib.error.HTTPError) as unauthorized:
                    urllib.request.urlopen(denied, timeout=3)
                self.assertEqual(unauthorized.exception.code, 401)
                malformed = urllib.request.Request(
                    server.address + "/rpc", data=b"{not-json",
                    headers={"Authorization": "Bearer " + server.token,
                             "Content-Type": "application/json"}, method="POST",
                )
                with self.assertRaises(urllib.error.HTTPError) as bad_request:
                    urllib.request.urlopen(malformed, timeout=3)
                self.assertEqual(bad_request.exception.code, 400)

                env = os.environ.copy()
                home = base / "godot-home"
                home.mkdir()
                env.update({
                    "HOME": str(home), "XDG_DATA_HOME": str(home / ".local" / "share"),
                    "XDG_CONFIG_HOME": str(home / ".config"), "XDG_CACHE_HOME": str(home / ".cache"),
                    "GODOT_SILENCE_ROOT_WARNING": "1",
                })
                result = await asyncio.to_thread(
                    subprocess.run,
                    [GODOT, "--headless", "--path", str(ROOT / "app"), "--script",
                     "res://tests/riishe_rpc_client_checks.gd", "--", server.address, server.token],
                    cwd=ROOT, env=env, capture_output=True, text=True, timeout=180, check=False,
                )
                self.assertEqual(result.returncode, 0, result.stdout + "\n" + result.stderr)
                self.assertIn("RIISHE FRONTEND RPC CHECKS:", result.stdout)
                self.assertIn("0 failed", result.stdout)
                self.assertEqual(platform.memory.conversation("seed-thread"), ())
                match = re.search(r"^GENERATED_CONVERSATION_ID=([a-f0-9]{32})$", result.stdout, re.MULTILINE)
                self.assertIsNotNone(match, result.stdout)
                persisted_turn = platform.memory.conversation(match.group(1))
                self.assertEqual([message["role"] for message in persisted_turn],
                                 ["user", "assistant", "user", "assistant"])
                self.assertEqual(persisted_turn[-1]["content"], "RIISHE test stream complete.")
                requests = injected_backend.requests
                first = next(messages for prompt, messages in requests
                             if prompt == "hello through the real frontend")
                followup = next(messages for prompt, messages in requests
                                if prompt == "contextual follow-up")
                isolated = next(messages for prompt, messages in requests
                                if prompt == "independent isolated prompt")
                self.assertEqual([item["role"] for item in first], ["system", "user"])
                self.assertIn("hello through the real frontend", [item["content"] for item in followup])
                self.assertNotIn("hello through the real frontend", [item["content"] for item in isolated])
                self.assertIn("cancel this test turn", [prompt for prompt, _ in requests])
            finally:
                await platform.close()
            self.assertEqual(platform.state.value, "stopped")
            self.assertIsNone(platform.rpc)


if __name__ == "__main__":
    unittest.main()
