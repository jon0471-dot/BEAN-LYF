"""Acceptance gate: locked Qwen through the production Godot/RPC/runtime path.

No model or runtime is downloaded here. Set all three RIISHE_REAL_* variables
only on a machine that already passes the documented resource preflight.
"""
from __future__ import annotations

import asyncio
import hashlib
import json
import math
import os
import subprocess
import tempfile
import unittest
import urllib.request
from pathlib import Path

from bean_ai.core import AppConfig
from bean_ai.hardware import detect_hardware
from bean_ai.llama_server import (
    LLAMA_CPP_BUILD_NUMBER,
    LLAMA_CPP_SOURCE_COMMIT,
    LlamaCppServerBackend,
    LlamaCppServerConfig,
)
from bean_ai.model_lock import (
    CONVERSION_REVISION,
    GGUF_ARCHITECTURE,
    GGUF_QUANTIZATION,
    MODEL_FILENAME,
    MODEL_REVISION,
    MODEL_SHA256,
    MODEL_REPOSITORY,
    UPSTREAM_LICENSE,
    UPSTREAM_REPOSITORY,
    UPSTREAM_REVISION,
    verify_installed_model,
)
from bean_ai.models import ModelManifest
from bean_ai.system import LocalAIPlatform

ROOT = Path(__file__).resolve().parents[1]
GODOT = os.environ.get("RIISHE_REAL_GODOT_BIN", "")
MODEL_ROOT = os.environ.get("RIISHE_REAL_MODEL_ROOT", "")
LLAMA_SERVER = os.environ.get("RIISHE_REAL_LLAMA_SERVER", "")


