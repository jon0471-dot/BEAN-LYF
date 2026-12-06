"""Verifiable, user-managed local model manifests and registry."""
from __future__ import annotations

import hashlib
import json
import re
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Iterable


class ModelError(ValueError):
    pass


MODEL_ID = re.compile(r"^[a-z0-9][a-z0-9._-]{1,95}$")
SHA256 = re.compile(r"^[0-9a-f]{64}$")
MODALITIES = frozenset({"text", "image", "audio", "video", "3d"})


def sha256_file(path: Path, chunk_size: int = 1024 * 1024) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        while chunk := stream.read(chunk_size):
            digest.update(chunk)
    return digest.hexdigest()


def _safe_relative_path(value: str) -> Path:
    candidate = Path(value)
    if candidate.is_absolute() or not candidate.parts or any(p in ("..", "") for p in candidate.parts):
        raise ModelError("Model file path must be a safe path relative to its model root.")
    return candidate


@dataclass(frozen=True, slots=True)
class ModelManifest:
    model_id: str
    version: str
    model_file: str
    sha256: str
    architecture: str
    model_format: str
    modalities: tuple[str, ...]
    capabilities: tuple[str, ...]
    license_id: str
    source: str
    publisher: str
    runtime: str
    minimum_ram_bytes: int
    minimum_vram_bytes: int = 0
    metadata: dict[str, Any] | None = None

    @classmethod
    def from_dict(cls, raw: Any) -> "ModelManifest":
        if not isinstance(raw, dict):
            raise ModelError("Manifest must be a JSON object.")
        required = {
            "model_id", "version", "model_file", "sha256", "architecture", "model_format",
            "modalities", "capabilities", "license_id", "source", "publisher", "runtime",
            "minimum_ram_bytes",
        }
        optional = {"minimum_vram_bytes", "metadata"}
        missing, unknown = required - raw.keys(), raw.keys() - required - optional
        if missing:
            raise ModelError("Missing manifest keys: " + ", ".join(sorted(missing)))
        if unknown:
            raise ModelError("Unsupported manifest keys: " + ", ".join(sorted(unknown)))
        for key in ("model_id", "version", "model_file", "sha256", "architecture", "model_format",
                    "license_id", "source", "publisher", "runtime"):
            if not isinstance(raw[key], str) or not raw[key].strip():
                raise ModelError(f"{key} must be a non-empty string.")
        if not MODEL_ID.fullmatch(raw["model_id"]):
            raise ModelError("model_id must be a lowercase identifier with 2-96 safe characters.")
        if not SHA256.fullmatch(raw["sha256"]):
            raise ModelError("sha256 must contain exactly 64 lowercase hexadecimal characters.")
        _safe_relative_path(raw["model_file"])
        for name in ("modalities", "capabilities"):
            value = raw[name]
            if not isinstance(value, list) or not value or any(not isinstance(x, str) or not x for x in value):
                raise ModelError(f"{name} must be a non-empty array of strings.")
            if len(value) != len(set(value)):
                raise ModelError(f"{name} must not contain duplicates.")
        if not set(raw["modalities"]) <= MODALITIES:
            raise ModelError("modalities contains an unsupported modality.")
        for key in ("minimum_ram_bytes", "minimum_vram_bytes"):
            value = raw.get(key, 0)
            if type(value) is not int or value < 0 or value > (1 << 50):
                raise ModelError(f"{key} must be an integer from zero to 1 PiB.")
        if raw["minimum_ram_bytes"] == 0:
            raise ModelError("minimum_ram_bytes must be non-zero; unknown/zero is not a valid fit claim.")
        metadata = raw.get("metadata", {})
        if not isinstance(metadata, dict):
            raise ModelError("metadata must be an object.")
        manifest = cls(
            model_id=raw["model_id"], version=raw["version"], model_file=raw["model_file"],
            sha256=raw["sha256"], architecture=raw["architecture"], model_format=raw["model_format"],
            modalities=tuple(raw["modalities"]), capabilities=tuple(raw["capabilities"]),
            license_id=raw["license_id"], source=raw["source"], publisher=raw["publisher"],
            runtime=raw["runtime"], minimum_ram_bytes=raw["minimum_ram_bytes"],
            minimum_vram_bytes=raw.get("minimum_vram_bytes", 0), metadata=dict(metadata),
        )
        return manifest

    @classmethod
    def read(cls, path: Path) -> "ModelManifest":
        try:
            raw = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, UnicodeError, json.JSONDecodeError) as exc:
            raise ModelError(f"Could not read manifest {path}: {exc}") from exc
        return cls.from_dict(raw)

    def to_dict(self) -> dict[str, Any]:
        result = {
            "model_id": self.model_id, "version": self.version, "model_file": self.model_file,
            "sha256": self.sha256, "architecture": self.architecture, "model_format": self.model_format,
            "modalities": list(self.modalities), "capabilities": list(self.capabilities),
            "license_id": self.license_id, "source": self.source, "publisher": self.publisher,
            "runtime": self.runtime, "minimum_ram_bytes": self.minimum_ram_bytes,
            "minimum_vram_bytes": self.minimum_vram_bytes, "metadata": dict(self.metadata or {}),
        }
        return result


