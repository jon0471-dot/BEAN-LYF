"""Small, bounded reader for GGUF identity metadata used before native loading.

This intentionally reads only the standard header and metadata. It does not
parse tensors or claim that metadata attests to a publisher or license.
"""
from __future__ import annotations

import hashlib
import struct
from dataclasses import dataclass
from pathlib import Path
from typing import BinaryIO


class GGUFError(ValueError):
    pass


@dataclass(frozen=True, slots=True)
class GGUFIdentity:
    version: int
    architecture: str
    quantization: str
    context_length: int | None
    tensor_count: int
    tokenizer_model: str | None = None
    tokenizer_pre: str | None = None
    token_count: int | None = None
    chat_template_sha256: str | None = None
    chat_template_bytes: int | None = None
    bos_token_id: int | None = None
    eos_token_id: int | None = None


_FILE_TYPES = {
    0: "F32", 1: "F16", 2: "Q4_0", 3: "Q4_1", 7: "Q8_0",
    8: "Q5_0", 9: "Q5_1", 10: "Q2_K", 11: "Q3_K_S", 12: "Q3_K_M",
    13: "Q3_K_L", 14: "Q4_K_S", 15: "Q4_K_M", 16: "Q5_K_S",
    17: "Q5_K_M", 18: "Q6_K", 19: "IQ2_XXS", 20: "IQ2_XS",
    21: "Q2_K_S", 22: "IQ3_XS", 23: "IQ3_XXS", 24: "IQ1_S",
    25: "IQ4_NL", 26: "IQ3_S", 27: "IQ3_M", 28: "IQ2_S",
    29: "IQ2_M", 30: "IQ4_XS", 31: "IQ1_M", 32: "BF16",
    36: "TQ1_0", 37: "TQ2_0", 38: "MXFP4_MOE", 39: "NVFP4",
    40: "Q1_0", 41: "Q2_0", 42: "F8_E4M3", 1024: "GUESSED",
}
_SCALAR_BYTES = {0: 1, 1: 1, 2: 2, 3: 2, 4: 4, 5: 4, 6: 4,
                 7: 1, 10: 8, 11: 8, 12: 8}
_MAX_METADATA_ITEMS = 100_000
_MAX_STRING_BYTES = 1_048_576
_MAX_ARRAY_ITEMS = 10_000_000


def _read_exact(file: BinaryIO, size: int) -> bytes:
    value = file.read(size)
    if len(value) != size:
        raise GGUFError("Truncated GGUF metadata")
    return value


def _u32(file: BinaryIO) -> int:
    return struct.unpack("<I", _read_exact(file, 4))[0]


def _u64(file: BinaryIO) -> int:
    return struct.unpack("<Q", _read_exact(file, 8))[0]


def _string(file: BinaryIO) -> str:
    length = _u64(file)
    if length > _MAX_STRING_BYTES:
        raise GGUFError("GGUF metadata string exceeds the 1 MiB safety limit")
    try:
        return _read_exact(file, length).decode("utf-8")
    except UnicodeDecodeError as exc:
        raise GGUFError("GGUF metadata string is not valid UTF-8") from exc


def _skip_value(file: BinaryIO, value_type: int, file_size: int) -> None:
    if value_type in _SCALAR_BYTES:
        file.seek(_SCALAR_BYTES[value_type], 1)
    elif value_type == 8:
        length = _u64(file)
        if length > _MAX_STRING_BYTES:
            raise GGUFError("GGUF metadata string exceeds the 1 MiB safety limit")
        file.seek(length, 1)
    elif value_type == 9:
        item_type = _u32(file)
        count = _u64(file)
        if count > _MAX_ARRAY_ITEMS or item_type == 9:
            raise GGUFError("Unsupported or oversized nested GGUF array")
        if item_type in _SCALAR_BYTES:
            file.seek(_SCALAR_BYTES[item_type] * count, 1)
        elif item_type == 8:
            for _ in range(count):
                length = _u64(file)
                if length > _MAX_STRING_BYTES:
                    raise GGUFError("GGUF array string exceeds the safety limit")
                file.seek(length, 1)
        else:
            raise GGUFError(f"Unsupported GGUF array value type {item_type}")
    else:
        raise GGUFError(f"Unsupported GGUF metadata value type {value_type}")
    if file.tell() > file_size:
        raise GGUFError("GGUF metadata offset exceeds file size")


def _read_string_array_count(file: BinaryIO, file_size: int) -> int:
    item_type = _u32(file)
    count = _u64(file)
    if item_type != 8 or count < 1 or count > _MAX_ARRAY_ITEMS:
        raise GGUFError("GGUF tokenizer token array must contain a bounded non-empty string list")
    for _ in range(count):
        length = _u64(file)
        if length > _MAX_STRING_BYTES:
            raise GGUFError("GGUF tokenizer token exceeds the 1 MiB safety limit")
        try:
            _read_exact(file, length).decode("utf-8")
        except UnicodeDecodeError as exc:
            raise GGUFError("GGUF tokenizer token is not valid UTF-8") from exc
        if file.tell() > file_size:
            raise GGUFError("GGUF tokenizer token offset exceeds file size")
    return count


