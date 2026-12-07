"""Local-only LAXII setup preflight; never claims real inference or operational status."""
from __future__ import annotations

import argparse
import json
import os
import re
import sys
from pathlib import Path
from typing import Sequence

from .image_runtime import ImageError, ImageModelLock, StableDiffusionCliBackend, verify_model
from .models import ModelRegistry

_SHA256 = re.compile(r"[0-9a-f]{64}\\Z")


def _reject_symlink_components(label: str, path: Path) -> None:
    """Reject symlinks in every existing component, not only the leaf path."""
    absolute = Path(os.path.abspath(path))
    current = Path(absolute.anchor)
    for part in absolute.parts[1:]:
        current = current / part
        try:
            if current.is_symlink():
                raise ImageError(f"The supplied {label} path contains a symlink")
        except OSError as exc:
            raise ImageError(f"The supplied {label} path could not be inspected safely") from exc


def verify_laxii_local_setup(
    model_directory: Path,
    lock_json: Path,
    runtime_executable: Path,
    runtime_sha256_file: Path,
    *,
    license_accepted: bool = False,
) -> dict:
    """Validate explicit local files without downloading, executing or loading a model.

    The license acknowledgement is required for this preflight invocation only.
    It is not stored as a global consent setting and does not establish legal
    approval for redistribution. A successful report remains configured_unverified.
    """
    if license_accepted is not True:
        raise ImageError("Explicit model license acknowledgement is required for this preflight")

    model_directory = Path(model_directory)
    lock_json = Path(lock_json)
    runtime_executable = Path(runtime_executable)
    runtime_sha256_file = Path(runtime_sha256_file)

    for label, path in (
        ("model directory", model_directory),
        ("model lock", lock_json),
        ("runtime executable", runtime_executable),
        ("runtime SHA-256 file", runtime_sha256_file),
    ):
        _reject_symlink_components(label, path)

    if not model_directory.is_dir():
        raise ImageError("The supplied model directory does not exist")
    model_directory = model_directory.resolve(strict=True)
    manifest_path = model_directory / "model.bean-model.json"
    if manifest_path.is_symlink() or not manifest_path.is_file():
        raise ImageError("The model directory must contain a regular model.bean-model.json")
    if not lock_json.is_file() or not runtime_executable.is_file() or not runtime_sha256_file.is_file():
        raise ImageError("The lock, native runtime executable and SHA-256 sidecar must all be regular local files")

    try:
        raw_lock = json.loads(lock_json.read_text(encoding="utf-8"))
        if not isinstance(raw_lock, dict):
            raise ImageError("The LAXII lock must be a JSON object")
        lock = ImageModelLock(**raw_lock)
        lock.validate()
    except (OSError, UnicodeError, json.JSONDecodeError, TypeError) as exc:
        raise ImageError("The local LAXII image-model-lock.json is missing, malformed or unsupported") from exc

    registry = ModelRegistry([model_directory])
    try:
        registered = registry.register(manifest_path, model_directory)
        verify_model(registered, lock)
    except Exception as exc:  # local model data must fail closed
        if isinstance(exc, ImageError):
            raise
        raise ImageError("The model manifest, checkpoint hash or LAXII lock did not verify") from exc

    try:
        expected_runtime_sha256 = runtime_sha256_file.read_text(encoding="ascii").strip()
    except (OSError, UnicodeError) as exc:
        raise ImageError("The runtime SHA-256 sidecar could not be read") from exc
    if not _SHA256.fullmatch(expected_runtime_sha256):
        raise ImageError("The runtime SHA-256 sidecar must contain one lowercase 64-character SHA-256")

    backend = StableDiffusionCliBackend(runtime_executable, expected_runtime_sha256)
    if not backend.proof_eligible:
        raise ImageError("The runtime executable is not a hash-matching native binary for the pinned source revision")

    # Deliberately avoid backend.generate: this command never launches the
    # executable or loads checkpoint weights. A valid preflight is not inference.
    return {
        "status": "configured_unverified",
        "specialist": "LAXII",
        "model_id": lock.model_id,
        "model_version": lock.version,
        "model_sha256": registered.verified_sha256,
        "model_source": lock.source,
        "model_license_id": lock.license_id,
        "minimum_ram_bytes": lock.minimum_ram_bytes,
        "minimum_vram_bytes": lock.minimum_vram_bytes,
        "runtime_id": backend.backend_id,
        "runtime_source_revision": backend.revision,
        "runtime_executable_sha256": expected_runtime_sha256,
        "local_integrity_checks_passed": True,
        "license_acknowledged_for_this_preflight": True,
        "real_inference_verified": False,
        "operational": False,
        "next_required_gate": "Run tests.test_laxii_real_inference.py with this exact model, lock, native runtime and SHA-256 on Windows; inspect the generated PNG.",
        "important_limit": "This preflight checks local file integrity and native executable format only. It does not authenticate the executable publisher, execute the runtime, load model weights or prove image generation.",
    }


def _parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="bean-laxii-preflight",
        description="Verify explicit local LAXII files without running inference or downloading anything.",
    )
    parser.add_argument("--model-directory", type=Path, required=True,
                        help="installed model directory containing model.bean-model.json and model.safetensors")
    parser.add_argument("--lock-json", type=Path, required=True,
                        help="curator-reviewed local image-model-lock.json")
    parser.add_argument("--runtime-executable", type=Path, required=True,
                        help="explicit local sd-cli executable")
    parser.add_argument("--runtime-sha256-file", type=Path, required=True,
                        help="sidecar containing the exact lowercase executable SHA-256")
    parser.add_argument("--accept-model-license", action="store_true", required=True,
                        help="acknowledge the model license for this preflight invocation")
    return parser


def main(argv: Sequence[str] | None = None) -> int:
    args = _parser().parse_args(argv)
    try:
        report = verify_laxii_local_setup(
            args.model_directory, args.lock_json, args.runtime_executable,
            args.runtime_sha256_file, license_accepted=args.accept_model_license,
        )
    except (ImageError, OSError, ValueError) as exc:
        print(f"bean-laxii-preflight: {exc}", file=sys.stderr)
        return 2
    print(json.dumps(report, indent=2, sort_keys=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