@unittest.skipUnless(
    GODOT and MODEL_ROOT and LLAMA_SERVER,
    "real inference acceptance requires RIISHE_REAL_GODOT_BIN, RIISHE_REAL_MODEL_ROOT, and RIISHE_REAL_LLAMA_SERVER",
)
class RiisheGodotRealInferenceAcceptance(unittest.IsolatedAsyncioTestCase):
    def _locked_model(self) -> tuple[Path, ModelManifest, str]:
        root = Path(MODEL_ROOT).expanduser().resolve(strict=True)
        candidates = []
        for manifest_path in root.rglob("*.bean-model.json"):
            manifest = ModelManifest.read(manifest_path)
            if manifest.model_file == MODEL_FILENAME or manifest.sha256 == MODEL_SHA256:
                candidates.append((manifest_path, manifest))
        self.assertEqual(len(candidates), 1, "expected exactly one installed locked Qwen manifest")
        manifest_path, manifest = candidates[0]
        self.assertEqual(manifest.version, MODEL_REVISION)
        self.assertEqual(manifest.sha256, MODEL_SHA256)
        self.assertEqual(manifest.model_file, MODEL_FILENAME)
        self.assertEqual(manifest.architecture, GGUF_ARCHITECTURE)
        self.assertEqual(manifest.model_format.lower(), "gguf")
        self.assertEqual(manifest.runtime, "llama.cpp-server")
        self.assertIn("RIISHE", manifest.capabilities)
        self.assertIn("text", manifest.modalities)
        self.assertEqual(manifest.license_id, UPSTREAM_LICENSE)
        metadata = manifest.metadata or {}
        self.assertEqual(metadata.get("conversion_repository"), MODEL_REPOSITORY)
        self.assertEqual(metadata.get("conversion_repository_revision"), MODEL_REVISION)
        self.assertEqual(metadata.get("upstream_model_id"), UPSTREAM_REPOSITORY)
        self.assertEqual(metadata.get("upstream_revision"), UPSTREAM_REVISION)
        self.assertEqual(metadata.get("upstream_license_id"), UPSTREAM_LICENSE)
        self.assertEqual(metadata.get("conversion_revision"), CONVERSION_REVISION)
        self.assertEqual(metadata.get("quantization"), GGUF_QUANTIZATION)
        expected_bytes = metadata.get("expected_file_bytes")
        self.assertIs(type(expected_bytes), int)
        self.assertGreater(expected_bytes, 0)
        model_path = manifest_path.parent / manifest.model_file
        digest = verify_installed_model(
            model_path, revision=MODEL_REVISION, expected_size=expected_bytes,
            expected_sha256=MODEL_SHA256,
        )
        return root, manifest, digest

    def _resource_preflight(self, model_path: Path, manifest: ModelManifest) -> None:
        hardware = detect_hardware()
        conservative_cpu_floor = max(
            manifest.minimum_ram_bytes,
            math.ceil(model_path.stat().st_size * 1.5) + 2 * 1024**3,
        )
        available = hardware.available_memory_bytes
        if available is None or available < conservative_cpu_floor:
            self.skipTest(
                "real inference unavailable: CPU preflight requires at least "
                f"{conservative_cpu_floor} free bytes; measured {available!r}; no model launch attempted"
            )
        self.assertEqual(manifest.minimum_vram_bytes, 0,
                         "this acceptance harness is explicit CPU mode; use separately reviewed CUDA acceptance otherwise")

    async def _start_platform(self, data_dir: Path) -> LocalAIPlatform:
        platform = LocalAIPlatform(
            AppConfig(data_dir, (Path(MODEL_ROOT).expanduser().resolve(),)),
            llama_server=LlamaCppServerConfig(
                Path(LLAMA_SERVER).expanduser().resolve(strict=True), device_mode="cpu", gpu_layers=0,
                context_size=4096, log_dir=data_dir / "runtime-logs",
            ),
        )
        await platform.start()
        return platform

    async def _godot_run(self, address: str, token: str, label: str, home: Path) -> str:
        home.mkdir(parents=True, exist_ok=True)
        env = os.environ.copy()
        env.update({
            "HOME": str(home), "XDG_DATA_HOME": str(home / ".local" / "share"),
            "XDG_CONFIG_HOME": str(home / ".config"), "XDG_CACHE_HOME": str(home / ".cache"),
            "GODOT_SILENCE_ROOT_WARNING": "1",
        })
        if os.name == "nt":
            env.update({"APPDATA": str(home / "AppData" / "Roaming"),
                        "LOCALAPPDATA": str(home / "AppData" / "Local")})
        result = await asyncio.to_thread(
            subprocess.run,
            [GODOT, "--headless", "--path", str(ROOT / "app"), "--script",
             "res://tests/riishe_real_inference_checks.gd", "--", address, token, label],
            cwd=ROOT, env=env, capture_output=True, text=True, timeout=1800, check=False,
        )
        output = result.stdout + "\n" + result.stderr
        self.assertEqual(result.returncode, 0, output)
        self.assertRegex(output, r"REAL_INFERENCE_GODOT_CHECKS: [1-9][0-9]* passed, 0 failed")
        return output

    async def _assert_server_ready(self, platform: LocalAIPlatform) -> None:
        backend = platform.runtime._backends["llama.cpp-server"]
        status, body = await backend._request_bytes("GET", "/health", None, 5.0)
        self.assertEqual(status, 200, body.decode("utf-8", errors="replace"))
        self.assertEqual(json.loads(body).get("status"), "ok")

    def _assert_pinned_loaded_backend(self, platform: LocalAIPlatform, expected_sha: str) -> None:
        self.assertIsNotNone(platform.runtime)
        backend = platform.runtime._backends.get("llama.cpp-server")
        self.assertIs(type(backend), LlamaCppServerBackend,
                      "real inference mode forbids a fake or substituted provider")
        self.assertIsNotNone(backend._runtime_version)
        self.assertIn(LLAMA_CPP_BUILD_NUMBER, backend._runtime_version)
        self.assertIn(LLAMA_CPP_SOURCE_COMMIT[:7], backend._runtime_version.lower())
        self.assertEqual(backend._runtime_sha256, expected_sha)
        self.assertIsNotNone(backend._process)
        self.assertIsNone(backend._process.returncode)
        self.assertIsNotNone(backend._port)
        self.assertTrue(backend._loaded_key)

    async def test_locked_qwen_streams_through_godot_and_recovers_after_restart(self) -> None:
        self.assertTrue(Path(GODOT).is_file(), "configured official Godot executable must exist")
        model_root, manifest, model_sha = self._locked_model()
        model_path = next(path for path in model_root.rglob(MODEL_FILENAME) if path.is_file())
        self._resource_preflight(model_path, manifest)
        runtime_path = Path(LLAMA_SERVER).expanduser().resolve(strict=True)
        runtime_sha = hashlib.sha256(runtime_path.read_bytes()).hexdigest()
        print(f"REAL_ACCEPTANCE_MODEL_SHA256={model_sha}")
        print(f"REAL_ACCEPTANCE_MODEL_REVISION={manifest.version}")
        print(f"REAL_ACCEPTANCE_RUNTIME_SHA256={runtime_sha}")
        print(f"REAL_ACCEPTANCE_RUNTIME_PIN={LLAMA_CPP_BUILD_NUMBER}/{LLAMA_CPP_SOURCE_COMMIT}")

        with tempfile.TemporaryDirectory(prefix="riishe-real-godot-") as temporary:
            base = Path(temporary)
            platform = await self._start_platform(base / "service-data-1")
            try:
                server = platform.start_rpc()
                with urllib.request.urlopen(server.address + "/health", timeout=3) as response:
                    self.assertEqual(json.loads(response.read()).get("status"), "alive")
                startup_status = platform._rpc_riishe_status({})
                self.assertTrue(startup_status["available"], startup_status["reason"])
                self.assertTrue(startup_status["model_verified"])
                self.assertFalse(startup_status["model_loaded"], "model must be genuinely loaded by generation")
                first_output = await self._godot_run(server.address, server.token, "initial", base / "godot-home")
                self.assertIn("REAL_GENERATION_1_CHARS=", first_output)
                self.assertRegex(first_output, r"REAL_GENERATION_1_CHARS=[1-9][0-9]*")
                self._assert_pinned_loaded_backend(platform, runtime_sha)
                await self._assert_server_ready(platform)
                ready = platform._rpc_riishe_status({})
                self.assertTrue(ready["runtime_identity_verified"] and ready["model_loaded"])
                self.assertTrue(platform.router.resolve("RIISHE", platform.registry,
                                                        platform.runtime._backends.keys()).operational)
                print("REAL_ACCEPTANCE_FIRST_RUN=passed; Godot generation, contextual follow-up, isolation, cancellation, loaded status")
            finally:
                await platform.close()
            self.assertEqual(platform.state.value, "stopped")
            self.assertIsNone(platform.rpc)

            restarted = await self._start_platform(base / "service-data-2")
            try:
                server = restarted.start_rpc()
                with urllib.request.urlopen(server.address + "/health", timeout=3) as response:
                    self.assertEqual(json.loads(response.read()).get("status"), "alive")
                second_output = await self._godot_run(server.address, server.token, "after-restart", base / "godot-home-2")
                self.assertIn("REAL_GENERATION_1_CHARS=", second_output)
                self.assertRegex(second_output, r"REAL_GENERATION_1_CHARS=[1-9][0-9]*")
                self._assert_pinned_loaded_backend(restarted, runtime_sha)
                await self._assert_server_ready(restarted)
                self.assertTrue(restarted._rpc_riishe_status({})["model_loaded"])
                print("REAL_ACCEPTANCE_RESTART_RECOVERY=passed; new service, llama-server, model load, and Godot generation")
            finally:
                await restarted.close()
            self.assertEqual(restarted.state.value, "stopped")


if __name__ == "__main__":
    unittest.main()
