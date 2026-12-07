"""Opt-in real-model integration. Never substitutes a fake for actual inference."""
import json
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from bean_ai.core import AppConfig
from bean_ai.image_runtime import (
    PINNED_RUNTIME_REVISION,
    CreatureVisualBrief,
    ImageModelLock,
    ImageResult,
)
from bean_ai.system import LocalAIPlatform

_REQUIRED_ENV = (
    "BEAN_LAXII_MODEL_ROOT",
    "BEAN_LAXII_LOCK_JSON",
    "BEAN_LAXII_CLI",
    "BEAN_LAXII_CLI_SHA256",
)


def _real_inference_environment() -> dict[str, str]:
    values = {name: os.environ.get(name, "") for name in _REQUIRED_ENV}
    if not any(values.values()):
        raise unittest.SkipTest(
            "Real LAXII model, pinned lock and native runtime were not supplied; no fake inference"
        )
    missing = [name for name, value in values.items() if not value]
    if missing:
        raise RuntimeError(
            "Real LAXII integration configuration is incomplete; missing: " + ", ".join(missing)
        )
    return values


class RealLaxiiInferenceTests(unittest.IsolatedAsyncioTestCase):
    def test_partial_configuration_is_not_silently_skipped(self):
        with patch.dict(os.environ, {name: "" for name in _REQUIRED_ENV}, clear=False):
            os.environ[_REQUIRED_ENV[0]] = r"C:\local\models"
            with self.assertRaisesRegex(RuntimeError, "configuration is incomplete"):
                _real_inference_environment()

    def test_absent_configuration_is_an_explicit_skip(self):
        with patch.dict(os.environ, {name: "" for name in _REQUIRED_ENV}, clear=False):
            with self.assertRaises(unittest.SkipTest):
                _real_inference_environment()

    async def test_curated_sd1_checkpoint_generates_decoded_png(self):
        config_values = _real_inference_environment()
        root = Path(config_values["BEAN_LAXII_MODEL_ROOT"])
        lock = ImageModelLock(
            **json.loads(Path(config_values["BEAN_LAXII_LOCK_JSON"]).read_text(encoding="utf-8"))
        )
        with tempfile.TemporaryDirectory() as folder:
            config = AppConfig(Path(folder) / "ai", model_dirs=(root,))
            platform = LocalAIPlatform(
                config,
                image_cli=Path(config_values["BEAN_LAXII_CLI"]),
                image_cli_sha256=config_values["BEAN_LAXII_CLI_SHA256"],
                image_locks=(lock,),
                image_mode=os.environ.get("BEAN_LAXII_MODE", "cpu"),
            )
            await platform.start()
            try:
                self.assertIsNotNone(platform.image_runtime)
                backend = platform.image_runtime.backend
                self.assertTrue(
                    backend.proof_eligible,
                    "Real LAXII acceptance requires the hash-matching pinned native runtime; "
                    "Python scripts and synthetic CLI shims cannot establish inference proof.",
                )
                events = [
                    event
                    async for event in platform.generate_creature_artwork(
                        lock.model_id,
                        CreatureVisualBrief(
                            "integration-creature", "Miso", "small cloud fox with amber eyes"
                        ),
                        width=256,
                        height=256,
                        steps=5,
                        seed=42,
                    )
                ]
                self.assertTrue(events, "The native runtime returned no generation events")
                self.assertIsInstance(events[-1], ImageResult)
                result = events[-1]
                self.assertEqual((result.width, result.height), (256, 256))
                self.assertEqual(result.origin, "generated-unapproved")
                self.assertEqual(result.provenance["model_sha256"], lock.sha256)
                self.assertEqual(result.provenance["runtime_revision"], PINNED_RUNTIME_REVISION)
                self.assertIn("cloud fox", result.provenance["prompt"])
                self.assertEqual(platform.image_runtime.store.load(result.asset_id), result)
                route = platform.router.resolve("LAXII", platform.registry, {"sd-cli"})
                self.assertEqual(route.status, "operational")
                self.assertEqual(route.model.verified_sha256, lock.sha256)
                print("REAL_LAXII_VALIDATED_SHA256=" + result.sha256)
            finally:
                await platform.close()
