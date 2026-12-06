"""Godot-independent, read-only boundary for a future Life Core client adapter."""
from __future__ import annotations

import json
from typing import Any


class LifeCoreBoundaryError(ValueError):
    pass


class LifeCoreAdvisoryBridge:
    """Builds a bounded observation packet; never mutates or persists Life Core."""

    MAX_PACKET_BYTES = 65_536

    @classmethod
    def make_context(cls, snapshot: dict[str, Any], prompt: str, *, user_approved: bool = False) -> dict[str, Any]:
        if user_approved is not True:
            raise LifeCoreBoundaryError("Life Core context sharing requires explicit user approval")
        if not isinstance(snapshot, dict) or not isinstance(prompt, str) or not prompt.strip() or len(prompt) > 4000:
            raise LifeCoreBoundaryError("snapshot and a non-empty prompt of at most 4000 characters are required")
        required = {"creature_id", "identity", "simulation"}
        if not required <= snapshot.keys() or not isinstance(snapshot["identity"], dict) or not isinstance(snapshot["simulation"], dict):
            raise LifeCoreBoundaryError("Life Core snapshot is incomplete")
        identity = snapshot["identity"]
        simulation = snapshot["simulation"]
        if identity.get("id") != snapshot["creature_id"]:
            raise LifeCoreBoundaryError("stable creature identity mismatch")
        if not isinstance(simulation.get("needs"), dict) or not isinstance(simulation.get("current_behaviour"), dict):
            raise LifeCoreBoundaryError("simulation observation is invalid")
        packet = {
            "purpose": "external_non_authoritative_advisory",
            "creature": {"id": snapshot["creature_id"], "name": identity.get("name", "")},
            "observation": {
                "tick": simulation.get("tick"),
                "needs": dict(simulation["needs"]),
                "behaviour": dict(simulation["current_behaviour"]),
            },
            "prompt": prompt,
            "permissions": {"read_only_snapshot": True, "may_mutate_life_core": False},
        }
        if len(json.dumps(packet, ensure_ascii=False).encode("utf-8")) > cls.MAX_PACKET_BYTES:
            raise LifeCoreBoundaryError("Life Core context exceeds the size limit")
        return packet

    @staticmethod
    def accept_suggestion(_snapshot: dict[str, Any], suggestion: Any) -> dict[str, Any]:
        # JSON round-trip detaches caller objects and rejects non-serializable values.
        try:
            detached = json.loads(json.dumps(suggestion, ensure_ascii=False, allow_nan=False))
        except (TypeError, ValueError) as exc:
            raise LifeCoreBoundaryError("suggestion must be JSON-compatible") from exc
        return {"applied": False, "suggestion": detached,
                "message": "Suggestion is advisory output only; Life Core state was not changed."}
