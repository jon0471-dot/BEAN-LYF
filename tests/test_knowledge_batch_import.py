from __future__ import annotations

import json
import tempfile
import unittest
from pathlib import Path

from bean_ai.knowledge_batch_import import discover_batches, import_batch_directory
from bean_ai.knowledge_store import KnowledgeError, KnowledgeStore


def make_record(record_id: str) -> dict:
    return {
        "record_id": record_id,
        "title": f"Curated test record {record_id}",
        "domain": "shared",
        "content": f"Original source-linked content for {record_id}.",
        "source_class": "internal",
        "source_title": "BEAN LYF batch-import test fixture",
        "publisher": "BEAN LYF tests",
        "license_id": "internal-test-content",
        "retrieved_at": "2026-12-13T00:00:00+00:00",
        "language": "en",
        "kind": "reference",
        "tags": ["test"],
        "status": "draft",
        "sensitivity": "public",
        "license_reviewed": False,
    }


class KnowledgeBatchImportTests(unittest.TestCase):
    def test_discovers_jsonl_files_in_deterministic_order(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "02.jsonl").write_text("", encoding="utf-8")
            (root / "01.jsonl").write_text("", encoding="utf-8")
            self.assertEqual(
                [p.name for p in discover_batches(root)],
                ["01.jsonl", "02.jsonl"],
            )

    def test_empty_or_missing_directory_fails_closed(self):
        with tempfile.TemporaryDirectory() as tmp:
            with self.assertRaises(KnowledgeError):
                discover_batches(Path(tmp) / "missing")
            with self.assertRaises(KnowledgeError):
                discover_batches(tmp)

    def test_dry_run_validates_every_batch_without_database_writes(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / "batches"
            root.mkdir()
            (root / "01.jsonl").write_text(
                json.dumps(make_record("batch-one")) + "\n",
                encoding="utf-8",
            )
            (root / "02.jsonl").write_text(
                json.dumps(make_record("batch-two")) + "\n",
                encoding="utf-8",
            )
            result = import_batch_directory(
                root, Path(tmp) / "knowledge.sqlite3", dry_run=True
            )
            self.assertEqual(result["batch_files"], 2)
            self.assertEqual(result["records_seen"], 2)
            self.assertEqual(result["records_accepted"], 2)
            self.assertEqual(result["invalid_records"], 0)
            self.assertTrue(result["dry_run"])

    def test_real_import_writes_all_records_and_preserves_draft_state(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / "batches"
            root.mkdir()
            (root / "01.jsonl").write_text(
                json.dumps(make_record("batch-one")) + "\n",
                encoding="utf-8",
            )
            (root / "02.jsonl").write_text(
                json.dumps(make_record("batch-two")) + "\n",
                encoding="utf-8",
            )
            db_path = Path(tmp) / "knowledge.sqlite3"
            result = import_batch_directory(root, db_path)
            self.assertEqual(result["records_accepted"], 2)
            self.assertEqual(result["database"]["total_records"], 2)
            store = KnowledgeStore(db_path)
            try:
                self.assertEqual(store.get_record("batch-one")["status"], "draft")
                self.assertEqual(store.search("Curated test record"), [])
            finally:
                store.close()


if __name__ == "__main__":
    unittest.main()
