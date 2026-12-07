"""LAXII foundation: synthetic PNGs and fake executable are NOT model inference proof."""
import asyncio
import hashlib
import json
import os
import stat
import struct
import tempfile
import unittest
import zlib
from pathlib import Path

from bean_ai.core import AppConfig
from bean_ai.system import LocalAIPlatform
from bean_ai.image_runtime import (GeneratedImageStore, ImageError, ImageModelLock, ImageProgress,
    ImageRequest, ImageResult, LocalImageRuntime, StableDiffusionCliBackend, decode_png, verify_model)
from bean_ai.models import ModelRegistry, sha256_file
from bean_ai.resources import ResourceManager
from bean_ai.runtime import InferenceCancelled, InferenceUnavailable, InferenceRequest
from bean_ai.specialists import SpecialistRouter


def chunk(tag, data):
    return struct.pack('>I', len(data)) + tag + data + struct.pack('>I', zlib.crc32(tag + data))


def png(width=64, height=64, *, filter_byte=0):
    pixels = (bytes([filter_byte]) + bytes(width * 3)) * height
    return (b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', width, height, 8, 2, 0, 0, 0)) +
            chunk(b'IDAT', zlib.compress(pixels)) + chunk(b'IEND', b''))


def fixture(folder, *, architecture='sd1', model_format='safetensors', license_id='creativeml-openrail-m',
            runtime='sd-cli', modalities=None, capabilities=None, corrupt=False,
            minimum_vram_bytes=0, cpu_fallback_ram_bytes=0):
    root = Path(folder)
    model = root / 'model.safetensors'
    model.write_bytes(b'fake weights; not a real model')
    sha = sha256_file(model)
    source = 'hf://example/checkpoint@' + 'a' * 40
    manifest = {'model_id': 'sd1-test', 'version': '1', 'model_file': model.name, 'sha256': sha,
        'architecture': architecture, 'model_format': model_format, 'modalities': modalities or ['image'],
        'capabilities': capabilities or ['LAXII'], 'license_id': license_id,
        'source': source, 'publisher': 'example', 'runtime': runtime, 'minimum_ram_bytes': 1024,
        'minimum_vram_bytes': minimum_vram_bytes, 'metadata': {'cpu_fallback_ram_bytes': cpu_fallback_ram_bytes}}
    (root / 'test.bean-model.json').write_text(json.dumps(manifest), encoding='utf-8')
    lock = ImageModelLock('sd1-test', '1', sha, 'example', source, license_id,
                          minimum_ram_bytes=1024, minimum_vram_bytes=minimum_vram_bytes,
                          cpu_fallback_ram_bytes=cpu_fallback_ram_bytes)
    registry = ModelRegistry([root])
    registered = registry.register(root / 'test.bean-model.json')
    if corrupt:
        model.write_bytes(b'changed')
    return registry, registered, lock


class NativeInferenceProofTests(unittest.TestCase):
    def test_scripted_test_executable_cannot_establish_operational_proof(self):
        with tempfile.TemporaryDirectory() as folder:
            script = Path(folder) / "fake-sd-cli"
            script.write_text("#!/usr/bin/env python3\\nprint('synthetic only')\\n", encoding="utf-8")
            script.chmod(script.stat().st_mode | stat.S_IXUSR)
            backend = StableDiffusionCliBackend(script, sha256_file(script))
            self.assertFalse(backend.proof_eligible)

    def test_changed_native_binary_cannot_establish_operational_proof(self):
        with tempfile.TemporaryDirectory() as folder:
            executable = Path(folder) / "sd-cli.exe"
            pe = bytearray(0x84)
            pe[:2] = b"MZ"
            pe[0x3C:0x40] = (0x80).to_bytes(4, "little")
            pe[0x80:0x84] = b"PE\\0\\0"
            executable.write_bytes(pe)
            backend = StableDiffusionCliBackend(executable, sha256_file(executable))
            self.assertTrue(backend.proof_eligible)
            executable.write_bytes(bytes(pe) + b"changed")
            self.assertFalse(backend.proof_eligible)


