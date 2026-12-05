"""Strict validation of untrusted RIISHE-generated companion identity data.

No model output is executed or persisted here. Only the explicit Rust approval
command may save a validated proposal after the owner reviews it.
"""
from __future__ import annotations

import json
from typing import Any

PALETTE = frozenset({"#c99b52", "#7da9a0", "#a58bc7", "#d98788"})
LIMITS = {"name": 48, "appearance": 1200, "personality": 500, "purpose": 500}


def validate_draft(value: Any) -> dict[str, str]:
    if not isinstance(value, dict) or set(value) != {*LIMITS, "accent"}:
        raise ValueError("Identity proposal must contain only the approved fields")
    draft: dict[str, str] = {}
    for field, maximum in LIMITS.items():
        text = value[field]
        if not isinstance(text, str) or not text.strip() or len(text.strip()) > maximum:
            raise ValueError(f"Invalid {field} in identity proposal")
        if any(ord(c) < 32 and c not in "\n\t" for c in text):
            raise ValueError(f"Control characters are not allowed in {field}")
        draft[field] = text.strip()
    accent = value["accent"]
    if not isinstance(accent, str) or accent.lower() not in PALETTE:
        raise ValueError("Identity colour must be one of the approved presentation choices")
    draft["accent"] = accent.lower()
    return draft


def parse_model_draft(output: str) -> dict[str, str]:
    if not isinstance(output, str) or len(output.encode("utf-8")) > 8192:
        raise ValueError("Identity output is outside the bounded JSON size")
    try:
        value = json.loads(output)
    except (json.JSONDecodeError, UnicodeError) as exc:
        raise ValueError("RIISHE did not return a JSON identity proposal") from exc
    return validate_draft(value)
