"""Fetch one pinned GGUF over HTTPS and install it only after size/hash checks."""
from __future__ import annotations

import argparse
import hashlib
import os
import re
import sys
import uuid
from importlib import import_module
from pathlib import Path
from typing import BinaryIO, Callable
from urllib.parse import urlsplit
from urllib.request import urlopen

# Use this checkout's lock when invoked directly from the Windows workflow.
_REPOSITORY_ROOT = Path(__file__).resolve().parents[3]
if str(_REPOSITORY_ROOT) not in sys.path:
    sys.path.insert(0, str(_REPOSITORY_ROOT))

_model_lock = import_module("bean_ai.model_lock")
MODEL_FILENAME = _model_lock.MODEL_FILENAME
MODEL_REPOSITORY = _model_lock.MODEL_REPOSITORY
MODEL_REVISION = _model_lock.MODEL_REVISION
MODEL_SHA256 = _model_lock.MODEL_SHA256
validate_artifact = _model_lock.validate_artifact


class DownloadVerificationError(ValueError):
    """The immutable source or downloaded bytes did not match the lock."""


def validate_model_url(url: str) -> None:
    parts = urlsplit(url)
    expected_path = (
        f"/{MODEL_REPOSITORY}/resolve/{MODEL_REVISION}/{MODEL_FILENAME}"
    )
    if parts.scheme != "https" or parts.hostname != "huggingface.co" or parts.path != expected_path:
        raise DownloadVerificationError(
            "model URL must be the immutable Hugging Face resolve URL for the locked repository/revision/file"
        )


def download_verified(
    url: str,
    destination: Path,
    expected_size: int,
    expected_sha256: str = MODEL_SHA256,
    *,
    model_filename: str = MODEL_FILENAME,
    opener: Callable[..., BinaryIO] = urlopen,
) -> Path:
    """Stream to an exclusive temp file; remove it on failure and never replace output."""
    validate_model_url(url)
    destination = Path(destination)
    if type(expected_size) is not int or expected_size <= 0:
        raise DownloadVerificationError("expected_size must be a positive integer")
    if expected_sha256 != MODEL_SHA256 or not re.fullmatch(r"[0-9a-f]{64}", expected_sha256):
        raise DownloadVerificationError("expected SHA-256 differs from the pinned RIISHE model lock")
    if destination.exists():
        raise FileExistsError(f"refusing to overwrite existing model file: {destination}")
    destination.parent.mkdir(parents=True, exist_ok=True)
    temporary = destination.with_name(f".{destination.name}.partial-{uuid.uuid4().hex}")
    digest = hashlib.sha256()
    byte_count = 0
    try:
        with opener(url, timeout=60) as response:
            final_url = response.geturl()
            if urlsplit(final_url).scheme != "https":
                raise DownloadVerificationError("model request redirected away from HTTPS")
            content_length = response.headers.get("Content-Length")
            if content_length is not None and int(content_length) != expected_size:
                raise DownloadVerificationError("HTTP Content-Length differs from immutable model metadata")
            descriptor = os.open(temporary, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
            with os.fdopen(descriptor, "wb") as output:
                while chunk := response.read(1024 * 1024):
                    byte_count += len(chunk)
                    if byte_count > expected_size:
                        raise DownloadVerificationError("download exceeded the expected GGUF file size")
                    digest.update(chunk)
                    output.write(chunk)
                output.flush()
                os.fsync(output.fileno())
        if byte_count != expected_size:
            raise DownloadVerificationError(
                f"download was truncated: expected {expected_size} bytes, received {byte_count}"
            )
        actual_sha256 = digest.hexdigest()
        if actual_sha256 != expected_sha256:
            raise DownloadVerificationError(
                f"model SHA-256 mismatch: expected {expected_sha256}, received {actual_sha256}"
            )
        validate_artifact(
            revision=MODEL_REVISION, filename=model_filename,
            expected_size=expected_size, actual_size=byte_count,
            expected_sha256=expected_sha256, actual_sha256=actual_sha256,
        )
        # A same-volume hard-link is atomic and cannot replace an existing destination.
        os.link(temporary, destination)
        try:
            temporary.unlink()
        except OSError:
            destination.unlink(missing_ok=True)
            raise
        return destination
    except BaseException:
        temporary.unlink(missing_ok=True)
        raise


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--url", required=True)
    parser.add_argument("--destination", required=True, type=Path)
    parser.add_argument("--expected-bytes", required=True, type=int)
    parser.add_argument("--expected-sha256", required=True)
    parser.add_argument("--model-filename", default=MODEL_FILENAME)
    args = parser.parse_args(argv)
    try:
        path = download_verified(
            args.url, args.destination, args.expected_bytes, args.expected_sha256,
            model_filename=args.model_filename,
        )
    except (OSError, ValueError) as exc:
        print(f"download_model: {exc}", file=sys.stderr)
        return 2
    print(f"verified_path={path}")
    print(f"size_bytes={path.stat().st_size}")
    print(f"sha256={MODEL_SHA256}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