def read_gguf_identity(path: Path) -> GGUFIdentity:
    """Read bounded model, tokenizer, template, and quantization identity metadata."""
    path = Path(path)
    try:
        file_size = path.stat().st_size
        with path.open("rb") as file:
            if _read_exact(file, 4) != b"GGUF":
                raise GGUFError("Model file does not have the GGUF magic header")
            version = _u32(file)
            if version not in {2, 3}:
                raise GGUFError(f"Unsupported GGUF container version {version}")
            tensor_count = _u64(file)
            metadata_count = _u64(file)
            if tensor_count > 10_000_000 or metadata_count > _MAX_METADATA_ITEMS:
                raise GGUFError("GGUF header counts exceed safety limits")
            metadata: dict[str, object] = {}
            chat_template_sha256: str | None = None
            chat_template_bytes: int | None = None
            for _ in range(metadata_count):
                key = _string(file)
                value_type = _u32(file)
                if key == "general.architecture":
                    if value_type != 8:
                        raise GGUFError("GGUF general.architecture must be a string")
                    metadata[key] = _string(file)
                elif key == "general.file_type":
                    if value_type not in {4, 5, 10, 11}:
                        raise GGUFError("GGUF general.file_type must be an integer")
                    raw = _read_exact(file, _SCALAR_BYTES[value_type])
                    metadata[key] = int.from_bytes(raw, "little", signed=value_type in {5, 11})
                elif key.endswith(".context_length"):
                    if value_type not in {4, 5, 10, 11}:
                        _skip_value(file, value_type, file_size)
                        continue
                    raw = _read_exact(file, _SCALAR_BYTES[value_type])
                    metadata[key] = int.from_bytes(raw, "little", signed=value_type in {5, 11})
                elif key in {"tokenizer.ggml.model", "tokenizer.ggml.pre"}:
                    if value_type != 8:
                        raise GGUFError(f"GGUF {key} must be a string")
                    metadata[key] = _string(file)
                elif key == "tokenizer.ggml.tokens":
                    if value_type != 9:
                        raise GGUFError("GGUF tokenizer.ggml.tokens must be a string array")
                    metadata[key] = _read_string_array_count(file, file_size)
                elif key == "tokenizer.chat_template":
                    if value_type != 8:
                        raise GGUFError("GGUF tokenizer.chat_template must be a string")
                    template = _string(file)
                    if not template.strip():
                        raise GGUFError("GGUF chat template is empty")
                    template_bytes = template.encode("utf-8")
                    chat_template_sha256 = hashlib.sha256(template_bytes).hexdigest()
                    chat_template_bytes = len(template_bytes)
                elif key in {"tokenizer.ggml.bos_token_id", "tokenizer.ggml.eos_token_id"}:
                    if value_type not in {4, 5, 10, 11}:
                        raise GGUFError(f"GGUF {key} must be an integer")
                    raw = _read_exact(file, _SCALAR_BYTES[value_type])
                    metadata[key] = int.from_bytes(raw, "little", signed=value_type in {5, 11})
                else:
                    _skip_value(file, value_type, file_size)
                if file.tell() > file_size:
                    raise GGUFError("GGUF metadata offset exceeds file size")
    except OSError as exc:
        raise GGUFError(f"Could not read GGUF identity: {exc}") from exc
    architecture = metadata.get("general.architecture")
    file_type = metadata.get("general.file_type")
    if not isinstance(architecture, str) or not architecture:
        raise GGUFError("GGUF is missing general.architecture")
    if type(file_type) is not int or file_type not in _FILE_TYPES:
        raise GGUFError(f"GGUF uses an unrecognized file_type quantization: {file_type!r}")
    context = metadata.get(f"{architecture}.context_length")
    if context is not None and (type(context) is not int or context <= 0):
        raise GGUFError("GGUF context_length is invalid")
    tokenizer_model = metadata.get("tokenizer.ggml.model")
    tokenizer_pre = metadata.get("tokenizer.ggml.pre")
    token_count = metadata.get("tokenizer.ggml.tokens")
    bos_token_id = metadata.get("tokenizer.ggml.bos_token_id")
    eos_token_id = metadata.get("tokenizer.ggml.eos_token_id")
    if type(token_count) is not int or token_count <= 0:
        raise GGUFError("GGUF tokenizer vocabulary is missing or empty")
    for name, token_id in (("BOS", bos_token_id), ("EOS", eos_token_id)):
        if type(token_id) is not int or token_id < 0 or token_id >= token_count:
            raise GGUFError(f"GGUF {name} token ID is missing or outside the tokenizer vocabulary")
    return GGUFIdentity(
        version, architecture, _FILE_TYPES[file_type], context, tensor_count,
        tokenizer_model if isinstance(tokenizer_model, str) and tokenizer_model else None,
        tokenizer_pre if isinstance(tokenizer_pre, str) and tokenizer_pre else None,
        token_count if type(token_count) is int else None,
        chat_template_sha256, chat_template_bytes,
        bos_token_id if type(bos_token_id) is int else None,
        eos_token_id if type(eos_token_id) is int else None,
    )
