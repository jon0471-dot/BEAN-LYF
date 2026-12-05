"""Authenticated-service backing store for one canonical creature brain.

Godot owns the authoritative physical profile and life revision. This module owns
only per-creature cognitive records. Life snapshots are version/hash cursors,
not a second physical-state database. Cross-process writes arrive through an
idempotent, per-creature ordered event stream.
"""
from __future__ import annotations

import copy
import hashlib
import json
import math
import sqlite3
import threading
import time
import uuid
from pathlib import Path
from typing import Any


IDENTITY_CONTRACT = "bean.creature.identity"
IDENTITY_SCHEMA = 1
BRAIN_SCHEMA = 1
EVENT_SCHEMA = 1
LIFE_PROFILE_SCHEMA = 3
MAX_EVENT_BYTES = 65_536
MAX_MEMORIES = 512
MAX_KNOWLEDGE = 256
MAX_SKILLS = 128
MAX_TASKS = 256
SAFE_ACTIONS = {"rest", "explore", "seek_resources", "respond_environment", "interact", "idle"}


class CreaturePlatformError(ValueError):
    """Invalid, stale, unauthorized, or unavailable creature operation."""


def _uuid(value: Any, label: str) -> str:
    if not isinstance(value, str):
        raise CreaturePlatformError(f"{label} must be a canonical UUID")
    try:
        canonical = str(uuid.UUID(value))
    except (ValueError, AttributeError) as exc:
        raise CreaturePlatformError(f"{label} must be a canonical UUID") from exc
    if canonical != value:
        raise CreaturePlatformError(f"{label} must be a lowercase canonical UUID")
    return canonical


def _text(value: Any, label: str, maximum: int, *, empty: bool = False) -> str:
    if not isinstance(value, str) or len(value) > maximum or (not empty and not value.strip()):
        raise CreaturePlatformError(f"{label} must be {'optional ' if empty else ''}text up to {maximum} characters")
    return value.strip()


def _json_bytes(value: Any) -> bytes:
    try:
        return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"), allow_nan=False).encode("utf-8")
    except (TypeError, ValueError) as exc:
        raise CreaturePlatformError("value must be finite JSON data") from exc


def _normalize_integer_fields(value: dict[str, Any], keys: tuple[str, ...]) -> None:
    """Normalize whole-valued JSON float integers for Godot interoperability."""
    for key in keys:
        number = value.get(key)
        if type(number) is float and math.isfinite(number) and number.is_integer():
            value[key] = int(number)


