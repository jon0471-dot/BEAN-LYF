"""Local-first, provenance-aware knowledge store for the six BEAN LYF specialists.

The store deliberately separates ingestion from trust: imported records default to
'draft' and are invisible to retrieval until reviewed and explicitly verified.
"""
from __future__ import annotations

import hashlib
import json
import math
import re
import sqlite3
import threading
from dataclasses import asdict, dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Iterable
from urllib.parse import urlsplit

DOMAINS = frozenset({"shared", "riishe", "giftz", "laxii", "jazmii", "niiki", "gangzii"})
SPECIALISTS = frozenset({"RIISHE", "GIFTZ", "LAXII", "JAZMII", "NIIKI", "GANGZII"})
SOURCE_CLASSES = frozenset({"official", "research", "dataset", "community", "internal", "synthetic"})
STATUSES = frozenset({"draft", "reviewed", "verified", "disputed", "stale", "rejected"})
RELATION_TYPES = frozenset({"relates_to", "supports", "contradicts", "depends_on", "supersedes", "derived_from", "part_of", "example_of", "requires", "contains"})
SENSITIVITIES = frozenset({"public", "internal", "private"})
KINDS = frozenset({"reference", "how_to", "concept", "dataset_card", "case_study", "evaluation", "decision", "glossary"})
_ID = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$")
_TOKEN = re.compile(r"[\w.-]{2,}", re.UNICODE)
_MAX_CONTENT_BYTES = 1_048_576


class KnowledgeError(ValueError):
    """Invalid, unsafe, or untrusted knowledge operation."""


def _utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _valid_timestamp(value: str, field_name: str) -> None:
    if not value:
        return
    try:
        datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError as exc:
        raise KnowledgeError(f"{field_name} must be an ISO-8601 date/time") from exc


