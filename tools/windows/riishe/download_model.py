"""Fetch one pinned GGUF over HTTPS and install it only after size/hash checks.

Interrupted transfers are resumed from a private staging file when the origin
supports byte ranges. The public destination is created only after full-file
verification; the partial file and its lock metadata are never a valid model.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import sys
import uuid
from importlib import import_module
from pathlib import Path
from typing import BinaryIO, Callable
from urllib.error import HTTPError
from urllib.parse import urlsplit
from urllib.request import Request, urlopen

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

_STATE_SCHEMA = 1
_CONTENT_RANGE = re.compile(r"^bytes (\d+)-(\d+)/(\d+)$")


class DownloadVerificationError(ValueError):
    """The immutable source or downloaded bytes did not match the lock."""


def validate_model_url(url: str) -> None:
    parts = urlsplit(url)
    expected_path = f"/{MODEL_REPOSITORY}/resolve/{MODEL_REVISION}/{MODEL_FILENAME}"
    if parts.scheme != "https" or parts.hostname != "huggingface.co" or parts.path != expected_path:
        raise DownloadVerificationError(
            "model URL must be the immutable Hugging Face resolve URL for the locked repository/revision/file"
        )


def _source_key(url: str) -> str:
    """Identify the immutable source without persisting query strings or secrets."""
    parts = urlsplit(url)
    return f"{parts.scheme}://{parts.hostname}{parts.path}"


def _file_sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as source:
        for chunk in iter(lambda: source.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def _write_state(path: Path, state: dict[str, object]) -> None:
    temporary = path.with_name(f".{path.name}.tmp-{uuid.uuid4().hex}")
    descriptor = os.open(temporary, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
    try:
        with os.fdopen(descriptor, "w", encoding="utf-8", newline="\n") as output:
            json.dump(state, output, separators=(",", ":"), sort_keys=True)
            output.write("\n")
            output.flush()
            os.fsync(output.fileno())
        os.replace(temporary, path)
    except BaseException:
        temporary.unlink(missing_ok=True)
        raise


def _load_resume_state(
    state_path: Path, partial_path: Path, *, source: str, expected_size: int,
    expected_sha256: str, filename: str,
) -> dict[str, object] | None:
    if not partial_path.exists() and not state_path.exists():
        return None
    if partial_path.is_symlink() or state_path.is_symlink():
        raise DownloadVerificationError("refusing symlinked model download staging files")
    if not partial_path.exists():
        # State is metadata written before the first data byte. Its orphan is safe
        # to remove; it cannot establish that a model or partial file exists.
        state_path.unlink(missing_ok=True)
        return None
    if not state_path.is_file() or not partial_path.is_file():
        raise DownloadVerificationError("model download staging paths are not regular files")
    try:
        state = json.loads(state_path.read_text(encoding="utf-8"))
    except (OSError, UnicodeError, json.JSONDecodeError) as exc:
        raise DownloadVerificationError("model download resume metadata is invalid; preserve and inspect staging files") from exc
    expected = {
        "schema": _STATE_SCHEMA, "source": source, "expected_bytes": expected_size,
        "expected_sha256": expected_sha256, "filename": filename,
    }
    if not isinstance(state, dict) or any(state.get(key) != value for key, value in expected.items()):
        raise DownloadVerificationError("model download staging metadata does not match this immutable lock")
    etag = state.get("etag")
    if etag is not None and (not isinstance(etag, str) or len(etag) > 512 or "\r" in etag or "\n" in etag):
        raise DownloadVerificationError("model download resume validator is malformed")
    size = partial_path.stat().st_size
    if size > expected_size:
        raise DownloadVerificationError("partial model download exceeds the immutable file size")
    return state


def _open_response(
    url: str, *, offset: int, etag: str | None, opener: Callable[..., BinaryIO],
):
    headers: dict[str, str] = {}
    if offset:
        headers["Range"] = f"bytes={offset}-"
        if etag:
            headers["If-Range"] = etag
    request = Request(url, headers=headers)
    try:
        return opener(request, timeout=60)
    except HTTPError as exc:
        if exc.code == 416:
            exc.close()
            raise DownloadVerificationError("origin rejected the partial byte range; staging data was preserved") from None
        exc.close()
        raise DownloadVerificationError(f"pinned model download returned HTTP {exc.code}") from None


def download_verified(
    url: str,
    destination: Path,
    expected_size: int,
    expected_sha256: str = MODEL_SHA256,
    *,
    model_filename: str = MODEL_FILENAME,
    opener: Callable[..., BinaryIO] = urlopen,
) -> Path:
    """Resume an immutable download, then atomically publish only verified bytes."""
    validate_model_url(url)
    destination = Path(destination)
    if type(expected_size) is not int or expected_size <= 0:
        raise DownloadVerificationError("expected_size must be a positive integer")
    if expected_sha256 != MODEL_SHA256 or not re.fullmatch(r"[0-9a-f]{64}", expected_sha256):
        raise DownloadVerificationError("expected SHA-256 differs from the pinned RIISHE model lock")
    if model_filename != MODEL_FILENAME:
        raise DownloadVerificationError("model filename differs from the pinned RIISHE model lock")
    if destination.exists() or destination.is_symlink():
        raise FileExistsError(f"refusing to overwrite existing model file: {destination}")
    destination.parent.mkdir(parents=True, exist_ok=True)
    partial = destination.with_name(f".{destination.name}.partial")
    state_path = destination.with_name(f".{destination.name}.partial.json")
    source = _source_key(url)
    state = _load_resume_state(
        state_path, partial, source=source, expected_size=expected_size,
        expected_sha256=expected_sha256, filename=model_filename,
    )

    # A process may have been interrupted after receiving the last byte but
    # before publishing. Verify that complete staging file without downloading.
    if partial.exists() and partial.stat().st_size == expected_size:
        digest = _file_sha256(partial)
        if digest == expected_sha256:
            validate_artifact(
                revision=MODEL_REVISION, filename=model_filename,
                expected_size=expected_size, actual_size=expected_size,
                expected_sha256=expected_sha256, actual_sha256=digest,
            )
            os.link(partial, destination)
            partial.unlink()
            state_path.unlink(missing_ok=True)
            return destination
        partial.unlink()
        state_path.unlink(missing_ok=True)
        state = None

    offset = partial.stat().st_size if partial.exists() else 0
    response = _open_response(
        url, offset=offset, etag=str(state.get("etag")) if state and state.get("etag") else None,
        opener=opener,
    )
    with response:
        final_url = response.geturl()
        if urlsplit(final_url).scheme != "https":
            raise DownloadVerificationError("model request redirected away from HTTPS")
        status = getattr(response, "status", None)
        if status is None:
            status = response.getcode()
        response_etag = response.headers.get("ETag")
        if response_etag is not None and (len(response_etag) > 512 or "\r" in response_etag or "\n" in response_etag):
            raise DownloadVerificationError("origin supplied an invalid model download validator")

        if offset and status == 200:
            # The server ignored Range or rejected If-Range by returning a new
            # entity. Never append a full response to old bytes: restart cleanly.
            partial.unlink(missing_ok=True)
            state_path.unlink(missing_ok=True)
            state = None
            offset = 0
        elif offset and status == 206:
            content_range = response.headers.get("Content-Range", "")
            match = _CONTENT_RANGE.fullmatch(content_range)
            if not match or tuple(map(int, match.groups())) != (offset, expected_size - 1, expected_size):
                raise DownloadVerificationError("origin returned a mismatched Content-Range; partial data was preserved")
            if state and state.get("etag") and response_etag != state.get("etag"):
                raise DownloadVerificationError("origin validator changed during range resume; partial data was preserved")
        elif offset:
            raise DownloadVerificationError(f"origin returned HTTP {status} instead of a valid byte-range response")
        elif status != 200:
            raise DownloadVerificationError(f"origin returned HTTP {status} instead of a full model response")

        content_length = response.headers.get("Content-Length")
        remaining = expected_size - offset
        if content_length is not None:
            try:
                reported_length = int(content_length)
            except ValueError as exc:
                raise DownloadVerificationError("origin returned an invalid Content-Length") from exc
            if reported_length != remaining:
                raise DownloadVerificationError("HTTP Content-Length differs from immutable model metadata")

        state = {
            "schema": _STATE_SCHEMA, "source": source, "expected_bytes": expected_size,
            "expected_sha256": expected_sha256, "filename": model_filename,
            "etag": response_etag or (state.get("etag") if state else None),
        }
        _write_state(state_path, state)
        digest = hashlib.sha256()
        if offset:
            with partial.open("rb") as existing:
                for chunk in iter(lambda: existing.read(1024 * 1024), b""):
                    digest.update(chunk)
        already_staged = partial.exists()
        flags = os.O_CREAT | os.O_WRONLY | (os.O_APPEND if already_staged else os.O_EXCL)
        descriptor = os.open(partial, flags, 0o600)
        byte_count = offset
        try:
            with os.fdopen(descriptor, "ab" if already_staged else "wb") as output:
                while chunk := response.read(1024 * 1024):
                    byte_count += len(chunk)
                    if byte_count > expected_size:
                        raise DownloadVerificationError("download exceeded the expected GGUF file size")
                    digest.update(chunk)
                    output.write(chunk)
                output.flush()
                os.fsync(output.fileno())
        except BaseException:
            # Keep staging bytes plus lock metadata so a supported server can
            # resume the exact immutable transfer on the next explicit attempt.
            raise

    if byte_count != expected_size:
        raise DownloadVerificationError(
            f"download is incomplete: expected {expected_size} bytes, received {byte_count}; retry to resume"
        )
    actual_sha256 = digest.hexdigest()
    if actual_sha256 != expected_sha256:
        partial.unlink(missing_ok=True)
        state_path.unlink(missing_ok=True)
        raise DownloadVerificationError("model SHA-256 mismatch; corrupt staging data was discarded")
    validate_artifact(
        revision=MODEL_REVISION, filename=model_filename,
        expected_size=expected_size, actual_size=byte_count,
        expected_sha256=expected_sha256, actual_sha256=actual_sha256,
    )
    # A same-volume hard-link is atomic and cannot replace an existing destination.
    os.link(partial, destination)
    partial.unlink()
    state_path.unlink(missing_ok=True)
    return destination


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
        # Error text intentionally avoids source URLs, which may contain a
        # signed redirect query token. Never write request headers or tokens.
        print(f"download_model: {exc}", file=sys.stderr)
        return 2
    print(f"verified_path={path}")
    print(f"size_bytes={path.stat().st_size}")
    print(f"sha256={MODEL_SHA256}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