class CreaturePlatform:
    """Cognitive records keyed by an installation-bound owner and Godot UUID."""

    def __init__(self, database_path: Path):
        self.path = Path(database_path)
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self._lock = threading.RLock()
        self._db = sqlite3.connect(self.path, check_same_thread=False, isolation_level=None, timeout=10)
        self._db.row_factory = sqlite3.Row
        self._db.execute("PRAGMA foreign_keys=ON")
        self._db.execute("PRAGMA journal_mode=WAL")
        # WAL commits report success only after SQLite requests an fsync of the
        # WAL (subject to filesystem/device honoring that request).
        self._db.execute("PRAGMA synchronous=FULL")
        self._db.executescript("""
            CREATE TABLE IF NOT EXISTS creature_service_meta (
                key TEXT PRIMARY KEY, value TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS creature_brains (
                owner_id TEXT NOT NULL, creature_id TEXT NOT NULL,
                profile_schema INTEGER NOT NULL, life_revision INTEGER NOT NULL,
                life_digest TEXT NOT NULL, last_sequence INTEGER NOT NULL,
                cognitive_revision INTEGER NOT NULL, document_json TEXT NOT NULL,
                updated_unix REAL NOT NULL,
                PRIMARY KEY(owner_id, creature_id)
            );
            CREATE TABLE IF NOT EXISTS creature_events (
                owner_id TEXT NOT NULL, creature_id TEXT NOT NULL,
                event_id TEXT NOT NULL, sequence INTEGER NOT NULL,
                payload_digest TEXT NOT NULL, response_json TEXT NOT NULL,
                applied_unix REAL NOT NULL,
                PRIMARY KEY(owner_id, creature_id, event_id),
                UNIQUE(owner_id, creature_id, sequence),
                FOREIGN KEY(owner_id, creature_id) REFERENCES creature_brains(owner_id, creature_id)
            );
        """)
        self._db.execute("INSERT OR IGNORE INTO creature_service_meta(key,value) VALUES('owner_id',?)", (str(uuid.uuid4()),))
        row = self._db.execute("SELECT value FROM creature_service_meta WHERE key='owner_id'").fetchone()
        self.owner_id = str(row["value"])
        self._closed = False

    def _ensure_open(self) -> None:
        if self._closed:
            raise CreaturePlatformError("creature brain store is closed")

    @staticmethod
    def canonical_identity(creature_id: str, life_revision: int, *, profile_schema: int = LIFE_PROFILE_SCHEMA,
                           name: str = "", description: str = "") -> dict[str, Any]:
        creature_id = _uuid(creature_id, "creature_id")
        if type(life_revision) is not int or life_revision < 0:
            raise CreaturePlatformError("life_revision must be a non-negative integer")
        if type(profile_schema) is not int or profile_schema != LIFE_PROFILE_SCHEMA:
            raise CreaturePlatformError("unsupported Life Core profile schema")
        return {
            "contract": IDENTITY_CONTRACT, "schema_version": IDENTITY_SCHEMA,
            "creature_id": creature_id, "profile_schema": profile_schema,
            "life_revision": life_revision, "name": _text(name, "name", 100, empty=True),
            "description": _text(description, "description", 4000, empty=True),
        }

    @staticmethod
    def _fresh(creature_id: str) -> dict[str, Any]:
        return {
            "schema_version": BRAIN_SCHEMA, "creature_id": creature_id,
            "knowledge": [], "memories": [], "skills": [], "tasks": [],
        }

    def status(self) -> dict[str, Any]:
        with self._lock:
            self._ensure_open()
            count = int(self._db.execute("SELECT COUNT(*) FROM creature_brains WHERE owner_id=?", (self.owner_id,)).fetchone()[0])
        return {"contract": IDENTITY_CONTRACT, "identity_schema": IDENTITY_SCHEMA,
                "brain_schema": BRAIN_SCHEMA, "life_profile_schema": LIFE_PROFILE_SCHEMA,
                "owner_scope": "local_service_installation", "creature_count": count,
                "persistence": "sqlite_wal", "language_generation": "not_used_by_creature_service"}

    def _brain_row(self, creature_id: str) -> sqlite3.Row | None:
        return self._db.execute("SELECT * FROM creature_brains WHERE owner_id=? AND creature_id=?",
                                (self.owner_id, creature_id)).fetchone()

    def get_brain(self, creature_id: str) -> dict[str, Any]:
        creature_id = _uuid(creature_id, "creature_id")
        with self._lock:
            self._ensure_open()
            row = self._brain_row(creature_id)
        if row is None:
            raise CreaturePlatformError("No synchronized brain exists for this creature ID")
        document = json.loads(row["document_json"])
        return {"identity": self.canonical_identity(creature_id, int(row["life_revision"]),
                    profile_schema=int(row["profile_schema"])),
                "brain": document, "last_sequence": int(row["last_sequence"]),
                "cognitive_revision": int(row["cognitive_revision"]),
                "pending_sync": False}

    def apply_event(self, event: dict[str, Any]) -> dict[str, Any]:
        required = {"schema_version", "event_id", "sequence", "creature_id", "kind", "payload"}
        if not isinstance(event, dict):
            raise CreaturePlatformError("unsupported or malformed creature event contract")
        event = copy.deepcopy(event)
        if set(event) != required:
            raise CreaturePlatformError("unsupported or malformed creature event contract")
        _normalize_integer_fields(event, ("schema_version", "sequence"))
        if event.get("kind") == "life.snapshot" and isinstance(event.get("payload"), dict):
            identity = event["payload"].get("identity")
            if isinstance(identity, dict):
                _normalize_integer_fields(identity, ("schema_version", "profile_schema", "life_revision"))
        if type(event.get("schema_version")) is not int or event["schema_version"] != EVENT_SCHEMA:
            raise CreaturePlatformError("unsupported or malformed creature event contract")
        event_id = _uuid(event["event_id"], "event_id")
        creature_id = _uuid(event["creature_id"], "creature_id")
        sequence = event["sequence"]
        if type(sequence) is not int or not 1 <= sequence <= 2**63 - 1:
            raise CreaturePlatformError("event sequence must be a positive integer")
        if not isinstance(event["kind"], str) or not isinstance(event["payload"], dict):
            raise CreaturePlatformError("event kind and payload have invalid types")
        encoded = _json_bytes(event)
        if len(encoded) > MAX_EVENT_BYTES:
            raise CreaturePlatformError("creature event exceeds 64 KiB")
        digest = hashlib.sha256(encoded).hexdigest()
        with self._lock:
            self._ensure_open()
            self._db.execute("BEGIN IMMEDIATE")
            try:
                duplicate = self._db.execute(
                    "SELECT payload_digest,response_json,sequence FROM creature_events WHERE owner_id=? AND creature_id=? AND event_id=?",
                    (self.owner_id, creature_id, event_id)).fetchone()
                if duplicate is not None:
                    if duplicate["payload_digest"] != digest:
                        raise CreaturePlatformError("event ID was reused with different content")
                    try:
                        response = json.loads(duplicate["response_json"])
                    except (ValueError, TypeError) as exc:
                        raise CreaturePlatformError("stored event receipt is corrupt; preserve for repair") from exc
                    cursor = self._brain_row(creature_id)
                    if (not isinstance(response, dict) or type(response.get("contract_version")) is not int
                            or response["contract_version"] != EVENT_SCHEMA
                            or response.get("event_id") != event_id or response.get("creature_id") != creature_id
                            or type(response.get("sequence")) is not int or response["sequence"] != duplicate["sequence"]
                            or response["sequence"] != sequence or cursor is None
                            or cursor["last_sequence"] < sequence):
                        raise CreaturePlatformError("stored event receipt conflicts with brain cursor; preserve for repair")
                    self._db.execute("COMMIT")
                    return {**response, "duplicate": True}
                row = self._brain_row(creature_id)
                if row is None:
                    if event["kind"] != "life.snapshot":
                        raise CreaturePlatformError("first event for a creature must synchronize its Life Core snapshot")
                    document = self._fresh(creature_id)
                    last_sequence = 0
                    life_revision = -1
                    profile_schema = LIFE_PROFILE_SCHEMA
                    life_digest = ""
                    cognitive_revision = 0
                else:
                    document = json.loads(row["document_json"])
                    last_sequence = int(row["last_sequence"])
                    life_revision = int(row["life_revision"])
                    profile_schema = int(row["profile_schema"])
                    life_digest = str(row["life_digest"])
                    cognitive_revision = int(row["cognitive_revision"])
                if sequence != last_sequence + 1:
                    raise CreaturePlatformError(f"event sequence gap/stale update: expected {last_sequence + 1}, received {sequence}")
                result, profile_schema, life_revision, life_digest = self._apply_kind(
                    event["kind"], event["payload"], creature_id, document,
                    profile_schema, life_revision, life_digest,
                )
                cognitive_revision += 1
                response = {"contract_version": EVENT_SCHEMA, "event_id": event_id,
                            "creature_id": creature_id, "sequence": sequence,
                            "life_revision": life_revision, "cognitive_revision": cognitive_revision,
                            "result": result}
                now = time.time()
                self._db.execute(
                    "INSERT INTO creature_brains VALUES(?,?,?,?,?,?,?,?,?) "
                    "ON CONFLICT(owner_id,creature_id) DO UPDATE SET profile_schema=excluded.profile_schema, "
                    "life_revision=excluded.life_revision, life_digest=excluded.life_digest, "
                    "last_sequence=excluded.last_sequence, cognitive_revision=excluded.cognitive_revision, "
                    "document_json=excluded.document_json, updated_unix=excluded.updated_unix",
                    (self.owner_id, creature_id, profile_schema, life_revision, life_digest, sequence,
                     cognitive_revision, json.dumps(document, ensure_ascii=False, allow_nan=False), now),
                )
                self._db.execute("INSERT INTO creature_events VALUES(?,?,?,?,?,?,?)",
                    (self.owner_id, creature_id, event_id, sequence, digest,
                     json.dumps(response, ensure_ascii=False, allow_nan=False), now))
                self._db.execute("COMMIT")
                return {**response, "duplicate": False}
            except Exception:
                self._db.execute("ROLLBACK")
                raise

    def _apply_kind(self, kind: str, payload: dict[str, Any], creature_id: str,
                    document: dict[str, Any], profile_schema: int,
                    life_revision: int, life_digest: str) -> tuple[dict[str, Any], int, int, str]:
        if kind == "life.snapshot":
            identity = payload.get("identity")
            physical = payload.get("physical")
            if not isinstance(identity, dict) or not isinstance(physical, dict):
                raise CreaturePlatformError("Life Core snapshot requires identity and physical state")
            expected = {"contract", "schema_version", "creature_id", "profile_schema", "life_revision", "name", "description"}
            if (set(identity) != expected or identity.get("contract") != IDENTITY_CONTRACT
                    or type(identity.get("schema_version")) is not int
                    or identity["schema_version"] != IDENTITY_SCHEMA
                    or identity.get("creature_id") != creature_id):
                raise CreaturePlatformError("shared creature identity contract mismatch")
            # Normalize only finite integral JSON revisions; fractions,
            # booleans, and negative values remain invalid.
            _normalize_integer_fields(identity, ("schema_version", "profile_schema", "life_revision"))
            if (type(identity.get("profile_schema")) is not int
                    or identity["profile_schema"] != LIFE_PROFILE_SCHEMA
                    or type(identity.get("life_revision")) is not int or identity["life_revision"] < 0):
                raise CreaturePlatformError("Life Core profile version or revision is stale/unsupported")
            if not all(isinstance(identity.get(key), str) for key in ("name", "description")):
                raise CreaturePlatformError("shared creature identity text is invalid")
            for key in ("needs", "development", "habitat_id"):
                if key not in physical:
                    raise CreaturePlatformError(f"physical snapshot is missing {key}")
            _json_bytes(physical)
            revision = int(identity["life_revision"])
            state_digest = hashlib.sha256(_json_bytes({"identity": identity, "physical": physical})).hexdigest()
            if revision < life_revision:
                raise CreaturePlatformError("stale Life Core revision rejected")
            if revision == life_revision and life_digest and state_digest != life_digest:
                raise CreaturePlatformError("same Life Core revision has conflicting state")
            return ({"synchronized": True, "life_state_digest": state_digest}, LIFE_PROFILE_SCHEMA, revision, state_digest)
        if document.get("schema_version") != BRAIN_SCHEMA:
            raise CreaturePlatformError("unsupported cognitive document schema")
        if kind == "knowledge.add":
            if payload.get("owner_confirmed") is not True:
                raise CreaturePlatformError("explicit owner consent is required for knowledge ingestion")
            source = _text(payload.get("source"), "source", 256)
            text = _text(payload.get("text"), "knowledge text", 16_384)
            if len(document["knowledge"]) >= MAX_KNOWLEDGE:
                raise CreaturePlatformError("creature knowledge limit reached")
            item_id = _uuid(payload.get("item_id"), "item_id")
            if any(item["id"] == item_id for item in document["knowledge"]):
                raise CreaturePlatformError("knowledge item ID already exists")
            memory_id = str(uuid.uuid4())
            now = time.time()
            item = {"id": item_id, "source": source, "text": text,
                    "consent_scope": "owner_private", "memory_id": memory_id, "created_unix": now}
            document["knowledge"].append(item)
            document["memories"].append({"id": memory_id, "kind": "semantic", "text": text[:512],
                                         "provenance": source, "knowledge_id": item_id, "created_unix": now})
            self._trim(document["memories"], MAX_MEMORIES)
            return ({"knowledge": item}, profile_schema, life_revision, life_digest)
        if kind == "knowledge.forget":
            if payload.get("owner_confirmed") is not True:
                raise CreaturePlatformError("explicit owner confirmation is required to forget knowledge")
            item_id = _uuid(payload.get("item_id"), "item_id")
            item = next((entry for entry in document["knowledge"] if entry["id"] == item_id), None)
            if item is None:
                raise CreaturePlatformError("knowledge item not found")
            document["knowledge"].remove(item)
            document["memories"] = [m for m in document["memories"] if m["id"] != item["memory_id"]]
            return ({"forgotten": item_id}, profile_schema, life_revision, life_digest)
        if kind == "skill.lesson":
            name = _text(payload.get("name"), "skill name", 80)
            example_input = _text(payload.get("input"), "example input", 2000)
            expected = _text(payload.get("expected"), "expected response", 2000)
            description = _text(payload.get("description", ""), "skill description", 1000, empty=True)
            lesson_kind = payload.get("kind", "demonstration")
            if lesson_kind not in {"demonstration", "instruction", "correction"}:
                raise CreaturePlatformError("unsupported skill lesson type")
            requested_skill_id = payload.get("skill_id")
            if requested_skill_id is not None:
                requested_skill_id = _uuid(requested_skill_id, "skill_id")
            skill = next((s for s in document["skills"] if s["name"].casefold() == name.casefold()), None)
            if skill is None:
                if len(document["skills"]) >= MAX_SKILLS:
                    raise CreaturePlatformError("creature skill limit reached")
                skill = {"id": requested_skill_id or str(uuid.uuid4()), "name": name, "description": description,
                         "examples": [], "practice_history": [], "successes": 0, "errors": 0,
                         "mastery": 0.0, "confidence": 0.2, "feedback": []}
                document["skills"].append(skill)
            if len(skill["examples"]) >= 128:
                raise CreaturePlatformError("skill example limit reached")
            skill["examples"].append({"input": example_input, "expected": expected, "kind": lesson_kind})
            if lesson_kind == "demonstration":
                skill["confidence"] = min(1.0, skill["confidence"] + 0.08)
            self._remember(document, "procedural", f"Learned skill {name}: {expected}", "owner_training")
            return ({"skill_id": skill["id"], "mastery": skill["mastery"], "confidence": skill["confidence"]}, profile_schema, life_revision, life_digest)
        if kind == "skill.practice":
            skill_id = _uuid(payload.get("skill_id"), "skill_id")
            input_text = _text(payload.get("input"), "practice input", 2000)
            success = payload.get("owner_success")
            if type(success) is not bool:
                raise CreaturePlatformError("practice outcome must be explicitly owner-rated")
            feedback = _text(payload.get("feedback", ""), "owner feedback", 1000, empty=True)
            skill = next((s for s in document["skills"] if s["id"] == skill_id), None)
            if skill is None:
                raise CreaturePlatformError("skill not found")
            skill["practice_history"].append({"input": input_text, "success": success,
                "feedback": feedback, "created_unix": time.time()})
            self._trim(skill["practice_history"], 512)
            if success:
                skill["successes"] += 1
                skill["mastery"] += (1.0 - skill["mastery"]) * 0.12
                skill["confidence"] = min(1.0, skill["confidence"] + 0.08)
            else:
                skill["errors"] += 1
                skill["confidence"] = max(0.0, skill["confidence"] - 0.05)
                if feedback:
                    skill["feedback"].append({"text": feedback, "created_unix": time.time()})
                    self._trim(skill["feedback"], 128)
            self._remember(document, "procedural", f"Practice {skill['name']}: {'success' if success else 'needs correction'}; {feedback}", "owner_feedback")
            return ({"skill_id": skill_id, "mastery": skill["mastery"], "confidence": skill["confidence"]}, profile_schema, life_revision, life_digest)
        if kind == "task.propose":
            action = _text(payload.get("action"), "action", 64)
            request = _text(payload.get("request"), "request", 2000)
            objective = _text(payload.get("objective"), "objective", 1000)
            approved = payload.get("owner_approved") is True
            permission = "allowed_safe_in_app" if action in SAFE_ACTIONS else "awaiting_owner_approval"
            status = "proposed" if action in SAFE_ACTIONS else "awaiting_approval"
            task = {"id": _uuid(payload.get("task_id"), "task_id"), "request": request,
                    "objective": objective, "capability": action, "permission": permission,
                    "status": status, "result": "", "feedback": "", "created_unix": time.time()}
            if approved and action not in SAFE_ACTIONS:
                task["permission"], task["status"] = "denied", "denied"
            document["tasks"].append(task)
            self._trim(document["tasks"], MAX_TASKS)
            return ({"task": task}, profile_schema, life_revision, life_digest)
        if kind == "task.result":
            task_id = _uuid(payload.get("task_id"), "task_id")
            result = _text(payload.get("result"), "action result", 1000, empty=True)
            success = payload.get("success") is True
            task = next((t for t in document["tasks"] if t["id"] == task_id), None)
            if task is None or task["status"] != "proposed":
                raise CreaturePlatformError("task is missing, stale, or not executable")
            task["status"] = "completed" if success else "failed"
            task["result"] = result
            self._remember(document, "experience", result, "godot_action_result")
            return ({"task": task}, profile_schema, life_revision, life_digest)
        raise CreaturePlatformError("unknown creature event kind")

    @staticmethod
    def _trim(items: list[Any], maximum: int) -> None:
        if len(items) > maximum:
            del items[:-maximum]

    def _remember(self, document: dict[str, Any], kind: str, text: str, provenance: str) -> None:
        document["memories"].append({"id": str(uuid.uuid4()), "kind": kind,
            "text": text[:512], "provenance": provenance, "created_unix": time.time()})
        self._trim(document["memories"], MAX_MEMORIES)

    def search_memories(self, creature_id: str, query: str, limit: int = 10) -> dict[str, Any]:
        creature_id = _uuid(creature_id, "creature_id")
        query = _text(query, "query", 1000, empty=True)
        if type(limit) is not int or not 1 <= limit <= 50:
            raise CreaturePlatformError("memory limit must be 1-50")
        brain = self.get_brain(creature_id)["brain"]
        terms = {part.casefold() for part in query.split() if len(part) > 1}
        scored = []
        for item in brain["memories"]:
            haystack = (item["text"] + " " + item.get("provenance", "")).casefold()
            score = sum(1 for term in terms if term in haystack)
            if score:
                scored.append((score, item))
        scored.sort(key=lambda pair: (-pair[0], -pair[1]["created_unix"]))
        return {"creature_id": creature_id, "memories": [item for _, item in scored[:limit]],
                "cognitive_revision": self.get_brain(creature_id)["cognitive_revision"]}

    def list_skills(self, creature_id: str) -> dict[str, Any]:
        brain = self.get_brain(creature_id)
        return {"creature_id": brain["identity"]["creature_id"], "skills": brain["brain"]["skills"],
                "cognitive_revision": brain["cognitive_revision"]}

    def list_tasks(self, creature_id: str, limit: int = 50) -> dict[str, Any]:
        brain = self.get_brain(creature_id)
        if type(limit) is not int or not 1 <= limit <= 100:
            raise CreaturePlatformError("task audit limit must be 1-100")
        return {"creature_id": creature_id, "tasks": brain["brain"]["tasks"][-limit:],
                "cognitive_revision": brain["cognitive_revision"]}

    def decide(self, creature_id: str, identity: dict[str, Any], physical: dict[str, Any], query: str = "") -> dict[str, Any]:
        creature_id = _uuid(creature_id, "creature_id")
        brain = self.get_brain(creature_id)
        self._check_current(identity, physical, creature_id, brain["identity"]["life_revision"])
        needs = physical["needs"]
        action = ("seek_resources" if float(needs.get("hunger", 0)) > 0.68 else
                  "rest" if float(needs.get("energy", 1)) < 0.28 or float(needs.get("rest", 1)) < 0.22 else
                  "respond_environment" if float(needs.get("comfort", 1)) < 0.3 else
                  "explore" if float(needs.get("curiosity", 0)) > 0.72 else
                  "interact" if float(needs.get("social", 1)) < 0.3 else "idle")
        recalled = self.search_memories(creature_id, query, 5)["memories"] if query.strip() else []
        stages = ["PERCEIVE: current Godot Life Core snapshot validated",
                  "INTERPRET: current needs and development state inspected",
                  f"RECALL: {len(recalled)} creature-scoped cognitive record(s) matched",
                  "REASON: deterministic policy; no language-model generation was used",
                  f"PLAN: one bounded in-app action '{action}'",
                  "CHECK PERMISSIONS: action must pass Godot's local safe-action gate",
                  "ACT: awaiting explicit owner action request in Godot",
                  "OBSERVE: result will be recorded only after Godot confirms execution",
                  "LEARN: persistent memory records owner-approved outcome; no model weights changed"]
        return {"contract_version": 1, "creature_id": creature_id,
                "life_revision": identity["life_revision"], "action": action,
                "stages": stages, "recalled": recalled,
                "reasoning_mode": "deterministic_life_policy_not_language_model",
                "provider_state": "language generation not used by this cycle"}

    @staticmethod
    def _check_current(identity: Any, physical: Any, creature_id: str, stored_revision: int) -> None:
        expected = {"contract", "schema_version", "creature_id", "profile_schema", "life_revision", "name", "description"}
        if not isinstance(identity, dict) or set(identity) != expected or identity.get("contract") != IDENTITY_CONTRACT:
            raise CreaturePlatformError("shared creature identity contract is malformed")
        if (identity.get("creature_id") != creature_id
                or type(identity.get("schema_version")) is not int
                or identity["schema_version"] != IDENTITY_SCHEMA):
            raise CreaturePlatformError("shared creature identity mismatch")
        _normalize_integer_fields(identity, ("schema_version", "profile_schema", "life_revision"))
        if (type(identity.get("profile_schema")) is not int
                or identity["profile_schema"] != LIFE_PROFILE_SCHEMA
                or type(identity.get("life_revision")) is not int):
            raise CreaturePlatformError("Life Core profile version is unsupported")
        if identity["life_revision"] < stored_revision:
            raise CreaturePlatformError("decision request has stale Life Core state")
        if not isinstance(physical, dict) or not all(key in physical for key in ("needs", "development", "habitat_id")):
            raise CreaturePlatformError("physical state observation is incomplete")
        if not isinstance(physical["needs"], dict) or not isinstance(physical["development"], dict):
            raise CreaturePlatformError("physical state observation has invalid types")

    def close(self) -> None:
        with self._lock:
            if not self._closed:
                self._db.close()
                self._closed = True
