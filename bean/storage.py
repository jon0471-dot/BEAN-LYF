"""An immutable revision belongs to one identity. Only reviewed versions can be activated."""
from __future__ import annotations

from contextlib import contextmanager
import hashlib
import json
from pathlib import Path
import re
import sqlite3
import time
from uuid import uuid4

from .engines import DATA

SCHEMA = """
CREATE TABLE IF NOT EXISTS revisions (
    id TEXT PRIMARY KEY, owner TEXT NOT NULL, version INTEGER NOT NULL, parent TEXT,
    manifest TEXT NOT NULL, approved INTEGER NOT NULL DEFAULT 0,
    UNIQUE(owner, version)
);
CREATE TABLE IF NOT EXISTS active (slot INTEGER PRIMARY KEY CHECK(slot=1), id TEXT NOT NULL REFERENCES revisions);
CREATE TABLE IF NOT EXISTS history (
    seq INTEGER PRIMARY KEY, owner TEXT NOT NULL, turn TEXT NOT NULL, created INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS history_lookup ON history(owner, seq);
"""


def new_id():
    return uuid4().hex


def valid_id(token):
    if not isinstance(token, str) or not re.fullmatch("[0-9a-f]{32}", token):
        raise ValueError("Invalid lifeform or version identifier.")
    return token


def digest(path):
    with Path(path).open("rb") as handle:
        return hashlib.file_digest(handle, "sha256").hexdigest()


class Library:
    def __init__(self, root=DATA):
        self.root = Path(root).resolve()
        self.root.mkdir(parents=True, exist_ok=True)
        with self.db() as db:
            db.executescript(SCHEMA)

    @contextmanager
    def db(self):
        conn = sqlite3.connect(self.root / "library.sqlite3", timeout=8)
        try:
            with conn:
                conn.execute("PRAGMA foreign_keys=ON")
                yield conn
        finally:
            conn.close()

    def folder(self, owner, revision):
        return self.root / "identities" / valid_id(owner) / valid_id(revision)

    def save_draft(self, manifest):
        owner, key = valid_id(manifest["owner"]), valid_id(manifest["id"])
        with self.db() as db:
            db.execute("BEGIN IMMEDIATE")
            n = db.execute("SELECT coalesce(max(version),0)+1 FROM revisions WHERE owner=?", (owner,)).fetchone()[0]
            manifest.update(version=n, created=int(time.time()), schema=1)
            serialized = json.dumps(manifest, ensure_ascii=False, indent=2)
            (self.folder(owner, key) / "identity.json").write_text(serialized, encoding="utf-8")
            db.execute("INSERT INTO revisions(id,owner,version,parent,manifest) VALUES(?,?,?,?,?)",
                       (key, owner, n, manifest.get("parent"), serialized))
        return self.get(key)

    def get(self, key=None):
        with self.db() as db:
            if key is None:
                row = db.execute("SELECT manifest,approved FROM revisions JOIN active USING(id) WHERE approved=1").fetchone()
                if not row:
                    return None
            else:
                row = db.execute("SELECT manifest,approved FROM revisions WHERE id=?", (valid_id(key),)).fetchone()
                if not row:
                    raise ValueError("This version is missing.")
        m = json.loads(row[0])
        base = self.folder(m["owner"], m["id"])
        m.update(approved=bool(row[1]), folder=str(base))
        return m

    def verify(self, m):
        folder = self.folder(m["owner"], m["id"])
        for f, sha in m["hashes"].items():
            path = (folder / f).resolve()
            if not path.is_relative_to(folder) or not path.is_file() or digest(path) != sha:
                raise ValueError(f"Missing or changed asset: {Path(f).name}. Generate a new version.")
        return m

    def select(self, key, *, approve=False):
        m = self.verify(self.get(key))
        if not m["approved"] and not approve:
            raise ValueError("Review and approve the draft first.")
        with self.db() as db:
            db.execute("UPDATE revisions SET approved=1 WHERE id=?", (key,))
            db.execute("INSERT OR REPLACE INTO active(slot,id) VALUES(1,?)", (key,))
        return self.get(key)

    def catalog(self):
        with self.db() as db:
            rows = db.execute("SELECT id,owner,version,approved,json_extract(manifest,'$.name'),"
                              "json_extract(manifest,'$.spec.color') FROM revisions ORDER BY rowid DESC")
            return [dict(id=k, owner=o, version=n, approved=bool(a), name=name, color=c)
                    for k, o, n, a, name, c in rows]

    def remember(self, owner, turn):
        with self.db() as db:
            db.execute("INSERT INTO history(owner,turn,created) VALUES(?,?,?)",
                       (valid_id(owner), json.dumps(turn, ensure_ascii=False), int(time.time())))

    def recent(self, owner, limit=20):
        with self.db() as db:
            rows = db.execute("SELECT turn FROM history WHERE owner=? ORDER BY seq DESC LIMIT ?",
                              (valid_id(owner), limit)).fetchall()
        return [json.loads(row[0]) for row in reversed(rows)]

    def forget(self, owner):
        with self.db() as db:
            db.execute("DELETE FROM history WHERE owner=?", (valid_id(owner),))
