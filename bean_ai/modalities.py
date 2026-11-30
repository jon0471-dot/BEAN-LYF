"""Typed multimodal workload contracts independent of a UI or inference vendor.

The contracts validate intent and verified local asset references. They do not
implement image/audio/video/3D models; those routes stay unavailable until a
compatible local backend is installed and actual inference is exercised.
"""
from __future__ import annotations

import mimetypes
import re
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from .models import sha256_file


class ModalityError(ValueError):
    pass


MODALITIES = frozenset({"text", "image", "audio", "video", "3d"})
_ASSET_ID = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,95}$")
_SHA256 = re.compile(r"^[0-9a-f]{64}$")
_OPERATIONS = {
    "text": frozenset({"complete", "chat", "reason", "instruction_understanding"}),
    "image": frozenset({"generate", "edit", "describe", "visual_create"}),
    "audio": frozenset({"transcribe", "synthesize", "generate", "process", "sound_design"}),
    "video": frozenset({"generate", "edit", "summarize", "motion_graphics"}),
    "3d": frozenset({"generate_scene", "model", "rig", "animate", "vfx"}),
}


@dataclass(frozen=True, slots=True)
class LocalAssetReference:
    asset_id: str
    relative_path: str
    sha256: str
    mime_type: str
    size_bytes: int

    def validate(self) -> None:
        if not isinstance(self.relative_path, str) or not self.relative_path:
            raise ModalityError("asset path must be a non-empty string")
        path = Path(self.relative_path)
        if not isinstance(self.asset_id, str) or not _ASSET_ID.fullmatch(self.asset_id):
            raise ModalityError("asset_id is invalid")
        if path.is_absolute() or not path.parts or ".." in path.parts:
            raise ModalityError("asset path must remain relative to the approved asset root")
        if not isinstance(self.sha256, str) or not _SHA256.fullmatch(self.sha256):
            raise ModalityError("asset requires a lowercase SHA-256 digest")
        if not isinstance(self.mime_type, str) or "/" not in self.mime_type or len(self.mime_type) > 128:
            raise ModalityError("asset MIME type is invalid")
        if type(self.size_bytes) is not int or not 0 <= self.size_bytes <= 4 * 1024 * 1024 * 1024:
            raise ModalityError("asset size is outside supported bounds")

    @classmethod
    def inspect(cls, asset_id: str, root: Path, relative_path: str,
                max_bytes: int = 4 * 1024 * 1024 * 1024) -> "LocalAssetReference":
        if not isinstance(relative_path, str) or not relative_path:
            raise ModalityError("asset path must be a non-empty relative string")
        requested = Path(relative_path)
        if requested.is_absolute() or ".." in requested.parts:
            raise ModalityError("asset path must be a safe path relative to the approved asset root")
        base = Path(root).resolve(strict=True)
        path = (base / requested).resolve(strict=True)
        try:
            path.relative_to(base)
        except ValueError as exc:
            raise ModalityError("asset path escapes the approved asset root") from exc
        if not path.is_file() or path.stat().st_size > max_bytes:
            raise ModalityError("asset is not a regular file or exceeds the size limit")
        mime = mimetypes.guess_type(path.name)[0] or "application/octet-stream"
        reference = cls(asset_id, str(path.relative_to(base)), sha256_file(path), mime, path.stat().st_size)
        reference.validate()
        return reference

    def verify(self, root: Path) -> Path:
        self.validate()
        base = Path(root).resolve(strict=True)
        path = (base / self.relative_path).resolve(strict=True)
        try:
            path.relative_to(base)
        except ValueError as exc:
            raise ModalityError("asset path escapes the approved asset root") from exc
        if not path.is_file() or path.stat().st_size != self.size_bytes:
            raise ModalityError("asset size/path changed since inspection")
        if sha256_file(path) != self.sha256:
            raise ModalityError("asset integrity check failed")
        return path


