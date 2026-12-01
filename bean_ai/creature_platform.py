"""Persistent, model-independent per-creature care and learning foundation.

This SQLite service stores only explicitly submitted owner input. Its policy cycle
is deterministic and does not generate natural language or train model weights.
"""
from __future__ import annotations

import json
import sqlite3
import threading
import time
import uuid
from pathlib import Path
from typing import Any


class CreaturePlatformError(ValueError):
    """Invalid or unauthorized creature-platform operation."""


SAFE_ACTIONS = {"rest", "explore", "seek_resources", "respond_environment", "interact", "idle"}
BLOCKED_ACTIONS = {"delete_memory", "send_message", "write_file", "execute_code", "external_request"}


def _identifier() -> str:
    return uuid.uuid4().hex


def _text(value: Any, label: str, maximum: int, *, empty: bool = False) -> str:
    if not isinstance(value, str) or len(value) > maximum or (not empty and not value.strip()):
        raise CreaturePlatformError(f"{label} must be {'empty or ' if empty else ''}text of at most {maximum} characters")
    return value.strip()


class CreaturePlatform:
    """SQLite-backed creature records isolated by both owner and creature ID."""

    def __init__(self, database_path: Path):
        self.path = Path(database_path)
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self._lock = threading.RLock()
        self._db = sqlite3.connect(self.path, check_same_thread=False, isolation_level=None)
        self._db.row_factory = sqlite3.Row
        self._db.execute("PRAGMA foreign_keys=ON")
        self._db.execute("PRAGMA journal_mode=WAL")
        self._db.execute("""CREATE TABLE IF NOT EXISTS creature_profiles (
            owner_id TEXT NOT NULL, creature_id TEXT NOT NULL, document_json TEXT NOT NULL,
            revision INTEGER NOT NULL, updated_unix REAL NOT NULL,
            PRIMARY KEY(owner_id, creature_id))""")
        self._closed = False

    def _ensure_open(self) -> None:
        if self._closed:
            raise CreaturePlatformError("creature platform is closed")

    @staticmethod
    def _fresh(creature_id: str, name: str) -> dict[str, Any]:
        return {
            "creature_id": creature_id, "name": name,
            "development": {"health": 1.0, "thirst": 0.2, "mood": 0.6,
                            "trust": 0.0, "bonding": 0.0, "experience": 0, "growth": 0.0},
            "needs": {"hunger": 0.5, "energy": 0.8, "rest": 0.8,
                      "curiosity": 0.5, "comfort": 0.8, "social": 0.8},
            "knowledge": [], "memories": [], "skills": [], "tasks": [],
            "autonomy": "supervised",
        }

    def create(self, owner_id: str, name: str, *, creature_id: str | None = None) -> dict[str, Any]:
        owner_id = _text(owner_id, "owner_id", 128)
        name = _text(name, "name", 100)
        creature_id = _text(creature_id or _identifier(), "creature_id", 128)
        document = self._fresh(creature_id, name)
        with self._lock:
            self._ensure_open()
            try:
                self._db.execute("INSERT INTO creature_profiles VALUES (?, ?, ?, 1, ?)",
                                 (owner_id, creature_id, json.dumps(document, allow_nan=False), time.time()))
            except sqlite3.IntegrityError as exc:
                raise CreaturePlatformError("creature already exists for this owner") from exc
        return {"profile": document, "revision": 1}

    def load(self, owner_id: str, creature_id: str) -> dict[str, Any]:
        owner_id = _text(owner_id, "owner_id", 128)
        creature_id = _text(creature_id, "creature_id", 128)
        with self._lock:
            self._ensure_open()
            row = self._db.execute("SELECT document_json, revision FROM creature_profiles WHERE owner_id=? AND creature_id=?",
                                   (owner_id, creature_id)).fetchone()
        if row is None:
            raise CreaturePlatformError("creature not found for this owner")
        return {"profile": json.loads(row["document_json"]), "revision": int(row["revision"])}

    def _change(self, owner_id: str, creature_id: str, operation) -> dict[str, Any]:
        owner_id = _text(owner_id, "owner_id", 128)
        creature_id = _text(creature_id, "creature_id", 128)
        with self._lock:
            self._ensure_open()
            self._db.execute("BEGIN IMMEDIATE")
            try:
                row = self._db.execute("SELECT document_json, revision FROM creature_profiles WHERE owner_id=? AND creature_id=?",
                                       (owner_id, creature_id)).fetchone()
                if row is None:
                    raise CreaturePlatformError("creature not found for this owner")
                profile = json.loads(row["document_json"])
                result = operation(profile)
                revision = int(row["revision"]) + 1
                self._db.execute("UPDATE creature_profiles SET document_json=?, revision=?, updated_unix=? WHERE owner_id=? AND creature_id=?",
                                 (json.dumps(profile, ensure_ascii=False, allow_nan=False), revision, time.time(), owner_id, creature_id))
                self._db.execute("COMMIT")
                return {"profile": profile, "revision": revision, "result": result}
            except Exception:
                self._db.execute("ROLLBACK")
                raise

    def feed(self, owner_id: str, creature_id: str, food: str, *, preference: str = "") -> dict[str, Any]:
        if not isinstance(food, str) or food not in {"berry", "leaf", "nectar", "seed", "mineral"}:
            raise CreaturePlatformError("food is not in the safe feeding catalog")
        def apply(profile):
            liked = not preference or food == preference
            profile["needs"]["hunger"] = max(0.0, profile["needs"]["hunger"] - (0.38 if liked else 0.24))
            profile["needs"]["energy"] = min(1.0, profile["needs"]["energy"] + 0.1)
            profile["development"]["mood"] = min(1.0, max(0.0, profile["development"]["mood"] + (0.1 if liked else -0.04)))
            profile["development"]["trust"] = min(1.0, profile["development"]["trust"] + 0.025)
            profile["development"]["bonding"] = min(1.0, profile["development"]["bonding"] + 0.02)
            profile["development"]["experience"] += 1
            self._remember(profile, "experience", f"Owner fed {food}; response: {'preferred' if liked else 'accepted'}", "owner_interaction")
            return {"liked": liked, "hunger": profile["needs"]["hunger"]}
        return self._change(owner_id, creature_id, apply)

    @staticmethod
    def _remember(profile: dict[str, Any], kind: str, text: str, provenance: str) -> str:
        memory_id = _identifier()
        profile["memories"].append({"id": memory_id, "kind": kind, "text": text[:512],
                                    "provenance": provenance, "created_unix": time.time()})
        del profile["memories"][:-512]
        return memory_id

    def introduce_knowledge(self, owner_id: str, creature_id: str, source: str, text: str,
                            *, owner_confirmed: bool = False) -> dict[str, Any]:
        if owner_confirmed is not True:
            raise CreaturePlatformError("owner confirmation is required before knowledge ingestion")
        source, text = _text(source, "source", 256), _text(text, "knowledge", 16_384)
        def apply(profile):
            if len(profile["knowledge"]) >= 256:
                raise CreaturePlatformError("creature knowledge limit reached")
            item = {"id": _identifier(), "source": source, "text": text,
                    "consent_scope": "owner_private", "introduced_unix": time.time()}
            item["memory_id"] = self._remember(profile, "semantic", text, source)
            profile["knowledge"].append(item)
            return {"knowledge_id": item["id"], "source": source}
        return self._change(owner_id, creature_id, apply)

    def forget_knowledge(self, owner_id: str, creature_id: str, knowledge_id: str) -> dict[str, Any]:
        def apply(profile):
            found = next((item for item in profile["knowledge"] if item["id"] == knowledge_id), None)
            if found is None:
                raise CreaturePlatformError("knowledge item not found")
            profile["knowledge"].remove(found)
            profile["memories"] = [memory for memory in profile["memories"]
                                   if memory["id"] != found["memory_id"]]
            return {"forgotten": knowledge_id}
        return self._change(owner_id, creature_id, apply)

    def teach(self, owner_id: str, creature_id: str, name: str, example_input: str,
              expected: str, *, description: str = "", kind: str = "demonstration") -> dict[str, Any]:
        name = _text(name, "skill name", 80)
        example_input = _text(example_input, "example input", 2000)
        expected = _text(expected, "expected behavior", 2000)
        description = _text(description, "description", 1000, empty=True)
        if kind not in {"demonstration", "instruction", "correction"}:
            raise CreaturePlatformError("unsupported lesson type")
        def apply(profile):
            skill = next((item for item in profile["skills"] if item["name"].casefold() == name.casefold()), None)
            if skill is None:
                if len(profile["skills"]) >= 128:
                    raise CreaturePlatformError("creature skill limit reached")
                skill = {"id": _identifier(), "name": name, "description": description,
                         "examples": [], "practice_history": [], "successes": 0, "errors": 0,
                         "mastery": 0.0, "confidence": 0.2, "feedback": []}
                profile["skills"].append(skill)
            if len(skill["examples"]) >= 128:
                raise CreaturePlatformError("skill example limit reached")
            skill["examples"].append({"input": example_input, "expected": expected, "kind": kind})
            if kind == "demonstration":
                skill["confidence"] = min(1.0, skill["confidence"] + 0.08)
            self._remember(profile, "procedural", f"Learned skill {name}: {expected}", "owner_" + kind)
            return {"skill_id": skill["id"], "mastery": skill["mastery"], "confidence": skill["confidence"]}
        return self._change(owner_id, creature_id, apply)

    def record_practice(self, owner_id: str, creature_id: str, skill_id: str,
                        input_text: str, *, success: bool, feedback: str = "") -> dict[str, Any]:
        if type(success) is not bool:
            raise CreaturePlatformError("practice outcome must be owner-rated boolean")
        input_text, feedback = _text(input_text, "practice input", 2000), _text(feedback, "feedback", 1000, empty=True)
        def apply(profile):
            skill = next((item for item in profile["skills"] if item["id"] == skill_id), None)
            if skill is None:
                raise CreaturePlatformError("skill not found")
            skill["practice_history"].append({"input": input_text, "success": success,
                                               "feedback": feedback, "created_unix": time.time()})
            del skill["practice_history"][:-512]
            if success:
                skill["successes"] += 1
                skill["mastery"] += (1.0 - skill["mastery"]) * 0.12
                skill["confidence"] = min(1.0, skill["confidence"] + 0.08)
            else:
                skill["errors"] += 1
                skill["confidence"] = max(0.0, skill["confidence"] - 0.05)
                if feedback:
                    skill["feedback"].append(feedback)
                    del skill["feedback"][:-128]
            self._remember(profile, "procedural", f"Practice {skill['name']}: {'success' if success else 'needs correction'}; {feedback}", "owner_feedback")
            return {"mastery": skill["mastery"], "confidence": skill["confidence"]}
        return self._change(owner_id, creature_id, apply)

    def propose_task(self, owner_id: str, creature_id: str, request: str,
                     objective: str, action: str) -> dict[str, Any]:
        request, objective = _text(request, "request", 2000), _text(objective, "objective", 1000)
        action = _text(action, "action", 64)
        def apply(profile):
            safe = action in SAFE_ACTIONS
            task = {"id": _identifier(), "request": request, "objective": objective,
                    "capability": action, "permission": "allowed_safe_in_app" if safe else "awaiting_owner_approval",
                    "status": "proposed" if safe else "awaiting_approval", "result": "",
                    "created_unix": time.time()}
            profile["tasks"].append(task)
            del profile["tasks"][:-256]
            return task.copy()
        return self._change(owner_id, creature_id, apply)

    def run_cycle(self, owner_id: str, creature_id: str) -> dict[str, Any]:
        """Select and execute exactly one deterministic in-app care action."""
        def apply(profile):
            needs = profile["needs"]
            action = ("seek_resources" if needs["hunger"] > 0.68 else
                      "rest" if needs["energy"] < 0.28 or needs["rest"] < 0.22 else
                      "explore" if needs["curiosity"] > 0.72 else
                      "interact" if needs["social"] < 0.3 else "idle")
            task = {"id": _identifier(), "request": "Autonomous care cycle",
                    "objective": "Respond to current creature needs", "capability": action,
                    "permission": "allowed_safe_in_app", "status": "completed",
                    "result": f"Completed one safe in-app action: {action}", "created_unix": time.time()}
            if action not in SAFE_ACTIONS:
                task["status"], task["permission"] = "denied", "denied"
            elif action == "seek_resources":
                needs["hunger"] = max(0.0, needs["hunger"] - 0.1)
            elif action == "rest":
                needs["energy"] = min(1.0, needs["energy"] + 0.2)
                needs["rest"] = min(1.0, needs["rest"] + 0.2)
            elif action == "explore":
                profile["development"]["experience"] += 1
                needs["curiosity"] = max(0.0, needs["curiosity"] - 0.05)
            elif action == "interact":
                profile["development"]["trust"] = min(1.0, profile["development"]["trust"] + 0.02)
                profile["development"]["bonding"] = min(1.0, profile["development"]["bonding"] + 0.02)
            profile["tasks"].append(task)
            del profile["tasks"][:-256]
            self._remember(profile, "experience", task["result"], "deterministic_life_policy")
            return {"task": task, "reasoning_mode": "deterministic_life_policy_not_language_model",
                    "language_provider": "not_used_by_this_deterministic_cycle"}
        return self._change(owner_id, creature_id, apply)

    def close(self) -> None:
        with self._lock:
            if not self._closed:
                self._db.close()
                self._closed = True