@dataclass(slots=True)
class KnowledgeRecord:
    record_id: str
    title: str
    domain: str
    content: str
    source_class: str
    source_title: str
    publisher: str
    license_id: str
    canonical_url: str = ""
    published_at: str = ""
    retrieved_at: str = ""
    language: str = "en"
    kind: str = "reference"
    tags: tuple[str, ...] = ()
    allowed_specialists: tuple[str, ...] = ()
    status: str = "draft"
    sensitivity: str = "public"
    license_reviewed: bool = False
    reviewed_by: str = ""
    review_note: str = ""
    content_sha256: str = ""
    schema_version: int = 1

    @classmethod
    def from_dict(cls, value: dict[str, Any]) -> "KnowledgeRecord":
        if not isinstance(value, dict):
            raise KnowledgeError("record must be a JSON object")
        allowed = set(cls.__dataclass_fields__)
        extra = set(value) - allowed
        if extra:
            raise KnowledgeError(f"unsupported record fields: {sorted(extra)}")
        data = dict(value)
        for key in ("tags", "allowed_specialists"):
            if key in data:
                if not isinstance(data[key], (list, tuple)):
                    raise KnowledgeError(f"{key} must be an array")
                data[key] = tuple(data[key])
        record = cls(**data)
        record.validate()
        return record

    def validate(self) -> None:
        if self.schema_version != 1:
            raise KnowledgeError("unsupported knowledge schema_version")
        if not isinstance(self.record_id, str) or not _ID.fullmatch(self.record_id):
            raise KnowledgeError("record_id must be a stable 1-128 character identifier")
        if not isinstance(self.title, str) or not self.title.strip() or len(self.title) > 300:
            raise KnowledgeError("title must contain 1-300 characters")
        if self.domain not in DOMAINS:
            raise KnowledgeError(f"domain must be one of {sorted(DOMAINS)}")
        if not isinstance(self.content, str) or not self.content.strip():
            raise KnowledgeError("content must be non-empty text")
        if len(self.content.encode("utf-8")) > _MAX_CONTENT_BYTES:
            raise KnowledgeError("content exceeds the 1 MiB per-record limit")
        if self.source_class not in SOURCE_CLASSES:
            raise KnowledgeError("unsupported source_class")
        if self.kind not in KINDS:
            raise KnowledgeError("unsupported knowledge kind")
        if self.status not in STATUSES:
            raise KnowledgeError("unsupported knowledge status")
        if self.sensitivity not in SENSITIVITIES:
            raise KnowledgeError("unsupported sensitivity")
        if type(self.license_reviewed) is not bool:
            raise KnowledgeError("license_reviewed must be boolean")
        for name, value, maximum in (
            ("source_title", self.source_title, 300),
            ("publisher", self.publisher, 200),
            ("license_id", self.license_id, 120),
            ("language", self.language, 24),
            ("reviewed_by", self.reviewed_by, 120),
            ("review_note", self.review_note, 2000),
        ):
            if not isinstance(value, str) or len(value) > maximum:
                raise KnowledgeError(f"{name} is invalid or too long")
        if not isinstance(self.tags, tuple) or len(self.tags) > 64 or any(
            not isinstance(item, str) or not item.strip() or len(item) > 80 for item in self.tags
        ):
            raise KnowledgeError("tags must be at most 64 non-empty strings of at most 80 characters")
        if len(set(self.tags)) != len(self.tags):
            raise KnowledgeError("tags must be unique")
        if not isinstance(self.allowed_specialists, tuple) or len(self.allowed_specialists) > 6:
            raise KnowledgeError("allowed_specialists must be an array of at most six specialist IDs")
        if any(item not in SPECIALISTS for item in self.allowed_specialists):
            raise KnowledgeError("allowed_specialists contains an unknown specialist")
        if len(set(self.allowed_specialists)) != len(self.allowed_specialists):
            raise KnowledgeError("allowed_specialists must be unique")
        if self.canonical_url:
            parsed = urlsplit(self.canonical_url)
            if parsed.scheme != "https" or not parsed.hostname or parsed.username or parsed.password:
                raise KnowledgeError("canonical_url must be an absolute HTTPS URL without credentials")
            if len(self.canonical_url) > 2048:
                raise KnowledgeError("canonical_url is too long")
        _valid_timestamp(self.published_at, "published_at")
        _valid_timestamp(self.retrieved_at, "retrieved_at")
        digest = hashlib.sha256(self.content.encode("utf-8")).hexdigest()
        if self.content_sha256 and self.content_sha256 != digest:
            raise KnowledgeError("content_sha256 does not match the supplied content")
        self.content_sha256 = digest
        if self.status in {"reviewed", "verified"}:
            if not self.license_reviewed or not self.license_id.strip():
                raise KnowledgeError("reviewed records require an explicit license review and license_id")
            if not self.source_title.strip() or not self.publisher.strip():
                raise KnowledgeError("reviewed records require source_title and publisher")
            if self.source_class != "internal" and (not self.canonical_url or not self.retrieved_at):
                raise KnowledgeError("external reviewed records require HTTPS canonical_url and retrieved_at")
            if not self.reviewed_by.strip():
                raise KnowledgeError("reviewed records require reviewed_by")

    def to_dict(self) -> dict[str, Any]:
        self.validate()
        return asdict(self)


