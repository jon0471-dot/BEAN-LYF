"""Local artifact workflow tests. All weights/PNG bytes here are synthetic, not inference."""
import hashlib
import json
import struct
import tempfile
import unittest
from pathlib import Path

from bean_ai.image_install import install_local_checkpoint, verify_safetensors_container
from bean_ai.image_runtime import (CreatureVisualBrief, GeneratedImageStore, ImageError,
                                   ImageModelLock, ImageProvenance, ImageRequest, PINNED_RUNTIME_REVISION)
from bean_ai.models import ModelRegistry
from tests.test_image_runtime import png


def synthetic_container():
    header = json.dumps({"weight": {"dtype": "F32", "shape": [1], "data_offsets": [0, 4]}}).encode()
    return struct.pack('<Q', len(header)) + header + b'\x00' * 4


def lock_for(data):
    return ImageModelLock('sd1-test', '1.0', hashlib.sha256(data).hexdigest(), 'example-publisher',
        'hf://example/sd1@' + 'a'*40, 'creativeml-openrail-m', minimum_ram_bytes=4096)


class InstallTests(unittest.TestCase):
    def test_explicit_license_local_copy_restart_and_existing_data_preserved(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            source = root / 'provided.safetensors'
            data = synthetic_container()
            source.write_bytes(data)
            models = root / 'models'
            registry = ModelRegistry([models])
            lock = lock_for(data)
            with self.assertRaises(ImageError):
                install_local_checkpoint(source, models, registry, lock)
            self.assertFalse(models.exists())
            registered = install_local_checkpoint(source, models, registry, lock, license_accepted=True)
            self.assertEqual(registered.model_path.read_bytes(), data)
            self.assertEqual(source.read_bytes(), data)
            self.assertEqual(registered.manifest.source, lock.source)
            self.assertEqual(registered.manifest.license_id, lock.license_id)
            self.assertEqual(install_local_checkpoint(source, models, registry, lock, license_accepted=True), registered)
            reopened = ModelRegistry([models])
            self.assertEqual(reopened.register(registered.root / 'model.bean-model.json').verified_sha256, lock.sha256)
            registered.model_path.write_bytes(b'changed')
            with self.assertRaises(Exception):
                install_local_checkpoint(source, models, ModelRegistry([models]), lock, license_accepted=True)
            self.assertEqual(registered.model_path.read_bytes(), b'changed')

    def test_bad_hash_header_offsets_and_symlink_rejected_without_install(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            source = root / 'provided.safetensors'
            data = synthetic_container()
            source.write_bytes(data)
            models = root / 'models'
            wrong = lock_for(data + b'x')
            with self.assertRaises(ImageError):
                install_local_checkpoint(source, models, ModelRegistry([models]), wrong, license_accepted=True)
            self.assertEqual(list(models.iterdir()), [])
            source.write_bytes(b'not a safetensors file')
            with self.assertRaises(ImageError):
                verify_safetensors_container(source)
            invalid = json.dumps({"weight": {"dtype": "F32", "shape": [1], "data_offsets": [0, 999]}}).encode()
            source.write_bytes(struct.pack('<Q', len(invalid)) + invalid + b'\x00' * 4)
            with self.assertRaises(ImageError):
                verify_safetensors_container(source)
            source.unlink()
            source.symlink_to(root / 'elsewhere.safetensors')
            with self.assertRaises(ImageError):
                install_local_checkpoint(source, models, ModelRegistry([models]), wrong, license_accepted=True)

    def test_visual_brief_and_generated_provenance_never_approve_portrait(self):
        brief = CreatureVisualBrief('companion-1', 'Miso', 'small cloud fox with amber eyes')
        request = ImageRequest.from_brief('sd1-test', brief, width=64, height=64, steps=5)
        self.assertIn('small cloud fox', request.prompt)
        self.assertEqual(request.brief_companion_id, 'companion-1')
        for bad in (CreatureVisualBrief('../bad', 'Miso', 'fox'),
                    CreatureVisualBrief('c', 'x' * 49, 'fox'),
                    CreatureVisualBrief('c', 'Miso', 'x' * 1201)):
            with self.assertRaises(ImageError):
                bad.prompt()
        with tempfile.TemporaryDirectory() as folder:
            store = GeneratedImageStore(Path(folder))
            provenance = ImageProvenance(request.prompt, request.model_id, '1.0', 'a'*64,
                PINNED_RUNTIME_REVISION, request.seed, request.steps, 12345678.0,
                request.brief_companion_id)
            result = store.accept(png(), 64, 64, provenance)
            self.assertEqual(result.origin, 'generated-unapproved')
            self.assertEqual(store.load(result.asset_id).provenance['prompt'], request.prompt)
            self.assertEqual(store.load(result.asset_id).provenance['model_sha256'], 'a'*64)
            self.assertEqual(store.load(result.asset_id).provenance['brief_companion_id'], 'companion-1')
            repeat = ImageProvenance(request.prompt, request.model_id, '1.0', 'a'*64,
                PINNED_RUNTIME_REVISION, request.seed, request.steps, 12345679.0,
                request.brief_companion_id)
            self.assertEqual(store.accept(png(), 64, 64, repeat), result)
            other = ImageProvenance('different prompt', request.model_id, '1.0', 'a'*64,
                PINNED_RUNTIME_REVISION, request.seed, request.steps, 12345680.0,
                request.brief_companion_id)
            with self.assertRaises(ImageError):
                store.accept(png(), 64, 64, other)
            self.assertEqual(store.load(result.asset_id), result)