@dataclass(frozen=True, slots=True)
class RegisteredModel:
    manifest: ModelManifest
    root: Path
    model_path: Path
    verified_sha256: str


class ModelRegistry:
    """Registry over explicit local roots. No downloads or network access."""

    def __init__(self, roots: Iterable[Path] = ()) -> None:
        self.roots = tuple(Path(root).expanduser().resolve() for root in roots)
        self._models: dict[tuple[str, str], RegisteredModel] = {}

    def register(self, manifest_path: Path, model_root: Path | None = None) -> RegisteredModel:
        manifest_path = Path(manifest_path).resolve(strict=True)
        root = Path(model_root).expanduser().resolve(strict=True) if model_root else manifest_path.parent
        if self.roots and not any(_is_within(root, allowed) for allowed in self.roots):
            raise ModelError(f"Model root is not under a configured model directory: {root}")
        manifest = ModelManifest.read(manifest_path)
        model_path = (root / _safe_relative_path(manifest.model_file)).resolve(strict=True)
        if not _is_within(model_path, root):
            raise ModelError("Resolved model path escapes its model directory.")
        if not model_path.is_file():
            raise ModelError("Model path is not a regular file.")
        actual = sha256_file(model_path)
        if actual != manifest.sha256:
            raise ModelError(f"Model integrity mismatch for {manifest.model_id}: expected {manifest.sha256}, got {actual}.")
        registered = RegisteredModel(manifest, root, model_path, actual)
        key = (manifest.model_id, manifest.version)
        if key in self._models and self._models[key] != registered:
            raise ModelError(f"Model version already registered with different content: {key}.")
        self._models[key] = registered
        return registered

    def get(self, model_id: str, version: str | None = None) -> RegisteredModel:
        matches = [item for (mid, ver), item in self._models.items() if mid == model_id and (version is None or ver == version)]
        if not matches:
            raise ModelError(f"Model is not registered: {model_id}{'@' + version if version else ''}.")
        if version is None and len(matches) > 1:
            raise ModelError(f"Multiple versions are registered for {model_id}; select a version explicitly.")
        return matches[0]

    def registered_integrity(self, registered: RegisteredModel) -> str:
        key = (registered.manifest.model_id, registered.manifest.version)
        if self._models.get(key) != registered:
            raise ModelError("Model registration is stale or does not belong to this registry.")
        current = registered.model_path.resolve(strict=True)
        if not _is_within(current, registered.root) or not current.is_file():
            raise ModelError("Registered model path is no longer a regular file inside its root.")
        return sha256_file(current)

    def list_models(self) -> tuple[RegisteredModel, ...]:
        return tuple(sorted(self._models.values(), key=lambda item: (item.manifest.model_id, item.manifest.version)))

    def unregister(self, model_id: str, version: str) -> bool:
        return self._models.pop((model_id, version), None) is not None


def _is_within(candidate: Path, parent: Path) -> bool:
    try:
        candidate.relative_to(parent)
        return True
    except ValueError:
        return False
