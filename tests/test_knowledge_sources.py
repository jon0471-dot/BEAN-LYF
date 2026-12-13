"""Offline tests for the allow-listed source refresh adapters."""
from __future__ import annotations

import json
import tempfile
import unittest
from pathlib import Path

from bean_ai.knowledge_store import KnowledgeStore
from bean_ai.knowledge_sources import (
    FetchResponse,
    SourceRefreshError,
    SourceRefreshService,
)


class FakeFetcher:
    def __init__(self, responses):
        self.responses = list(responses)
        self.calls = []

    def __call__(self, url, headers, timeout, max_bytes):
        self.calls.append((url, dict(headers), timeout, max_bytes))
        if not self.responses:
            raise AssertionError("unexpected network call")
        return self.responses.pop(0)


def response(url, value, *, status=200, headers=None):
    data = json.dumps(value).encode("utf-8") if status == 200 else b""
    base = {"Content-Type": "application/json; charset=utf-8", "ETag": '"v1"'}
    base.update(headers or {})
    return FetchResponse(status, base, data, url)


class KnowledgeSourceTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.store = KnowledgeStore(Path(self.temp.name) / "knowledge.sqlite3")

    def tearDown(self):
        self.store.close()
        self.temp.cleanup()

    def test_cisa_feed_is_imported_as_draft_and_never_auto_published(self):
        url = "https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json"
        feed = {
            "title": "Known Exploited Vulnerabilities Catalog",
            "catalogVersion": "2026.12.01",
            "vulnerabilities": [{
                "cveID": "CVE-2024-12345",
                "vendorProject": "Example Vendor",
                "product": "Example Product",
                "vulnerabilityName": "Example remote code execution",
                "dateAdded": "2026-12-01",
                "shortDescription": "A sample vulnerability for adapter testing.",
                "requiredAction": "Apply the vendor-provided security update.",
                "dueDate": "2026-12-20",
                "knownRansomwareCampaignUse": "Unknown",
                "notes": "",
            }],
        }
        fetcher = FakeFetcher([response(url, feed)])
        report = SourceRefreshService(self.store, fetcher=fetcher).refresh("cisa-kev")
        self.assertEqual(report.records_received, 1)
        self.assertEqual(report.records_stored, 1)
        record = self.store.get_record("cisa-kev-CVE-2024-12345")
        self.assertEqual(record["status"], "draft")
        self.assertFalse(record["license_reviewed"])
        self.assertEqual(record["domain"], "giftz")
        self.assertEqual(self.store.search("remote code execution", specialist_id="GIFTZ"), [])
        self.assertEqual(self.store.get_source_sync_state("cisa-kev")["etag"], '"v1"')

    def test_conditional_request_returns_not_modified_without_duplicate_records(self):
        url = "https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json"
        fetcher = FakeFetcher([
            response(url, {"vulnerabilities": []}),
            response(url, {}, status=304, headers={"ETag": '"v1"'}),
        ])
        service = SourceRefreshService(self.store, fetcher=fetcher, minimum_interval_seconds=0)
        first = service.refresh("cisa-kev")
        second = service.refresh("cisa-kev")
        self.assertEqual(first.status, "imported_draft_records")
        self.assertEqual(second.status, "not_modified")
        self.assertIn("If-None-Match", fetcher.calls[1][1])
        self.assertEqual(self.store.stats()["total_records"], 0)

    def test_crossref_metadata_excludes_abstract_and_stays_draft(self):
        url = "https://api.crossref.org/works?query.bibliographic=knowledge&rows=5&select=DOI%2Ctitle%2Cpublisher%2Ctype%2Cissued%2Cauthor%2CURL"
        payload = {
            "message": {
                "items": [{
                    "DOI": "10.1234/example.2026",
                    "title": ["A Sample Research Paper"],
                    "publisher": "Example Academic Press",
                    "type": "journal-article",
                    "issued": {"date-parts": [[2026, 12, 1]]},
                    "author": [{"given": "Ada", "family": "Example"}],
                    "abstract": "This publisher abstract must not be stored.",
                }]
            }
        }
        fetcher = FakeFetcher([response(url, payload)])
        service = SourceRefreshService(self.store, fetcher=fetcher, minimum_interval_seconds=0)
        report = service.refresh("crossref", query="knowledge", limit=5)
        self.assertEqual(report.records_stored, 1)
        state = self.store.stats()
        self.assertEqual(state["total_records"], 1)
        result = self.store._db.execute(
            "SELECT record_id FROM knowledge_records"
        ).fetchone()[0]
        record = self.store.get_record(result)
        self.assertIn("A Sample Research Paper", record["content"])
        self.assertNotIn("must not be stored", record["content"])
        self.assertEqual(record["status"], "draft")
        self.assertEqual(record["published_at"], "2026-12-01")
        self.assertIn("query.bibliographic=knowledge", fetcher.calls[0][0])

    def test_wikidata_search_uses_cc0_label_and_description_as_draft(self):
        url = "https://www.wikidata.org/w/api.php?action=wbsearchentities&format=json&language=en&limit=5&search=renderer"
        payload = {
            "search": [{
                "id": "Q123",
                "label": "Renderer",
                "description": "software or device that generates an image from data",
            }]
        }
        fetcher = FakeFetcher([response(url, payload)])
        report = SourceRefreshService(self.store, fetcher=fetcher, minimum_interval_seconds=0).refresh(
            "wikidata", query="renderer", limit=5
        )
        self.assertEqual(report.records_stored, 1)
        record = self.store.get_record("wikidata-Q123")
        self.assertEqual(record["license_id"], "CC0-1.0")
        self.assertEqual(record["status"], "draft")
        self.assertIn("generates an image", record["content"])

    def test_conditional_cache_is_separate_for_each_crossref_query(self):
        def crossref_url(query):
            from urllib.parse import urlencode
            params = {
                "query.bibliographic": query,
                "rows": "2",
                "select": "DOI,title,publisher,type,issued,author,URL",
            }
            return "https://api.crossref.org/works?" + urlencode(params)

        payload = {"message": {"items": []}}
        fetcher = FakeFetcher([
            response(crossref_url("first topic"), payload, headers={"ETag": '"first"'}),
            response(crossref_url("second topic"), payload, headers={"ETag": '"second"'}),
        ])
        service = SourceRefreshService(self.store, fetcher=fetcher, minimum_interval_seconds=0)
        service.refresh("crossref", query="first topic", limit=2)
        service.refresh("crossref", query="second topic", limit=2)
        self.assertNotIn("If-None-Match", fetcher.calls[1][1])
        self.assertEqual(len(fetcher.calls), 2)

    def test_wikidata_search_api_limit_is_enforced(self):
        fetcher = FakeFetcher([])
        with self.assertRaises(SourceRefreshError):
            SourceRefreshService(self.store, fetcher=fetcher).refresh(
                "wikidata", query="universe", limit=51
            )
        self.assertEqual(fetcher.calls, [])

    def test_redirect_to_unapproved_host_is_rejected(self):
        url = "https://api.crossref.org/works?query.bibliographic=abc&rows=5"
        fetcher = FakeFetcher([response("https://example.com/redirected", {})])
        with self.assertRaises(SourceRefreshError):
            SourceRefreshService(self.store, fetcher=fetcher, minimum_interval_seconds=0).refresh(
                "crossref", query="abc", limit=5
            )

    def test_invalid_json_and_non_json_content_are_rejected(self):
        url = "https://www.wikidata.org/w/api.php?action=wbsearchentities&format=json&language=en&limit=5&search=abc"
        bad_json = FetchResponse(200, {"Content-Type": "application/json"}, b"{bad", url)
        with self.assertRaises(SourceRefreshError):
            SourceRefreshService(
                self.store, fetcher=FakeFetcher([bad_json]), minimum_interval_seconds=0
            ).refresh("wikidata", query="abc")
        non_json = FetchResponse(200, {"Content-Type": "text/html"}, b"<html/>", url)
        with self.assertRaises(SourceRefreshError):
            SourceRefreshService(
                self.store, fetcher=FakeFetcher([non_json]), minimum_interval_seconds=0
            ).refresh("wikidata", query="abc")

    def test_local_refresh_cooldown_is_enforced(self):
        url = "https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json"
        fetcher = FakeFetcher([response(url, {"vulnerabilities": []})])
        service = SourceRefreshService(self.store, fetcher=fetcher, minimum_interval_seconds=3600)
        service.refresh("cisa-kev")
        with self.assertRaises(SourceRefreshError):
            service.refresh("cisa-kev")
        self.assertEqual(len(fetcher.calls), 1)


if __name__ == "__main__":
    unittest.main()