class KnowledgeStore:
    """SQLite + FTS5 index; local-only and suitable for large batched imports.

    Search returns public, verified records only. No retrieved text is executable
    or allowed to alter system instructions. Use separate stores per profile where
    private project knowledge is required.
    """

    def __init__(self, database_path: str | Path):
        self.database_path = Path(database_path)
        self.database_path.parent.mkdir(parents=True, exist_ok=True)
        self._lock = threading.RLock()
        self._db = sqlite3.connect(str(self.database_path), timeout=30, isolation_level=None, check_same_thread=False)
        self._db.row_factory = sqlite3.Row
        self._db.execute("PRAGMA journal_mode=WAL")
        self._db.execute("PRAGMA foreign_keys=ON")
        self._db.execute("PRAGMA synchronous=NORMAL")
        self._db.executescript("""
            CREATE TABLE IF NOT EXISTS knowledge_records (
                record_id TEXT PRIMARY KEY,
                domain TEXT NOT NULL,
                status TEXT NOT NULL,
                sensitivity TEXT NOT NULL,
                title TEXT NOT NULL,
                content TEXT NOT NULL,
                content_sha256 TEXT NOT NULL,
                payload_json TEXT NOT NULL,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_knowledge_domain_status
                ON knowledge_records(domain, status, sensitivity);
            CREATE INDEX IF NOT EXISTS idx_knowledge_content_hash
                ON knowledge_records(content_sha256);
            CREATE TABLE IF NOT EXISTS knowledge_revisions (
                revision_id INTEGER PRIMARY KEY AUTOINCREMENT,
                record_id TEXT NOT NULL,
                stored_at TEXT NOT NULL,
                payload_json TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS knowledge_links (
                source_record_id TEXT NOT NULL REFERENCES knowledge_records(record_id) ON DELETE CASCADE,
                target_record_id TEXT NOT NULL REFERENCES knowledge_records(record_id) ON DELETE CASCADE,
                relation_type TEXT NOT NULL,
                confidence REAL NOT NULL CHECK(confidence >= 0.0 AND confidence <= 1.0),
                evidence TEXT NOT NULL,
                created_at TEXT NOT NULL,
                PRIMARY KEY(source_record_id, target_record_id, relation_type),
                CHECK(source_record_id <> target_record_id)
            );
            CREATE INDEX IF NOT EXISTS idx_knowledge_links_target
                ON knowledge_links(target_record_id, relation_type, confidence);
            CREATE TABLE IF NOT EXISTS knowledge_source_sync_state (
                source_id TEXT PRIMARY KEY,
                etag TEXT NOT NULL,
                last_modified TEXT NOT NULL,
                last_fetched_at TEXT NOT NULL,
                response_sha256 TEXT NOT NULL,
                record_count INTEGER NOT NULL,
                status TEXT NOT NULL
            );
        """)
        self.fts_available = True
        try:
            self._db.execute("""
                CREATE VIRTUAL TABLE IF NOT EXISTS knowledge_fts
                USING fts5(record_id UNINDEXED, title, content, tags, tokenize='unicode61 remove_diacritics 2')
            """)
        except sqlite3.OperationalError:
            self.fts_available = False

    def close(self) -> None:
        with self._lock:
            self._db.close()

    def add_records(self, records: Iterable[KnowledgeRecord], *, batch_limit: int = 1000) -> int:
        batch = list(records)
        if not batch:
            return 0
        if len(batch) > min(batch_limit, 1000):
            raise KnowledgeError("a single database transaction is limited to 1000 records")
        for record in batch:
            record.validate()
        now = _utc_now()
        accepted = 0
        with self._lock:
            self._db.execute("BEGIN IMMEDIATE")
            try:
                for record in batch:
                    previous = self._db.execute(
                        "SELECT payload_json, created_at FROM knowledge_records WHERE record_id=?",
                        (record.record_id,),
                    ).fetchone()
                    if previous:
                        old_payload = previous["payload_json"]
                        old_document = json.loads(old_payload)
                        old_document.pop("created_at", None)
                        old_document.pop("updated_at", None)
                        document = record.to_dict()
                        comparable_document = json.loads(
                            json.dumps(document, ensure_ascii=False, sort_keys=True)
                        )
                        if old_document != comparable_document:
                            self._db.execute(
                                "INSERT INTO knowledge_revisions(record_id, stored_at, payload_json) VALUES(?,?,?)",
                                (record.record_id, now, old_payload),
                            )
                        created_at = previous["created_at"]
                    else:
                        created_at = now
                    document = record.to_dict()
                    document["created_at"] = created_at
                    document["updated_at"] = now
                    payload = json.dumps(document, ensure_ascii=False, sort_keys=True, allow_nan=False)
                    self._db.execute("""
                        INSERT INTO knowledge_records
                            (record_id, domain, status, sensitivity, title, content,
                             content_sha256, payload_json, created_at, updated_at)
                        VALUES(?,?,?,?,?,?,?,?,?,?)
                        ON CONFLICT(record_id) DO UPDATE SET
                            domain=excluded.domain, status=excluded.status,
                            sensitivity=excluded.sensitivity, title=excluded.title,
                            content=excluded.content, content_sha256=excluded.content_sha256,
                            payload_json=excluded.payload_json, updated_at=excluded.updated_at
                    """, (record.record_id, record.domain, record.status, record.sensitivity,
                          record.title, record.content, record.content_sha256, payload, created_at, now))
                    if self.fts_available:
                        self._db.execute("DELETE FROM knowledge_fts WHERE record_id=?", (record.record_id,))
                        self._db.execute(
                            "INSERT INTO knowledge_fts(record_id,title,content,tags) VALUES(?,?,?,?)",
                            (record.record_id, record.title, record.content, " ".join(record.tags)),
                        )
                    accepted += 1
                self._db.execute("COMMIT")
            except Exception:
                self._db.execute("ROLLBACK")
                raise
        return accepted

    def add_record(self, record: KnowledgeRecord) -> str:
        self.add_records([record])
        return record.record_id

    def get_record(self, record_id: str) -> dict[str, Any] | None:
        with self._lock:
            row = self._db.execute(
                "SELECT payload_json FROM knowledge_records WHERE record_id=?", (record_id,)
            ).fetchone()
        if not row:
            return None
        document = json.loads(row["payload_json"])
        document.pop("created_at", None)
        document.pop("updated_at", None)
        return document

    def set_status(self, record_id: str, status: str, *, reviewer: str = "", note: str = "") -> None:
        if status not in STATUSES:
            raise KnowledgeError("unsupported knowledge status")
        document = self.get_record(record_id)
        if document is None:
            raise KnowledgeError(f"unknown record_id: {record_id}")
        document["status"] = status
        document["reviewed_by"] = reviewer
        document["review_note"] = note
        self.add_record(KnowledgeRecord.from_dict(document))

    def search(self, query: str, *, specialist_id: str | None = None,
               limit: int = 5, include_internal: bool = False) -> list[dict[str, Any]]:
        if not isinstance(query, str) or not query.strip():
            return []
        if type(limit) is not int or not 1 <= limit <= 50:
            raise KnowledgeError("search limit must be an integer from 1 to 50")
        domain = None
        if specialist_id is not None:
            if specialist_id not in SPECIALISTS:
                raise KnowledgeError("unknown specialist_id")
            domain = specialist_id.lower()
        tokens = _TOKEN.findall(query)[:12]
        if not tokens:
            return []
        parameters: list[Any] = ["verified"]
        sensitivity_clause = "sensitivity='public'"
        if include_internal:
            sensitivity_clause = "sensitivity IN ('public','internal')"
        domain_clause = ""
        if domain:
            domain_clause = " AND domain IN ('shared', ?)"
            parameters.append(domain)
        sql_base = (
            "SELECT payload_json, content_sha256 FROM knowledge_records "
            "WHERE status=? AND " + sensitivity_clause + domain_clause
        )
        with self._lock:
            if self.fts_available:
                match = " OR ".join('"' + token.replace('"', '""') + '"' for token in tokens)
                rows = self._db.execute(
                    "SELECT r.payload_json, bm25(knowledge_fts) AS score FROM knowledge_fts "
                    "JOIN knowledge_records r ON r.record_id=knowledge_fts.record_id "
                    "WHERE knowledge_fts MATCH ? AND r.status=? AND " +
                    ("r.sensitivity IN ('public','internal')" if include_internal else "r.sensitivity='public'") +
                    (" AND r.domain IN ('shared', ?)" if domain else "") +
                    " ORDER BY score LIMIT ?",
                    [match, "verified"] + ([domain] if domain else []) + [min(limit * 8, 400)],
                ).fetchall()
            else:
                likes = " OR ".join("(title LIKE ? OR content LIKE ?)" for _ in tokens)
                like_values = [f"%{token}%" for token in tokens for _ in range(2)]
                rows = self._db.execute(
                    sql_base + " AND (" + likes + ") LIMIT ?",
                    parameters + like_values + [min(limit * 8, 400)],
                ).fetchall()
        results: list[dict[str, Any]] = []
        for row in rows:
            item = json.loads(row["payload_json"])
            allowed = item.get("allowed_specialists", [])
            if domain and allowed and "*" not in allowed and specialist_id not in allowed:
                continue
            item["retrieval_score"] = float(row["score"]) if "score" in row.keys() else 0.0
            results.append(item)
            if len(results) >= limit:
                break
        return results

    def add_link(self, source_record_id: str, target_record_id: str, relation_type: str,
                 *, confidence: float = 1.0, evidence: str) -> None:
        """Add a typed, evidence-bearing edge between two existing knowledge records."""
        if (not isinstance(source_record_id, str) or not _ID.fullmatch(source_record_id)
                or not isinstance(target_record_id, str) or not _ID.fullmatch(target_record_id)):
            raise KnowledgeError("link endpoints must be valid record IDs")
        if source_record_id == target_record_id:
            raise KnowledgeError("a knowledge record cannot link to itself")
        if not isinstance(relation_type, str) or relation_type not in RELATION_TYPES:
            raise KnowledgeError("unsupported knowledge relation type")
        if type(confidence) not in {int, float} or not math.isfinite(confidence) or not 0.0 <= confidence <= 1.0:
            raise KnowledgeError("link confidence must be a finite number from 0 to 1")
        if not isinstance(evidence, str) or not evidence.strip() or len(evidence) > 1000:
            raise KnowledgeError("link evidence must contain 1-1000 characters")
        with self._lock:
            self._db.execute("BEGIN IMMEDIATE")
            try:
                for record_id in (source_record_id, target_record_id):
                    exists = self._db.execute(
                        "SELECT 1 FROM knowledge_records WHERE record_id=?", (record_id,)
                    ).fetchone()
                    if not exists:
                        raise KnowledgeError(f"unknown link endpoint: {record_id}")
                self._db.execute(
                    "INSERT INTO knowledge_links(source_record_id,target_record_id,relation_type,confidence,evidence,created_at) "
                    "VALUES(?,?,?,?,?,?) ON CONFLICT(source_record_id,target_record_id,relation_type) "
                    "DO UPDATE SET confidence=excluded.confidence,evidence=excluded.evidence,created_at=excluded.created_at",
                    (source_record_id, target_record_id, relation_type, float(confidence), evidence, _utc_now()),
                )
                self._db.execute("COMMIT")
            except Exception:
                self._db.execute("ROLLBACK")
                raise

    def related_records(self, record_id: str, *, specialist_id: str | None = None,
                        limit: int = 5) -> list[dict[str, Any]]:
        """Return public verified neighbours without leaking restricted records or edges."""
        if not isinstance(record_id, str) or not _ID.fullmatch(record_id):
            raise KnowledgeError("record_id must be a valid knowledge identifier")
        if type(limit) is not int or not 1 <= limit <= 20:
            raise KnowledgeError("related-record limit must be an integer from 1 to 20")
        domain = None
        if specialist_id is not None:
            if specialist_id not in SPECIALISTS:
                raise KnowledgeError("unknown specialist_id")
            domain = specialist_id.lower()
        with self._lock:
            source_row = self._db.execute(
                "SELECT payload_json FROM knowledge_records WHERE record_id=?", (record_id,)
            ).fetchone()
            if source_row is None:
                return []
            source = json.loads(source_row["payload_json"])
            if source["status"] != "verified" or source["sensitivity"] != "public":
                return []
            if domain and source["domain"] not in {"shared", domain}:
                return []
            source_allowed = source.get("allowed_specialists", [])
            if domain and source_allowed and specialist_id not in source_allowed:
                return []
            rows = self._db.execute(
                "SELECT l.source_record_id,l.target_record_id,l.relation_type,l.confidence,l.evidence,r.payload_json "
                "FROM knowledge_links l JOIN knowledge_records r "
                "ON r.record_id=CASE WHEN l.source_record_id=? THEN l.target_record_id ELSE l.source_record_id END "
                "WHERE (l.source_record_id=? OR l.target_record_id=?) "
                "AND r.status='verified' AND r.sensitivity='public' "
                "ORDER BY l.confidence DESC LIMIT ?",
                (record_id, record_id, record_id, min(limit * 8, 160)),
            ).fetchall()
        results: list[dict[str, Any]] = []
        seen: set[str] = set()
        for row in rows:
            related = json.loads(row["payload_json"])
            if related["record_id"] == record_id or related["record_id"] in seen:
                continue
            if domain and related["domain"] not in {"shared", domain}:
                continue
            allowed = related.get("allowed_specialists", [])
            if domain and allowed and specialist_id not in allowed:
                continue
            seen.add(related["record_id"])
            results.append({
                "direction": "outgoing" if row["source_record_id"] == record_id else "incoming",
                "relation_type": row["relation_type"],
                "confidence": float(row["confidence"]),
                "evidence": row["evidence"],
                "record": related,
            })
            if len(results) >= limit:
                break
        return results

    def stats(self) -> dict[str, Any]:
        with self._lock:
            rows = self._db.execute(
                "SELECT domain, status, sensitivity, COUNT(*) AS total "
                "FROM knowledge_records GROUP BY domain, status, sensitivity"
            ).fetchall()
            total = self._db.execute("SELECT COUNT(*) FROM knowledge_records").fetchone()[0]
            total_links = self._db.execute("SELECT COUNT(*) FROM knowledge_links").fetchone()[0]
        return {
            "total_records": total,
            "total_links": total_links,
            "fts5_enabled": self.fts_available,
            "groups": [dict(row) for row in rows],
        }

    def get_source_sync_state(self, source_id: str) -> dict[str, Any] | None:
        if not isinstance(source_id, str) or not _ID.fullmatch(source_id):
            raise KnowledgeError("source_id must be a valid identifier")
        with self._lock:
            row = self._db.execute(
                "SELECT source_id,etag,last_modified,last_fetched_at,response_sha256,record_count,status "
                "FROM knowledge_source_sync_state WHERE source_id=?",
                (source_id,),
            ).fetchone()
        return dict(row) if row else None

    def set_source_sync_state(self, source_id: str, *, etag: str = "",
                              last_modified: str = "", last_fetched_at: str,
                              response_sha256: str, record_count: int, status: str) -> None:
        if not isinstance(source_id, str) or not _ID.fullmatch(source_id):
            raise KnowledgeError("source_id must be a valid identifier")
        for field_name, value, maximum in (
            ("etag", etag, 500), ("last_modified", last_modified, 200),
            ("response_sha256", response_sha256, 64), ("status", status, 40),
        ):
            if not isinstance(value, str) or len(value) > maximum:
                raise KnowledgeError(f"{field_name} is invalid or too long")
        _valid_timestamp(last_fetched_at, "last_fetched_at")
        if not isinstance(record_count, int) or isinstance(record_count, bool) or record_count < 0:
            raise KnowledgeError("record_count must be a non-negative integer")
        with self._lock:
            self._db.execute(
                "INSERT INTO knowledge_source_sync_state "
                "(source_id,etag,last_modified,last_fetched_at,response_sha256,record_count,status) "
                "VALUES(?,?,?,?,?,?,?) ON CONFLICT(source_id) DO UPDATE SET "
                "etag=excluded.etag,last_modified=excluded.last_modified,"
                "last_fetched_at=excluded.last_fetched_at,response_sha256=excluded.response_sha256,"
                "record_count=excluded.record_count,status=excluded.status",
                (source_id, etag, last_modified, last_fetched_at,
                 response_sha256, record_count, status),
            )

    def revision_count(self, record_id: str | None = None) -> int:
        with self._lock:
            if record_id:
                row = self._db.execute(
                    "SELECT COUNT(*) FROM knowledge_revisions WHERE record_id=?", (record_id,)
                ).fetchone()
            else:
                row = self._db.execute("SELECT COUNT(*) FROM knowledge_revisions").fetchone()
        return int(row[0])
