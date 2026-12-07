"""LAXII setup preflight tests use synthetic containers, never actual inference."""
import hashlib
import json
import struct
import tempfile
import unittest
from dataclasses import asdict
from pathlib import Path

from bean_ai.image_install import install_local_checkpoint
from bean_ai.image_runtime import ImageError, ImageModelLock
from bean_ai.laxii_preflight import verify_laxii_local_setup
from bean_ai.models import ModelRegistry


def synthetic_container() -> bytes:
    header = json.dumps({
        "weight": {"dtype": "F32", "shape": [1], "data_offsets": [0, 4]}
    }).encode("utf-8")
    return struct.pack("<Q", len(header)) + header + b"\\x00" * 4


def synthetic_lock(data: bytes) -> ImageModelLock:
    return ImageModelLock(
        model_id="sd1-test", version="1.0",
        sha256=hashlib.sha256(data).hexdigest(),
        publisher="example-publisher",
        source="hf://example/sd1@" + "a" * 40,
        license_id="creativeml-openrail-m",
        minimum_ram_bytes=4096,
    )


def synthetic_pe() -> bytes:
    image = bytearray(0x84)
    image[:2] = b"MZ"
    image[0x3C:0x40] = (0x80).to_bytes(4, "little")
    image[0x80:0x84] = b"PE\\0\\0"
    return bytes(image)


class LaxiiPreflightTests(unittest.TestCase):
    def prepare(self, folder: Path):
        data = synthetic_container()
        source = folder / "provided.safetensors"
        source.write_bytes(data)
        lock = synthetic_lock(data)
        models = folder / "models"
        registered = install_local_checkpoint(
            source, models, ModelRegistry([models]), lock, license_accepted=True
        )
        lock_path = folder / "image-model-lock.json"
        lock_path.write_text(json.dumps(asdict(lock)), encoding="utf-8")
        executable = folder / "sd-cli.exe"
        executable.write_bytes(synthetic_pe())
        sidecar = folder / "sd-cli.sha256"
        sidecar.write_text(hashlib.sha256(executable.read_bytes()).hexdigest() + "\\n", encoding="ascii")
        return registered.root, lock_path, executable, sidecar, lock

    def test_valid_files_remain_configured_unverified_not_operational(self):
        with tempfile.TemporaryDirectory() as temp:
            model_dir, lock_path, executable, sidecar, lock = self.prepare(Path(temp))
            report = verify_laxii_local_setup(
                model_dir, lock_path, executable, sidecar, license_accepted=True
            )
            self.assertEqual(report["status"], "configured_unverified")
            self.assertFalse(report["real_inference_verified"])
            self.assertFalse(report["operational"])
            self.assertTrue(report["local_integrity_checks_passed"])
            self.assertEqual(report["model_sha256"], lock.sha256)
            self.assertIn("does not authenticate", report["important_limit"])

    def test_explicit_license_acknowledgement_is_required(self):
        with tempfile.TemporaryDirectory() as temp:
            prepared = self.prepare(Path(temp))
            with self.assertRaisesRegex(ImageError, "acknowledgement"):
                verify_laxii_local_setup(*prepared[:4], license_accepted=False)

    def test_changed_checkpoint_or_executable_hash_is_rejected(self):
        with tempfile.TemporaryDirectory() as temp:
            model_dir, lock_path, executable, sidecar, _lock = self.prepare(Path(temp))
            checkpoint = model_dir / "model.safetensors"
            checkpoint.write_bytes(checkpoint.read_bytes() + b"x")
            with self.assertRaises(ImageError):
                verify_laxii_local_setup(
                    model_dir, lock_path, executable, sidecar, license_accepted=True
                )
        with tempfile.TemporaryDirectory() as temp:
            model_dir, lock_path, executable, sidecar, _lock = self.prepare(Path(temp))
            executable.write_bytes(executable.read_bytes() + b"x")
            with self.assertRaises(ImageError):
                verify_laxii_local_setup(
                    model_dir, lock_path, executable, sidecar, license_accepted=True
                )

    def test_script_test_double_and_malformed_sidecar_are_rejected(self):
        with tempfile.TemporaryDirectory() as temp:
            model_dir, lock_path, executable, sidecar, _lock = self.prepare(Path(temp))
            executable.write_text("#!/usr/bin/env python3\\nprint('synthetic')\\n", encoding="utf-8")
            executable.chmod(0o700)
            sidecar.write_text(hashlib.sha256(executable.read_bytes()).hexdigest() + "\\n", encoding="ascii")
            with self.assertRaises(ImageError):
                verify_laxii_local_setup(
                    model_dir, lock_path, executable, sidecar, license_accepted=True
                )
        with tempfile.TemporaryDirectory() as temp:
            model_dir, lock_path, executable, sidecar, _lock = self.prepare(Path(temp))
            sidecar.write_text("not-a-sha256\\n", encoding="ascii")
            with self.assertRaises(ImageError):
                verify_laxii_local_setup(
                    model_dir, lock_path, executable, sidecar, license_accepted=True
                )

    def test_symlinked_parent_of_lock_is_rejected(self):
        with tempfile.TemporaryDirectory() as temp:
            folder = Path(temp)
            model_dir, lock_path, executable, sidecar, _lock = self.prepare(folder)
            real_dir = folder / "real-locks"
            real_dir.mkdir()
            moved_lock = real_dir / "image-model-lock.json"
            moved_lock.write_bytes(lock_path.read_bytes())
            link_dir = folder / "linked-locks"
            try:
                link_dir.symlink_to(real_dir, target_is_directory=True)
            except (OSError, NotImplementedError) as exc:
                self.skipTest(f"Directory symlinks unavailable on this runner: {exc}")
            with self.assertRaisesRegex(ImageError, "contains a symlink"):
                verify_laxii_local_setup(
                    model_dir, link_dir / moved_lock.name, executable, sidecar,
                    license_accepted=True,
                )

    def test_symlinked_parent_of_runtime_is_rejected(self):
        with tempfile.TemporaryDirectory() as temp:
            folder = Path(temp)
            model_dir, lock_path, executable, sidecar, _lock = self.prepare(folder)
            real_dir = folder / "real-runtime"
            real_dir.mkdir()
            moved_exe = real_dir / "sd-cli.exe"
            moved_exe.write_bytes(executable.read_bytes())
            moved_sidecar = real_dir / "sd-cli.sha256"
            moved_sidecar.write_bytes(sidecar.read_bytes())
            link_dir = folder / "linked-runtime"
            try:
                link_dir.symlink_to(real_dir, target_is_directory=True)
            except (OSError, NotImplementedError) as exc:
                self.skipTest(f"Directory symlinks unavailable on this runner: {exc}")
            with self.assertRaisesRegex(ImageError, "contains a symlink"):
                verify_laxii_local_setup(
                    model_dir, lock_path, link_dir / moved_exe.name,
                    link_dir / moved_sidecar.name, license_accepted=True,
                )


if __name__ == "__main__":
    unittest.main()
