"""Consent-gated local conversation and agent memory backed by SQLite."""
from __future__ import annotations

import json
import re
import sqlite3
import threading
import time
import uuid
from dataclasses import dataclass
from pathlib import Path
from typing import Any


class MemoryError(RuntimeError):
    pass


@dataclass(frozen=True, slots=True)
class MemoryRecord:
    record_id: str
    owner_id: str
    text: str
    tags: tuple[str, ...]
    created_unix: float
    kind: str


class MemoryStore:
    """No content is persisted unless the caller passes explicit approval."""

    def __init__(self, database_path: Path):
        self.path = Path(database_path)
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self._lock = threading.RLock()
        self._connection = sqlite3.connect(self.path, check_same_thread=False)
        self._connection.row_factory = sqlite3.Row
        self._connection.execute("PRAGMA foreign_keys=ON")
        self._connection.execute("PRAGMA journal_mode=WAL")
        self._connection.executescript("""
            CREATE TABLE IF NOT EXISTS memories (
                record_id TEXT PRIMARY KEY,
                owner_id TEXT NOT NULL,
                text TEXT NOT NULL,
                tags_json TEXT NOT NULL,
                kind TEXT NOT NULL,
                created_unix REAL NOT NULL
            );
            CREATE INDEX IF NOT EXISTS memories_owner_created ON memories(owner_id, created_unix DESC);
            CREATE TABLE IF NOT EXISTS conversation_messages (
                message_id TEXT PRIMARY KEY,
                conversation_id TEXT NOT NULL,
                role TEXT NOT NULL,
                content TEXT NOT NULL,
                created_unix REAL NOT NULL
            );
            CREATE INDEX IF NOT EXISTS conversations_lookup ON conversation_messages(conversation_id, created_unix);
            CREATE TABLE IF NOT EXISTS agents (
                agent_id TEXT PRIMARY KEY,
                document_json TEXT NOT NULL,
                updated_unix REAL NOT NULL
            );
            CREATE TABLE IF NOT EXISTS tool_audit (
                audit_id TEXT PRIMARY KEY,
                agent_id TEXT NOT NULL,
                tool_id TEXT NOT NULL,
                status TEXT NOT NULL,
                input_digest TEXT NOT NULL,
                output_digest TEXT NOT NULL,
                created_unix REAL NOT NULL,
                error_text TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS training_runs (
                run_id TEXT PRIMARY KEY,
                document_json TEXT NOT NULL,
                created_unix REAL NOT NULL
            );
            CREATE TABLE IF NOT EXISTS inference_proofs (
                specialist_id TEXT NOT NULL,
                model_id TEXT NOT NULL,
                model_version TEXT NOT NULL,
                document_json TEXT NOT NULL,
                created_unix REAL NOT NULL,
                PRIMARY KEY(specialist_id, model_id, model_version)
            );
        """)
        self._connection.commit()
        self._closed = False

    def _ensure_open(self) -> None:
        if self._closed:
            raise MemoryError("Memory store is closed.")

    def save_memory(self, owner_id: str, text: str, *, approved: bool = False,
                    tags: tuple[str, ...] = (), kind: str = "user") -> MemoryRecord:
        if approved is not True:
            raise MemoryError("Memory persistence requires explicit user approval.")
        if not owner_id or not isinstance(text, str) or not text.strip() or len(text) > 16_384:
            raise ValueError("owner_id and non-empty text of at most 16 KiB are required")
        if len(tags) > 32 or any(not isinstance(tag, str) or not tag or len(tag) > 64 for tag in tags):
            raise ValueError("tags must contain at most 32 non-empty strings of at most 64 characters")
        if kind not in {"user", "conversation", "agent", "skill", "preference"}:
            raise ValueError("unsupported memory kind")
        record = MemoryRecord(uuid.uuid4().hex, owner_id, text, tuple(tags), time.time(), kind)
        with self._lock:
            self._ensure_open()
            self._connection.execute(
                "INSERT INTO memories VALUES (?, ?, ?, ?, ?, ?)",
                (record.record_id, record.owner_id, record.text, json.dumps(record.tags), record.kind, record.created_unix),
            )
            self._connection.commit()
        return record

    def save_conversation_message(self, conversation_id: str, role: str, content: str,
                                  *, approved: bool = False) -> str:
        if approved is not True:
            raise MemoryError("Conversation history persistence requires explicit user approval.")
        if not conversation_id or role not in {"system", "user", "assistant", "tool"}:
            raise ValueError("conversation_id and a supported role are required")
        if not isinstance(content, str) or len(content) > 65_536:
            raise ValueError("content must be a string of at most 64 KiB")
        message_id = uuid.uuid4().hex
        with self._lock:
            self._ensure_open()
            self._connection.execute(
                "INSERT INTO conversation_messages VALUES (?, ?, ?, ?, ?)",
                (message_id, conversation_id, role, content, time.time()),
            )
            self._connection.commit()
        return message_id

    def conversation(self, conversation_id: str, limit: int = 200, *, latest: bool = False) -> tuple[dict[str, Any], ...]:
        if not isinstance(conversation_id, str) or not conversation_id:
            raise ValueError("conversation_id must be non-empty text")
        if not 1 <= limit <= 1000 or type(latest) is not bool:
            raise ValueError("limit must be from 1 to 1000 and latest must be boolean")
        ordering = "DESC" if latest else "ASC"
        with self._lock:
            self._ensure_open()
            rows = self._connection.execute(
                "SELECT message_id, role, content, created_unix FROM conversation_messages "
                f"WHERE conversation_id=? ORDER BY created_unix {ordering}, rowid {ordering} LIMIT ?",
                (conversation_id, limit),
            ).fetchall()
        result = tuple(dict(row) for row in rows)
        return tuple(reversed(result)) if latest else result

    def list_conversations(self, limit: int = 100) -> tuple[dict[str, Any], ...]:
        """Return bounded local conversation summaries, newest activity first."""
        if type(limit) is not int or not 1 <= limit <= 500:
            raise ValueError("limit must be from 1 to 500")
        with self._lock:
            self._ensure_open()
            rows = self._connection.execute(
                "SELECT conversation_id, COUNT(*) AS message_count, MAX(created_unix) AS updated_unix, "
                "(SELECT content FROM conversation_messages AS latest "
                " WHERE latest.conversation_id=conversation_messages.conversation_id "
                " ORDER BY created_unix DESC, rowid DESC LIMIT 1) AS latest_content "
                "FROM conversation_messages GROUP BY conversation_id "
                "ORDER BY updated_unix DESC, conversation_id LIMIT ?",
                (limit,),
            ).fetchall()
        summaries: list[dict[str, Any]] = []
        for row in rows:
            item = dict(row)
            item["latest_content"] = str(item.get("latest_content", ""))[:256]
            summaries.append(item)
        return tuple(summaries)

    def search(self, owner_id: str, query: str, limit: int = 10) -> tuple[MemoryRecord, ...]:
        if not 1 <= limit <= 100:
            raise ValueError("limit must be from 1 to 100")
        terms = tuple(dict.fromkeys(term.lower() for term in re.findall(r"[\w-]{2,}", query)))
        if not terms:
            return ()
        with self._lock:
            self._ensure_open()
            rows = self._connection.execute(
                "SELECT * FROM memories WHERE owner_id=? ORDER BY created_unix DESC LIMIT 2000", (owner_id,)
            ).fetchall()
        scored: list[tuple[int, float, MemoryRecord]] = []
        for row in rows:
            text = row["text"].lower()
            tags = tuple(json.loads(row["tags_json"]))
            haystack = text + " " + " ".join(tags).lower()
            score = sum(haystack.count(term) for term in terms)
            if score:
                record = MemoryRecord(row["record_id"], row["owner_id"], row["text"], tags,
                                      row["created_unix"], row["kind"])
                scored.append((score, row["created_unix"], record))
        scored.sort(key=lambda item: (-item[0], -item[1]))
        return tuple(item[2] for item in scored[:limit])

    def delete_conversation(self, conversation_id: str) -> int:
        with self._lock:
            self._ensure_open()
            cursor = self._connection.execute(
                "DELETE FROM conversation_messages WHERE conversation_id=?", (conversation_id,)
            )
            self._connection.commit()
            return cursor.rowcount

    def delete_owner(self, owner_id: str) -> int:
        with self._lock:
            self._ensure_open()
            cursor = self._connection.execute("DELETE FROM memories WHERE owner_id=?", (owner_id,))
            self._connection.commit()
            return cursor.rowcount

    def save_agent(self, agent_id: str, document: dict[str, Any]) -> None:
        payload = json.dumps(document, ensure_ascii=False, sort_keys=True)
        if len(payload.encode("utf-8")) > 256 * 1024:
            raise ValueError("agent document exceeds 256 KiB")
        with self._lock:
            self._ensure_open()
            self._connection.execute(
                "INSERT INTO agents VALUES (?, ?, ?) ON CONFLICT(agent_id) DO UPDATE SET "
                "document_json=excluded.document_json, updated_unix=excluded.updated_unix",
                (agent_id, payload, time.time()),
            )
            self._connection.commit()

    def load_agent(self, agent_id: str) -> dict[str, Any] | None:
        with self._lock:
            self._ensure_open()
            row = self._connection.execute("SELECT document_json FROM agents WHERE agent_id=?", (agent_id,)).fetchone()
        return json.loads(row[0]) if row else None

    def delete_agent(self, agent_id: str) -> bool:
        with self._lock:
            self._ensure_open()
            cursor = self._connection.execute("DELETE FROM agents WHERE agent_id=?", (agent_id,))
            self._connection.execute("DELETE FROM memories WHERE owner_id=?", (agent_id,))
            self._connection.commit()
            return cursor.rowcount > 0

    def audit_tool(self, audit_id: str, agent_id: str, tool_id: str, status: str,
                   input_digest: str, output_digest: str, error_text: str = "") -> None:
        with self._lock:
            self._ensure_open()
            self._connection.execute(
                "INSERT INTO tool_audit VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                (audit_id, agent_id, tool_id, status, input_digest, output_digest, time.time(), error_text[:2048]),
            )
            self._connection.commit()

    def tool_audit_count(self) -> int:
        with self._lock:
            self._ensure_open()
            return int(self._connection.execute("SELECT COUNT(*) FROM tool_audit").fetchone()[0])

    def save_inference_proof(self, specialist_id: str, model_id: str, model_version: str,
                             document: dict[str, Any]) -> None:
        payload = json.dumps(document, sort_keys=True)
        with self._lock:
            self._ensure_open()
            self._connection.execute(
                "INSERT INTO inference_proofs VALUES (?, ?, ?, ?, ?) "
                "ON CONFLICT(specialist_id, model_id, model_version) DO UPDATE SET "
                "document_json=excluded.document_json, created_unix=excluded.created_unix",
                (specialist_id, model_id, model_version, payload, time.time()),
            )
            self._connection.commit()

    def load_inference_proof(self, specialist_id: str, model_id: str,
                             model_version: str) -> dict[str, Any] | None:
        with self._lock:
            self._ensure_open()
            row = self._connection.execute(
                "SELECT document_json FROM inference_proofs WHERE specialist_id=? AND model_id=? AND model_version=?",
                (specialist_id, model_id, model_version),
            ).fetchone()
        return json.loads(row[0]) if row else None

    def save_training_run(self, run_id: str, document: dict[str, Any]) -> None:
        with self._lock:
            self._ensure_open()
            self._connection.execute(
                "INSERT INTO training_runs VALUES (?, ?, ?)",
                (run_id, json.dumps(document, sort_keys=True), time.time()),
            )
            self._connection.commit()

    def training_runs(self) -> tuple[dict[str, Any], ...]:
        with self._lock:
            self._ensure_open()
            rows = self._connection.execute("SELECT document_json FROM training_runs ORDER BY created_unix").fetchall()
        return tuple(json.loads(row[0]) for row in rows)

    def close(self) -> None:
        with self._lock:
            if not self._closed:
                self._connection.close()
                self._closed = True
