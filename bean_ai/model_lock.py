"""Immutable RIISHE Qwen3.5 GGUF artifact lock and validation helpers."""
from __future__ import annotations

import hashlib
import re
from decimal import Decimal, ROUND_HALF_UP
from pathlib import Path
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from .gguf import GGUFIdentity

MODEL_REPOSITORY = "SoAIHQ/Qwen3.5-9B-GGUF"
MODEL_REVISION = "5032137e231885dbd88e43b118c87b804b461a61"
MODEL_FILENAME = "Qwen3.5-9B-Q4_K_M.gguf"
MODEL_SHA256 = "ef6f244d63abcba4f8d30b7cbd9369e9e798fc33cf21109889373f59af329c93"
MODEL_SIZE_DISPLAY_GB = Decimal("5.78")
UPSTREAM_REPOSITORY = "Qwen/Qwen3.5-9B"
UPSTREAM_REVISION = "c202236235762e1c871ad0ccb60c8ee5ba337b9a"
UPSTREAM_LICENSE = "Apache-2.0"
CONVERSION_REPOSITORY = "ggml-org/llama.cpp"
CONVERSION_REVISION = "7fe450e19305b828c199d602c23a8337aaa1f03b"
GGUF_ARCHITECTURE = "qwen35"
GGUF_QUANTIZATION = "Q4_K_M"


class ModelLockError(ValueError):
    """The artifact, provenance, or GGUF identity differs from the approved lock."""


def validate_repository_revision(revision: str) -> None:
    if revision != MODEL_REVISION or not re.fullmatch(r"[0-9a-f]{40}", revision):
        raise ModelLockError(
            f"expected immutable repository revision {MODEL_REVISION}, got {revision!r}"
        )


def validate_artifact(
    *, revision: str, filename: str, expected_size: int, actual_size: int,
    expected_sha256: str, actual_sha256: str,
) -> None:
    validate_repository_revision(revision)
    if filename != MODEL_FILENAME:
        raise ModelLockError(f"expected model file {MODEL_FILENAME}, got {filename!r}")
    if type(expected_size) is not int or type(actual_size) is not int or expected_size <= 0:
        raise ModelLockError("model size must be a positive integer byte count")
    if actual_size != expected_size:
        raise ModelLockError(f"model size mismatch: expected {expected_size}, got {actual_size}")
    displayed_size = (Decimal(expected_size) / Decimal(1_000_000_000)).quantize(
        Decimal("0.01"), rounding=ROUND_HALF_UP,
    )
    if displayed_size != MODEL_SIZE_DISPLAY_GB:
        raise ModelLockError(
            f"expected pinned model size to display as {MODEL_SIZE_DISPLAY_GB} GB, got {displayed_size} GB"
        )
    if expected_sha256 != MODEL_SHA256 or actual_sha256 != MODEL_SHA256:
        raise ModelLockError("model SHA-256 differs from the immutable RIISHE lock")


def validate_gguf_identity(identity: "GGUFIdentity") -> None:
    if identity.architecture != GGUF_ARCHITECTURE:
        raise ModelLockError(f"unsupported locked GGUF architecture: {identity.architecture!r}")
    if identity.quantization != GGUF_QUANTIZATION:
        raise ModelLockError(f"unsupported locked GGUF quantization: {identity.quantization!r}")
    if not identity.context_length or identity.context_length <= 0:
        raise ModelLockError("GGUF is missing a valid training context")
    if not identity.tokenizer_model or not identity.tokenizer_pre or not identity.token_count:
        raise ModelLockError("GGUF is missing tokenizer model/pre-tokenizer/vocabulary metadata")
    if (identity.bos_token_id is None or identity.eos_token_id is None
            or not 0 <= identity.bos_token_id < identity.token_count
            or not 0 <= identity.eos_token_id < identity.token_count):
        raise ModelLockError("GGUF BOS/EOS token IDs are missing or outside the vocabulary")
    if (not identity.chat_template_sha256
            or not re.fullmatch(r"[0-9a-f]{64}", identity.chat_template_sha256)
            or not identity.chat_template_bytes or identity.chat_template_bytes <= 0):
        raise ModelLockError("GGUF is missing a valid embedded chat template")


def verify_installed_model(
    path: Path, *, revision: str, expected_size: int, expected_sha256: str,
) -> str:
    path = Path(path)
    try:
        actual_size = path.stat().st_size
        digest = hashlib.sha256()
        with path.open("rb") as source:
            for chunk in iter(lambda: source.read(1024 * 1024), b""):
                digest.update(chunk)
    except OSError as exc:
        raise ModelLockError(f"could not read installed model: {exc}") from exc
    actual_sha256 = digest.hexdigest()
    validate_artifact(
        revision=revision, filename=path.name, expected_size=expected_size,
        actual_size=actual_size, expected_sha256=expected_sha256,
        actual_sha256=actual_sha256,
    )
    return actual_sha256