class ImageValidationTests(unittest.TestCase):
    def test_request_rejects_unsafe_or_oversized_inputs(self):
        ImageRequest('sd1-test', 'small fox').validate()
        for kwargs in ({'prompt': ' '}, {'prompt': 'x' * 4097}, {'prompt': 'a\x00b'},
                       {'width': 65}, {'width': 2048}, {'height': 0}, {'width': True},
                       {'steps': 51}, {'seed': -1}, {'seed': True}):
            with self.subTest(kwargs=kwargs), self.assertRaises(ImageError):
                ImageRequest('sd1-test', **{'prompt': 'fox', **kwargs}).validate()
        with self.assertRaises(ValueError):
            InferenceRequest('sd1-test', 'text', max_tokens=0).validate()

    def test_png_full_decode_and_corruption_limits(self):
        good = png()
        self.assertEqual(decode_png(good, 64, 64), (64, 64))
        for data in (b'', good[:-1], good + b'x', good.replace(b'IHDR', b'JHDR'),
                     png(64, 64, filter_byte=7), png(1024, 1024), good + b'x' * (16 * 1024 * 1024)):
            with self.subTest(data=data[:20]), self.assertRaises(ImageError):
                decode_png(data, 64, 64)
        with self.assertRaises(ImageError):
            decode_png(good, 128, 64)

    def test_generated_asset_hash_persistence_and_import_separation(self):
        with tempfile.TemporaryDirectory() as folder:
            store = GeneratedImageStore(Path(folder))
            image = png()
            result = store.accept(image, 64, 64)
            self.assertEqual(result.sha256, hashlib.sha256(image).hexdigest())
            self.assertEqual(result.origin, 'generated-unapproved')
            self.assertEqual(GeneratedImageStore(Path(folder)).load(result.asset_id), result)
            self.assertIn('generated/laxii/', result.relative_path)
            self.assertEqual(store.accept(image, 64, 64), result)
            store.verify(result).write_bytes(b'corrupt')
            with self.assertRaises(ImageError):
                store.load(result.asset_id)
            with self.assertRaises(ImageError):
                store.accept(image, 64, 64)

    def test_generated_folder_symlink_is_not_followed(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            (root / 'assets').mkdir()
            (root / 'imported').mkdir()
            (root / 'assets' / 'generated').symlink_to(root / 'imported', target_is_directory=True)
            with self.assertRaises(ImageError):
                GeneratedImageStore(root / 'assets').accept(png(), 64, 64)
            self.assertEqual(list((root / 'imported').iterdir()), [])

    def test_model_lock_format_license_modality_and_integrity(self):
        with tempfile.TemporaryDirectory() as folder:
            registry, model, lock = fixture(folder)
            verify_model(model, lock)
            self.assertEqual(SpecialistRouter().resolve('LAXII', registry, {'sd-cli'}).status, 'configured_unverified')
            with self.assertRaises(ImageError):
                verify_model(model, ImageModelLock(lock.model_id, lock.version, lock.sha256, lock.publisher,
                    lock.source, 'unknown', minimum_ram_bytes=1024))
            for key, value in [('model_format', 'gguf'), ('architecture', 'flux'),
                               ('runtime', 'llama.cpp-cli'), ('modalities', ['text']),
                               ('capabilities', ['RIISHE'])]:
                with tempfile.TemporaryDirectory() as other:
                    _, item, _ = fixture(other, **{key: value})
                    with self.subTest(key=key), self.assertRaises(InferenceUnavailable):
                        verify_model(item, lock)
            model.model_path.write_bytes(b'tampered')
            self.assertNotEqual(registry.registered_integrity(model), model.verified_sha256)


class ImageLifecycleTests(unittest.IsolatedAsyncioTestCase):
    async def test_missing_lock_model_and_text_backend_never_run(self):
        with tempfile.TemporaryDirectory() as folder:
            registry, _, lock = fixture(folder)
            backend = StableDiffusionCliBackend(Path(folder) / 'missing', '0' * 64)
            resources = ResourceManager(1024 * 1024, None)
            runtime = LocalImageRuntime(registry, resources, backend, (), GeneratedImageStore(Path(folder) / 'assets'))
            with self.assertRaises(InferenceUnavailable):
                async for _ in runtime.generate(ImageRequest('sd1-test', 'fox')): pass
            runtime.locks = (lock,)
            with self.assertRaises(InferenceUnavailable):
                async for _ in runtime.generate(ImageRequest('sd1-test', 'fox')): pass
            self.assertEqual(resources.snapshot().active_requests, 0)
            await runtime.close()

    async def test_gpu_fallback_requires_locked_cpu_budget(self):
        with tempfile.TemporaryDirectory() as folder:
            registry, model, lock = fixture(folder, minimum_vram_bytes=2048, cpu_fallback_ram_bytes=4096)
            backend = StableDiffusionCliBackend(Path(folder) / 'missing', '0' * 64, mode='cuda')
            runtime = LocalImageRuntime(registry, ResourceManager(8192, None), backend, (lock,),
                                        GeneratedImageStore(Path(folder) / 'assets'))
            # With no measured GPU, verified CPU requirements are admitted, but no binary is executed.
            with self.assertRaises(InferenceUnavailable):
                async for _ in runtime.generate(ImageRequest('sd1-test', 'fox')): pass
            runtime.locks = (ImageModelLock(lock.model_id, lock.version, lock.sha256, lock.publisher,
                lock.source, lock.license_id, minimum_ram_bytes=1024, minimum_vram_bytes=2048),)
            with self.assertRaises(InferenceUnavailable):
                async for _ in runtime.generate(ImageRequest('sd1-test', 'fox')): pass
            await runtime.close()

    async def test_fake_cli_success_cancel_and_resource_cleanup(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            registry, model, lock = fixture(root)
            script = root / ('fake-sd-cli.py' if os.name == 'nt' else 'fake-sd-cli')
            encoded = png().hex()
            script.write_text('#!/usr/bin/env python3\nimport pathlib,sys,time\na=sys.argv\n'
                'assert a[a.index("--backend")+1]=="cpu"\n'
                'assert a[a.index("--model")+1].endswith("model.safetensors")\n'
                f'pathlib.Path(a[a.index("--output")+1]).write_bytes(bytes.fromhex("{encoded}"))\n', encoding='utf-8')
            script.chmod(script.stat().st_mode | stat.S_IXUSR)
            backend = StableDiffusionCliBackend(script, sha256_file(script))
            resources = ResourceManager(1024 * 1024, None, 1)
            store = GeneratedImageStore(root / 'assets')
            runtime = LocalImageRuntime(registry, resources, backend, (lock,), store)
            events = [event async for event in runtime.generate(ImageRequest('sd1-test', 'fox', width=64, height=64))]
            self.assertIsInstance(events[0], ImageProgress)
            self.assertIsInstance(events[-1], ImageResult)
            self.assertEqual(store.load(events[-1].asset_id), events[-1])
            self.assertEqual(resources.snapshot().active_requests, 0)
            self.assertEqual(SpecialistRouter().resolve('LAXII', registry, {'sd-cli'}).status, 'configured_unverified')
            # Fake test output never marks the specialist operational.
            script.write_text('#!/usr/bin/env python3\nimport time\ntime.sleep(30)\n')
            backend.sha256 = sha256_file(script)
            cancel = asyncio.Event()
            async def consume():
                return [event async for event in runtime.generate(ImageRequest('sd1-test', 'fox', width=64, height=64), cancel)]
            task = asyncio.create_task(consume())
            await asyncio.sleep(.2)
            cancel.set()
            with self.assertRaises(InferenceCancelled):
                await asyncio.wait_for(task, 4)
            self.assertEqual(resources.snapshot().active_requests, 0)
            self.assertFalse(backend._children)
            await runtime.close()


class PlatformImageIntegrationTests(unittest.IsolatedAsyncioTestCase):
    async def test_platform_defaults_unconfigured_and_opt_in_keeps_text_route_separate(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            _, _, lock = fixture(root)
            config = AppConfig(root / 'data', model_dirs=(root,))
            platform = LocalAIPlatform(config)
            await platform.start()
            try:
                self.assertIsNone(platform.image_runtime)
                with self.assertRaises(RuntimeError):
                    async for _ in platform.generate_image(ImageRequest('sd1-test', 'fox')): pass
                self.assertNotIn('sd-cli', platform.runtime._backends)
            finally:
                await platform.close()
            script = root / ('fake-sd-cli.py' if os.name == 'nt' else 'fake-sd-cli')
            encoded = png().hex()
            script.write_text('#!/usr/bin/env python3\nimport pathlib,sys\na=sys.argv\n'
                f'pathlib.Path(a[a.index("--output")+1]).write_bytes(bytes.fromhex("{encoded}"))\n')
            script.chmod(script.stat().st_mode | stat.S_IXUSR)
            platform = LocalAIPlatform(config, image_cli=script, image_cli_sha256=sha256_file(script),
                                        image_locks=(lock,))
            await platform.start()
            try:
                self.assertNotIn('sd-cli', platform.runtime._backends)
                events = [e async for e in platform.generate_image(ImageRequest('sd1-test', 'fox', 64, 64))]
                self.assertIsInstance(events[-1], ImageResult)
                self.assertEqual(platform.image_runtime.store.load(events[-1].asset_id), events[-1])
                self.assertEqual(platform.router.resolve('LAXII', platform.registry, {'sd-cli'}).status,
                                 'configured_unverified')
            finally:
                await platform.close()