@dataclass(frozen=True, slots=True)
class ModalityRequest:
    request_id: str
    modality: str
    operation: str
    prompt: str = ""
    inputs: tuple[LocalAssetReference, ...] = ()
    parameters: dict[str, Any] | None = None

    def validate(self) -> None:
        if not isinstance(self.request_id, str) or not self.request_id or len(self.request_id) > 96:
            raise ModalityError("request_id is required and bounded")
        if not isinstance(self.modality, str) or self.modality not in MODALITIES:
            raise ModalityError("unsupported modality")
        if not isinstance(self.operation, str) or self.operation not in _OPERATIONS[self.modality]:
            raise ModalityError(f"operation {self.operation!r} is not supported for modality {self.modality!r}")
        if not isinstance(self.prompt, str) or len(self.prompt.encode("utf-8")) > 1_048_576:
            raise ModalityError("prompt must be a string no larger than 1 MiB")
        prompt_required = self.modality in {"text", "image", "video", "3d"} or (
            self.modality == "audio" and self.operation in {"synthesize", "generate", "sound_design"}
        )
        if prompt_required and not self.prompt.strip():
            raise ModalityError("this operation requires a non-empty text prompt")
        if not isinstance(self.inputs, tuple) or len(self.inputs) > 32:
            raise ModalityError("inputs must be a tuple of at most 32 local asset references")
        for item in self.inputs:
            if not isinstance(item, LocalAssetReference):
                raise ModalityError("inputs must contain only local asset references")
            item.validate()
        params = self.parameters or {}
        if not isinstance(params, dict):
            raise ModalityError("parameters must be an object")
        allowed = {
            "text": {"max_tokens", "temperature", "seed"},
            "image": {"width", "height", "seed", "steps"},
            "audio": {"sample_rate", "channels", "duration_seconds", "seed"},
            "video": {"duration_seconds", "fps", "width", "height", "seed", "steps"},
            "3d": {"max_polygons", "seed"},
        }[self.modality]
        if set(params) - allowed:
            raise ModalityError("parameters contain unsupported keys for this modality")
        if self.modality == "text":
            self._validate_text(params)
        elif self.modality == "image":
            self._validate_image(params)
        elif self.modality == "video":
            self._validate_video(params)
        elif self.modality == "audio":
            self._validate_audio(params)
        elif self.modality == "3d":
            self._validate_3d(params)

    def _validate_text(self, params: dict[str, Any]) -> None:
        tokens = params.get("max_tokens", 1024)
        temperature = params.get("temperature", 0.7)
        seed = params.get("seed", 0)
        if type(tokens) is not int or not 1 <= tokens <= 32768:
            raise ModalityError("text max_tokens must be from 1 to 32768")
        if isinstance(temperature, bool) or not isinstance(temperature, (int, float)) or not 0 <= temperature <= 2:
            raise ModalityError("text temperature must be between 0 and 2")
        if type(seed) is not int or seed < 0:
            raise ModalityError("seed must be a non-negative integer")

    def _validate_image(self, params: dict[str, Any]) -> None:
        needs_input = self.operation in {"edit", "describe"}
        if needs_input and not any(item.mime_type.startswith("image/") for item in self.inputs):
            raise ModalityError("image editing/description requires a verified local image input")
        width, height = params.get("width", 1024), params.get("height", 1024)
        if type(width) is not int or type(height) is not int or not 1 <= width <= 8192 or not 1 <= height <= 8192:
            raise ModalityError("image dimensions must be integers from 1 to 8192")
        self._validate_seed_steps(params, max_steps=200)

    @staticmethod
    def _validate_seed_steps(params: dict[str, Any], max_steps: int) -> None:
        seed = params.get("seed", 0)
        steps = params.get("steps", 30)
        if type(seed) is not int or seed < 0:
            raise ModalityError("seed must be a non-negative integer")
        if type(steps) is not int or not 1 <= steps <= max_steps:
            raise ModalityError(f"steps must be from 1 to {max_steps}")

    def _validate_video(self, params: dict[str, Any]) -> None:
        if self.operation in {"edit", "summarize"} and not any(
            item.mime_type.startswith("video/") for item in self.inputs
        ):
            raise ModalityError("video editing/summary requires a verified local video input")
        duration, fps = params.get("duration_seconds"), params.get("fps")
        if isinstance(duration, bool) or not isinstance(duration, (int, float)) or not 0 < duration <= 3600:
            raise ModalityError("video duration_seconds must be in (0, 3600]")
        if type(fps) is not int or not 1 <= fps <= 120:
            raise ModalityError("video fps must be an integer from 1 to 120")
        if duration * fps > 216_000:
            raise ModalityError("requested video exceeds the bounded frame count")
        width, height = params.get("width", 1280), params.get("height", 720)
        if type(width) is not int or type(height) is not int or not 1 <= width <= 8192 or not 1 <= height <= 8192:
            raise ModalityError("video dimensions must be integers from 1 to 8192")
        self._validate_seed_steps(params, max_steps=500)

    def _validate_audio(self, params: dict[str, Any]) -> None:
        if self.operation in {"transcribe", "process"} and not any(
            item.mime_type.startswith("audio/") for item in self.inputs
        ):
            raise ModalityError("audio processing requires a verified local audio input")
        sample_rate = params.get("sample_rate", 24_000)
        channels = params.get("channels", 1)
        duration = params.get("duration_seconds", 60)
        if type(sample_rate) is not int or not 8_000 <= sample_rate <= 192_000:
            raise ModalityError("sample_rate must be between 8000 and 192000 Hz")
        if type(channels) is not int or not 1 <= channels <= 8:
            raise ModalityError("audio channels must be from 1 to 8")
        if isinstance(duration, bool) or not isinstance(duration, (int, float)) or not 0 < duration <= 3600:
            raise ModalityError("audio duration_seconds must be in (0, 3600]")
        if type(params.get("seed", 0)) is not int or params.get("seed", 0) < 0:
            raise ModalityError("seed must be a non-negative integer")

    def _validate_3d(self, params: dict[str, Any]) -> None:
        if self.operation in {"rig", "animate", "vfx"} and not self.inputs:
            raise ModalityError("3D rigging/animation/VFX requires a verified local scene input")
        poly_count = params.get("max_polygons", 100_000)
        if type(poly_count) is not int or not 1 <= poly_count <= 10_000_000:
            raise ModalityError("max_polygons must be an integer from 1 to 10000000")
        if type(params.get("seed", 0)) is not int or params.get("seed", 0) < 0:
            raise ModalityError("seed must be a non-negative integer")

    def to_dict(self) -> dict[str, Any]:
        self.validate()
        return {
            "request_id": self.request_id, "modality": self.modality, "operation": self.operation,
            "prompt": self.prompt,
            "inputs": [item.__dict__ if hasattr(item, "__dict__") else {
                "asset_id": item.asset_id, "relative_path": item.relative_path, "sha256": item.sha256,
                "mime_type": item.mime_type, "size_bytes": item.size_bytes,
            } for item in self.inputs],
            "parameters": dict(self.parameters or {}),
        }
