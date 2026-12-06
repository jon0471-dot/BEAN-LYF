"""Opt-in real-model integration. Never substitutes a fake for actual inference."""
import asyncio
import json
import os
import tempfile
import unittest
from pathlib import Path

from bean_ai.core import AppConfig
from bean_ai.image_runtime import CreatureVisualBrief, ImageResult, ImageModelLock
from bean_ai.system import LocalAIPlatform


class RealLaxiiInferenceTests(unittest.IsolatedAsyncioTestCase):
    async def test_curated_sd1_checkpoint_generates_decoded_png(self):
        names = ('BEAN_LAXII_MODEL_ROOT', 'BEAN_LAXII_LOCK_JSON',
                 'BEAN_LAXII_CLI', 'BEAN_LAXII_CLI_SHA256')
        if not all(os.environ.get(name) for name in names):
            self.skipTest('Real LAXII model, pinned lock and runtime were not supplied; no fake inference')
        root = Path(os.environ[names[0]])
        lock = ImageModelLock(**json.loads(Path(os.environ[names[1]]).read_text(encoding='utf-8')))
        with tempfile.TemporaryDirectory() as folder:
            config = AppConfig(Path(folder) / 'ai', model_dirs=(root,))
            platform = LocalAIPlatform(config, image_cli=Path(os.environ[names[2]]),
                image_cli_sha256=os.environ[names[3]], image_locks=(lock,),
                image_mode=os.environ.get('BEAN_LAXII_MODE', 'cpu'))
            await platform.start()
            try:
                events = [event async for event in platform.generate_creature_artwork(
                    lock.model_id, CreatureVisualBrief('integration-creature', 'Miso',
                        'small cloud fox with amber eyes'), width=256, height=256, steps=5, seed=42)]
                self.assertIsInstance(events[-1], ImageResult)
                result = events[-1]
                self.assertEqual((result.width, result.height), (256, 256))
                self.assertEqual(result.provenance['model_sha256'], lock.sha256)
                self.assertIn('cloud fox', result.provenance['prompt'])
                self.assertEqual(platform.image_runtime.store.load(result.asset_id), result)
                print('REAL_LAXII_VALIDATED_SHA256=' + result.sha256)
            finally:
                await platform.close()
