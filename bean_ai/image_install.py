"""Explicit local-file-only LAXII checkpoint installation; no network or downloads."""
from __future__ import annotations

import hashlib
import json
import os
import shutil
import struct
import tempfile
from pathlib import Path

from .image_runtime import ImageError, ImageModelLock, verify_model
from .models import MODEL_ID, ModelManifest, ModelRegistry, RegisteredModel

MAX_CHECKPOINT_BYTES = 8 * 1024**3


def verify_safetensors_container(path: Path) -> None:
    """Reject malformed headers and out-of-range tensor slices, without loading weights."""
    size = path.stat().st_size
    with path.open("rb") as stream:
        length_bytes = stream.read(8)
        if len(length_bytes) != 8:
            raise ImageError("Incomplete safetensors header")
        header_length = struct.unpack("<Q", length_bytes)[0]
        if not 2 <= header_length <= 16 * 1024 * 1024 or header_length + 8 >= size:
            raise ImageError("Safetensors header length is invalid")
        try:
            header = json.loads(stream.read(header_length))
        except (ValueError, UnicodeError) as exc:
            raise ImageError("Safetensors header cannot be decoded") from exc
    if not isinstance(header, dict) or len(header) < 1 or len(header) > 100_000:
        raise ImageError("Safetensors contains no bounded tensor index")
    tensor_bytes = size - 8 - header_length
    tensor_count = 0
    spans: list[tuple[int, int]] = []
    for name, info in header.items():
        if name == "__metadata__":
            continue
        if (not isinstance(name, str) or not isinstance(info, dict) or
                set(info) != {"dtype", "shape", "data_offsets"} or
                info["dtype"] not in {"F16", "F32"} or
                not isinstance(info["shape"], list) or len(info["shape"]) > 16 or
                any(type(d) is not int or d < 0 for d in info["shape"]) or
                not isinstance(info["data_offsets"], list) or len(info["data_offsets"]) != 2):
            raise ImageError("Safetensors tensor index is malformed")
        tensor_count += 1
        begin, end = info["data_offsets"]
        if type(begin) is not int or type(end) is not int or not 0 <= begin < end <= tensor_bytes:
            raise ImageError("Safetensors tensor offsets exceed file bounds")
        elements = 1
        for dimension in info["shape"]:
            elements *= dimension
            if elements > tensor_bytes:
                raise ImageError("Safetensors tensor shape exceeds file size")
        if elements * (2 if info["dtype"] == "F16" else 4) != end - begin:
            raise ImageError("Safetensors tensor shape and byte span disagree")
        spans.append((begin, end))
    spans.sort()
    if any(left[1] > right[0] for left, right in zip(spans, spans[1:])):
        raise ImageError("Safetensors tensor slices overlap")
    if not tensor_count:
        raise ImageError("Safetensors has no tensors")


def install_local_checkpoint(source: Path, model_root: Path, registry: ModelRegistry,
                             lock: ImageModelLock, *, license_accepted: bool = False) -> RegisteredModel:
    """Copy only a separately curator-pinned artifact after an explicit license decision.

    Never follows a manifest supplied alongside the source file. Never replaces an
    existing model or modifies the original source. Atomic staging is local to root.
    """
    lock.validate()
    if license_accepted is not True:
        raise ImageError("Explicit model license acceptance is required")
    if not MODEL_ID.fullmatch(lock.model_id):
        raise ImageError("Model identifier cannot be used as a local installation path")
    source = Path(source)
    root = Path(model_root)
    if root.is_symlink():
        raise ImageError("Model root cannot be a symlink")
    root.mkdir(parents=True, exist_ok=True)
    root = root.resolve(strict=True)
    if registry.roots and not any(root == allowed or root.is_relative_to(allowed) for allowed in registry.roots):
        raise ImageError("Installation root is not approved by the model registry")
    if not source.is_file() or source.is_symlink() or source.suffix.lower() != ".safetensors":
        raise ImageError("Select a local regular safetensors checkpoint")
    size = source.stat().st_size
    if not 1 <= size <= MAX_CHECKPOINT_BYTES:
        raise ImageError("Checkpoint is outside bounded installation size")
    if shutil.disk_usage(root).free < size * 2:
        raise ImageError("Insufficient free disk space for safe model staging")
    target = root / f"{lock.model_id}-{lock.sha256[:16]}"
    if target.exists() or target.is_symlink():
        if target.is_symlink() or not (target / "model.safetensors").is_file():
            raise ImageError("Existing model installation conflicts with the lock")
        registered = registry.register(target / "model.bean-model.json", target)
        verify_model(registered, lock)
        return registered
    with tempfile.TemporaryDirectory(prefix=".laxii-install-", dir=root) as scratch:
        checkpoint = Path(scratch) / "model.safetensors"
        digest = hashlib.sha256()
        copied = 0
        with source.open("rb") as reader, checkpoint.open("xb") as writer:
            while chunk := reader.read(1024 * 1024):
                copied += len(chunk)
                if copied > size or copied > MAX_CHECKPOINT_BYTES:
                    raise ImageError("Checkpoint changed or exceeded its size during copy")
                digest.update(chunk)
                writer.write(chunk)
            writer.flush()
            os.fsync(writer.fileno())
        if copied != size or digest.hexdigest() != lock.sha256:
            raise ImageError("Local checkpoint differs from the immutable approved SHA-256")
        verify_safetensors_container(checkpoint)
        document = {
            "model_id": lock.model_id, "version": lock.version, "model_file": "model.safetensors",
            "sha256": lock.sha256, "architecture": lock.architecture, "model_format": lock.model_format,
            "modalities": ["image"], "capabilities": ["LAXII"], "license_id": lock.license_id,
            "source": lock.source, "publisher": lock.publisher, "runtime": lock.runtime,
            "minimum_ram_bytes": lock.minimum_ram_bytes,
            "minimum_vram_bytes": lock.minimum_vram_bytes,
            "metadata": {"cpu_fallback_ram_bytes": lock.cpu_fallback_ram_bytes},
        }
        ModelManifest.from_dict(document)
        with (Path(scratch) / "model.bean-model.json").open("x", encoding="utf-8") as stream:
            json.dump(document, stream, sort_keys=True)
            stream.flush()
            os.fsync(stream.fileno())
        if target.exists() or target.is_symlink():
            raise ImageError("Another process installed this model during staging")
        os.rename(scratch, target)
    registered = registry.register(target / "model.bean-model.json", target)
    verify_model(registered, lock)
    return registered
