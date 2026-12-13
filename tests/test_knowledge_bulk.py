from __future__ import annotations

import bz2
import io
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from bean_ai.knowledge_bulk import (
    BulkHarvestError,
    download_wikidata_dump,
    harvest_wikidata_dump,
    iter_json_array,
    wikidata_entity_to_record,
)
from bean_ai.knowledge_store import KnowledgeStore


def sample_entity(entity_id: str = "Q42") -> dict:
    return {
        "id": entity_id,
        "labels": {
            "en": {"language": "en", "value": "Example entity"},
            "ta": {"language": "ta", "value": "எடுத்துக்காட்டு"},
        },
        "descriptions": {
            "en": {"language": "en", "value": "An example entity used in tests."}
        },
        "aliases": {
            "en": [{"language": "en", "value": "Example alias"}]
        },
        "claims": {
            "P31": [{
                "mainsnak": {
                    "snaktype": "value",
                    "datavalue": {
                        "type": "wikibase-entityid",
                        "value": {"entity-type": "item", "id": "Q5"},
                    },
                }
            }]
        },
    }


class FakeDownloadResponse(io.BytesIO):
    def __init__(self, data: bytes, final_url: str, status: int = 200):
        super().__init__(data)
        self.headers = {}
        self._final_url = final_url
        self._status = status

    def geturl(self):
        return self._final_url

    def getcode(self):
        return self._status


class KnowledgeBulkTests(unittest.TestCase):
    def test_json_array_parser_handles_small_chunks(self):
        source = json.dumps([{"id": "Q1"}, {"id": "Q2"}])
        values = list(iter_json_array(io.StringIO(source), chunk_chars=3))
        self.assertEqual([item["id"] for item in values], ["Q1", "Q2"])

    def test_json_array_parser_rejects_missing_comma_and_trailing_comma(self):
        for source in ('[{"id":"Q1"}{"id":"Q2"}]', '[{"id":"Q1"},]'):
            with self.subTest(source=source):
                with self.assertRaises(BulkHarvestError):
                    list(iter_json_array(io.StringIO(source), chunk_chars=4))

    def test_json_array_parser_rejects_non_array_and_truncated_input(self):
        for source in ('{"id":"Q1"}', '[{"id":"Q1"}'):
            with self.subTest(source=source):
                with self.assertRaises(BulkHarvestError):
                    list(iter_json_array(io.StringIO(source), chunk_chars=2))

    def test_entity_conversion_keeps_identifiers_provenance_and_claims(self):
        record = wikidata_entity_to_record(
            sample_entity(),
            retrieved_at="2026-12-13T00:00:00+00:00",
        )
        self.assertIsNotNone(record)
        assert record is not None
        self.assertEqual(record.record_id, "wikidata-q42")
        self.assertEqual(record.license_id, "CC0-1.0")
        self.assertEqual(record.status, "draft")
        self.assertIn("P31: Q5", record.content)
        self.assertIn("Example alias", record.content)
        self.assertEqual(record.language, "en")

    def test_entity_without_preferred_label_is_preserved_in_a_supported_language(self):
        entity = {
            "id": "Q99",
            "labels": {"ml": {"language": "ml", "value": "മലയാളം പേര്"}},
            "descriptions": {},
            "claims": {},
        }
        record = wikidata_entity_to_record(
            entity, retrieved_at="2026-12-13T00:00:00+00:00",
            languages=("en", "ta"),
        )
        self.assertIsNotNone(record)
        assert record is not None
        self.assertEqual(record.language, "ml")

    def test_harvester_imports_bounded_batches_as_draft_by_default(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "wikidata.json.bz2"
            with bz2.open(path, "wt", encoding="utf-8") as stream:
                json.dump([sample_entity("Q42"), sample_entity("Q43")], stream)
            store = KnowledgeStore(Path(tmp) / "knowledge.sqlite3")
            try:
                report = harvest_wikidata_dump(
                    path, store, max_records=1, batch_size=100, languages=("en", "ta")
                )
                self.assertEqual(report.records_imported, 1)
                self.assertTrue(report.reached_limit)
                self.assertEqual(store.stats()["total_records"], 1)
                self.assertEqual(store.get_record("wikidata-q42")["status"], "draft")
                self.assertEqual(store.search("Example entity"), [])
            finally:
                store.close()

    def test_promoted_harvest_requires_reviewer_and_enables_retrieval(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "wikidata.json"
            path.write_text(json.dumps([sample_entity()]), encoding="utf-8")
            store = KnowledgeStore(Path(tmp) / "knowledge.sqlite3")
            try:
                with self.assertRaises(BulkHarvestError):
                    harvest_wikidata_dump(
                        path, store, promote_verified=True, reviewer=""
                    )
                report = harvest_wikidata_dump(
                    path, store, promote_verified=True, reviewer="dataset-policy-review"
                )
                self.assertEqual(report.records_imported, 1)
                self.assertEqual(store.get_record("wikidata-q42")["status"], "verified")
                self.assertEqual(len(store.search("Example entity")), 1)
            finally:
                store.close()

    def test_downloader_uses_approved_host_and_writes_dump(self):
        payload = b"BZh-test-payload"
        url = "https://dumps.wikimedia.org/wikidatawiki/entities/latest-all.json.bz2"
        response = FakeDownloadResponse(payload, url)
        with tempfile.TemporaryDirectory() as tmp:
            target = Path(tmp) / "latest-all.json.bz2"
            with patch("bean_ai.knowledge_bulk.urlopen", return_value=response):
                report = download_wikidata_dump(target, max_bytes=1024, user_agent="test-agent")
            self.assertEqual(target.read_bytes(), payload)
            self.assertEqual(report.bytes_downloaded, len(payload))
            self.assertEqual(len(report.sha256), 64)

    def test_downloader_rejects_redirects_outside_wikimedia_dump_host(self):
        response = FakeDownloadResponse(
            b"not trusted", "https://example.com/latest-all.json.bz2"
        )
        with tempfile.TemporaryDirectory() as tmp:
            with patch("bean_ai.knowledge_bulk.urlopen", return_value=response):
                with self.assertRaises(BulkHarvestError):
                    download_wikidata_dump(Path(tmp) / "dump.bz2", max_bytes=1024)


if __name__ == "__main__":
    unittest.main()
