"""Safe, opt-in refresh adapters for selected public metadata sources.

All imported external records remain draft until provenance and reuse terms are
reviewed. No scheduler is started by this module; callers explicitly request a
refresh, and persistent conditional-request state prevents wasteful polling.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable, Mapping
from urllib.error import HTTPError, URLError
from urllib.parse import quote, urlencode, urlsplit
from urllib.request import Request, urlopen

from .knowledge_store import KnowledgeError, KnowledgeRecord, KnowledgeStore


class SourceRefreshError(RuntimeError):
    """A source could not be safely fetched, parsed or imported."""


@dataclass(frozen=True, slots=True)
class FetchResponse:
    status_code: int
    headers: Mapping[str, str]
    body: bytes
    final_url: str


@dataclass(frozen=True, slots=True)
class RefreshReport:
    source_id: str
    status: str
    records_received: int
    records_stored: int
    bytes_received: int
    response_sha256: str
    fetched_at: str


Fetcher = Callable[[str, Mapping[str, str], float, int], FetchResponse]
MAX_RESPONSE_BYTES = 50 * 1024 * 1024
MAX_RECORDS_PER_REFRESH = 10_000
SOURCE_HOSTS = {
    "cisa-kev": "www.cisa.gov",
    "crossref": "api.crossref.org",
    "wikidata": "www.wikidata.org",
}
CISA_KEV_URL = "https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json"


def _utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _header(headers: Mapping[str, str], name: str) -> str:
    lower = name.lower()
    for key, value in headers.items():
        if key.lower() == lower:
            return str(value)
    return ""


def _clean(value: Any, maximum: int = 1000) -> str:
    text = str(value or "").strip()
    return text[:maximum]


def _tag(value: Any) -> str:
    value = re.sub(r"\s+", "-", _clean(value, 80).lower())
    return value[:80].strip("-")


def _publication_date(value: Any) -> str:
    if not isinstance(value, dict):
        return ""
    parts = value.get("date-parts")
    if not isinstance(parts, list) or not parts or not isinstance(parts[0], list):
        return ""
    try:
        year = int(parts[0][0])
        month = int(parts[0][1]) if len(parts[0]) > 1 else 1
        day = int(parts[0][2]) if len(parts[0]) > 2 else 1
        return datetime(year, month, day, tzinfo=timezone.utc).date().isoformat()
    except (TypeError, ValueError, IndexError):
        return ""


def default_fetcher(url: str, headers: Mapping[str, str], timeout: float,
                    max_bytes: int) -> FetchResponse:
    """Fetch HTTPS bytes with a hard response-size ceiling."""
    request = Request(url, headers=dict(headers), method="GET")
    try:
        with urlopen(request, timeout=timeout) as response:
            body = response.read(max_bytes + 1)
            return FetchResponse(
                int(response.status), dict(response.headers.items()), body, response.geturl()
            )
    except HTTPError as exc:
        if exc.code == 304:
            return FetchResponse(304, dict(exc.headers.items()), b"", exc.geturl())
        raise SourceRefreshError(f"source returned HTTP {exc.code}") from exc
    except URLError as exc:
        raise SourceRefreshError(f"source network request failed: {exc.reason}") from exc
    except TimeoutError as exc:
        raise SourceRefreshError("source request timed out") from exc


class SourceRefreshService:
    """Allow-listed, conditional JSON refresh with draft-only external ingestion."""

    def __init__(self, store: KnowledgeStore, *, fetcher: Fetcher = default_fetcher,
                 timeout: float = 20.0, max_response_bytes: int = MAX_RESPONSE_BYTES,
                 minimum_interval_seconds: int = 60):
        if timeout <= 0 or max_response_bytes <= 0 or minimum_interval_seconds < 0:
            raise ValueError("invalid source refresh limits")
        self.store = store
        self.fetcher = fetcher
        self.timeout = timeout
        self.max_response_bytes = min(max_response_bytes, MAX_RESPONSE_BYTES)
        self.minimum_interval_seconds = minimum_interval_seconds

    def refresh(self, source_id: str, *, query: str = "", limit: int = 100) -> RefreshReport:
        if source_id not in SOURCE_HOSTS:
            raise SourceRefreshError(f"unsupported source_id: {source_id}")
        if type(limit) is not int or not 1 <= limit <= MAX_RECORDS_PER_REFRESH:
            raise SourceRefreshError(f"limit must be from 1 to {MAX_RECORDS_PER_REFRESH}")
        query = _clean(query, 200)
        if source_id in {"crossref", "wikidata"} and not query:
            raise SourceRefreshError(f"{source_id} refresh requires a non-empty query")
        if source_id == "wikidata" and limit > 50:
            raise SourceRefreshError("Wikidata search API is limited to 50 entities per request; use official dumps for large imports")

        url = self._build_url(source_id, query, limit)
        # Conditional validators are keyed by the exact query URL, while the
        # cooldown is shared by every query sent to the same provider.
        sync_key = source_id if source_id == "cisa-kev" else (
            f"{source_id}-{hashlib.sha256(url.encode('utf-8')).hexdigest()[:16]}"
        )
        state = self.store.get_source_sync_state(sync_key)
        rate_state = self.store.get_source_sync_state(f"rate-{source_id}")
        now = datetime.now(timezone.utc)
        if rate_state and self.minimum_interval_seconds:
            previous = datetime.fromisoformat(rate_state["last_fetched_at"].replace("Z", "+00:00"))
            elapsed = (now - previous).total_seconds()
            if elapsed < self.minimum_interval_seconds:
                retry_after = max(1, int(self.minimum_interval_seconds - elapsed))
                raise SourceRefreshError(
                    f"local provider cooldown active for {source_id}; retry in about {retry_after} seconds"
                )

        expected_host = SOURCE_HOSTS[source_id]
        headers = {
            "Accept": "application/json",
            "User-Agent": "BEAN-LYF-knowledge-refresh/0.1 (local-first client)",
        }
        if state and state["etag"]:
            headers["If-None-Match"] = state["etag"]
        if state and state["last_modified"]:
            headers["If-Modified-Since"] = state["last_modified"]
        if source_id == "crossref":
            contact = os.environ.get("BEAN_CROSSREF_MAILTO", "").strip()
            if contact:
                headers["User-Agent"] += f" (mailto:{contact})"

        response = self.fetcher(url, headers, self.timeout, self.max_response_bytes)
        final = urlsplit(response.final_url)
        if final.scheme != "https" or final.hostname != expected_host:
            raise SourceRefreshError("source redirected outside its allow-listed HTTPS host")
        if response.status_code == 304:
            fetched_at = _utc_now()
            preserved_hash = state["response_sha256"] if state else ""
            preserved_count = state["record_count"] if state else 0
            preserved_etag = state["etag"] if state else ""
            preserved_modified = state["last_modified"] if state else ""
            self.store.set_source_sync_state(
                sync_key, etag=preserved_etag, last_modified=preserved_modified,
                last_fetched_at=fetched_at, response_sha256=preserved_hash,
                record_count=preserved_count, status="not_modified",
            )
            self.store.set_source_sync_state(
                f"rate-{source_id}", last_fetched_at=fetched_at,
                response_sha256=preserved_hash, record_count=preserved_count,
                status="not_modified",
            )
            return RefreshReport(
                source_id, "not_modified", 0, 0, 0,
                state["response_sha256"] if state else "", fetched_at,
            )
        if response.status_code != 200:
            raise SourceRefreshError(f"unexpected HTTP status: {response.status_code}")
        if len(response.body) > self.max_response_bytes:
            raise SourceRefreshError("source response exceeds the configured byte limit")
        content_type = _header(response.headers, "content-type").lower()
        if "application/json" not in content_type and "+json" not in content_type:
            raise SourceRefreshError("source response is not declared as JSON")
        try:
            document = json.loads(response.body.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError) as exc:
            raise SourceRefreshError("source returned invalid UTF-8 JSON") from exc

        fetched_at = _utc_now()
        records = self._parse_records(source_id, document, fetched_at, limit)
        stored = 0
        for offset in range(0, len(records), 500):
            stored += self.store.add_records(records[offset:offset + 500])
        digest = hashlib.sha256(response.body).hexdigest()
        etag = _header(response.headers, "etag")
        last_modified = _header(response.headers, "last-modified")
        self.store.set_source_sync_state(
            sync_key, etag=etag, last_modified=last_modified,
            last_fetched_at=fetched_at, response_sha256=digest,
            record_count=len(records), status="imported_draft_records",
        )
        self.store.set_source_sync_state(
            f"rate-{source_id}", last_fetched_at=fetched_at,
            response_sha256=digest, record_count=len(records),
            status="imported_draft_records",
        )
        return RefreshReport(
            source_id, "imported_draft_records", len(records), stored,
            len(response.body), digest, fetched_at,
        )

    @staticmethod
    def _build_url(source_id: str, query: str, limit: int) -> str:
        if source_id == "cisa-kev":
            return CISA_KEV_URL
        if source_id == "crossref":
            params = {
                "query.bibliographic": query,
                "rows": str(min(limit, 100)),
                "select": "DOI,title,publisher,type,issued,author,URL",
            }
            contact = os.environ.get("BEAN_CROSSREF_MAILTO", "").strip()
            if contact:
                params["mailto"] = contact
            return "https://api.crossref.org/works?" + urlencode(params)
        params = {
            "action": "wbsearchentities",
            "format": "json",
            "language": "en",
            "limit": str(min(limit, 50)),
            "search": query,
        }
        return "https://www.wikidata.org/w/api.php?" + urlencode(params)

    def _parse_records(self, source_id: str, document: Any, fetched_at: str,
                       limit: int) -> list[KnowledgeRecord]:
        if source_id == "cisa-kev":
            return self._parse_cisa(document, fetched_at, limit)
        if source_id == "crossref":
            return self._parse_crossref(document, fetched_at, limit)
        return self._parse_wikidata(document, fetched_at, limit)

    @staticmethod
    def _parse_cisa(document: Any, fetched_at: str, limit: int) -> list[KnowledgeRecord]:
        if not isinstance(document, dict) or not isinstance(document.get("vulnerabilities"), list):
            raise SourceRefreshError("CISA KEV JSON is missing its vulnerabilities array")
        records: list[KnowledgeRecord] = []
        for item in document["vulnerabilities"][:limit]:
            if not isinstance(item, dict):
                continue
            cve = _clean(item.get("cveID"), 80).upper()
            if not re.fullmatch(r"CVE-\d{4}-\d{4,}", cve):
                continue
            title = _clean(item.get("vulnerabilityName") or f"Known exploited vulnerability {cve}", 300)
            content = "\n".join((
                f"CVE: {cve}",
                f"Vendor/project: {_clean(item.get('vendorProject'), 300)}",
                f"Product: {_clean(item.get('product'), 300)}",
                f"Vulnerability: {title}",
                f"Added to KEV: {_clean(item.get('dateAdded'), 40)}",
                f"Description: {_clean(item.get('shortDescription'), 4000)}",
                f"Required action: {_clean(item.get('requiredAction'), 2000)}",
                f"Due date: {_clean(item.get('dueDate'), 40)}",
                f"Known ransomware campaign use: {_clean(item.get('knownRansomwareCampaignUse'), 40)}",
                f"Notes: {_clean(item.get('notes'), 1000)}",
            ))
            tags = tuple(dict.fromkeys(
                tag for tag in ("cisa-kev", cve.lower(), _tag(item.get("vendorProject")), _tag(item.get("product")))
                if tag
            ))
            records.append(KnowledgeRecord(
                record_id=f"cisa-kev-{cve}",
                title=title,
                domain="giftz",
                content=content,
                source_class="official",
                source_title=f"CISA Known Exploited Vulnerabilities entry {cve}",
                publisher="Cybersecurity and Infrastructure Security Agency",
                license_id="source-license-review-required",
                canonical_url=CISA_KEV_URL,
                published_at=_clean(item.get("dateAdded"), 40),
                retrieved_at=fetched_at,
                language="en",
                kind="reference",
                tags=tags,
                allowed_specialists=("GIFTZ",),
                status="draft",
                sensitivity="public",
                license_reviewed=False,
            ))
        return records

    @staticmethod
    def _parse_crossref(document: Any, fetched_at: str, limit: int) -> list[KnowledgeRecord]:
        if not isinstance(document, dict) or not isinstance(document.get("message"), dict):
            raise SourceRefreshError("Crossref response is missing message metadata")
        items = document["message"].get("items")
        if not isinstance(items, list):
            raise SourceRefreshError("Crossref response is missing message.items")
        records: list[KnowledgeRecord] = []
        for item in items[:limit]:
            if not isinstance(item, dict):
                continue
            doi = _clean(item.get("DOI"), 300)
            titles = item.get("title") if isinstance(item.get("title"), list) else []
            title = _clean(titles[0] if titles else "", 300)
            if not doi or not title:
                continue
            authors = item.get("author") if isinstance(item.get("author"), list) else []
            author_names = []
            for author in authors[:8]:
                if isinstance(author, dict):
                    name = " ".join(filter(None, (_clean(author.get("given"), 80), _clean(author.get("family"), 120))))
                    if name:
                        author_names.append(name)
            publisher = _clean(item.get("publisher") or "Crossref contributor", 200)
            work_type = _clean(item.get("type") or "work", 80)
            issued = _publication_date(item.get("issued"))
            # Abstract is intentionally not selected or stored: publisher abstracts may be copyrighted.
            content = "\n".join((
                f"Title: {title}",
                f"DOI: {doi}",
                f"Type: {work_type}",
                f"Publisher: {publisher}",
                f"Authors: {', '.join(author_names) if author_names else 'Not supplied'}",
                f"Publication date: {issued or 'Not supplied'}",
            ))
            digest = hashlib.sha256(doi.lower().encode("utf-8")).hexdigest()[:32]
            records.append(KnowledgeRecord(
                record_id=f"crossref-{digest}",
                title=title,
                domain="shared",
                content=content,
                source_class="research",
                source_title=f"Crossref metadata record {doi}",
                publisher=publisher,
                license_id="metadata-reuse-review-required",
                canonical_url="https://doi.org/" + quote(doi, safe="/"),
                published_at=issued,
                retrieved_at=fetched_at,
                language="en",
                kind="reference",
                tags=("crossref", "research-metadata", work_type),
                status="draft",
                sensitivity="public",
                license_reviewed=False,
            ))
        return records

    @staticmethod
    def _parse_wikidata(document: Any, fetched_at: str, limit: int) -> list[KnowledgeRecord]:
        if not isinstance(document, dict) or not isinstance(document.get("search"), list):
            raise SourceRefreshError("Wikidata response is missing search results")
        records: list[KnowledgeRecord] = []
        for item in document["search"][:min(limit, 50)]:
            if not isinstance(item, dict):
                continue
            entity_id = _clean(item.get("id"), 32).upper()
            if not re.fullmatch(r"Q\d+", entity_id):
                continue
            label = _clean(item.get("label"), 300)
            if not label:
                continue
            description = _clean(item.get("description"), 2000)
            content = f"Entity: {label}\nWikidata ID: {entity_id}\nDescription: {description or 'No description supplied.'}"
            records.append(KnowledgeRecord(
                record_id=f"wikidata-{entity_id}",
                title=label,
                domain="shared",
                content=content,
                source_class="official",
                source_title=f"Wikidata entity {entity_id}",
                publisher="Wikidata contributors",
                license_id="CC0-1.0",
                canonical_url=f"https://www.wikidata.org/wiki/{entity_id}",
                retrieved_at=fetched_at,
                language="en",
                kind="reference",
                tags=("wikidata", "structured-data"),
                status="draft",
                sensitivity="public",
                license_reviewed=False,
            ))
        return records


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Refresh approved BEAN LYF public metadata sources.")
    parser.add_argument("--source", required=True, choices=sorted(SOURCE_HOSTS))
    parser.add_argument("--query", default="", help="Required search phrase for Crossref and Wikidata.")
    parser.add_argument("--limit", type=int, default=100, help="Maximum records per refresh; Wikidata max is 50.")
    parser.add_argument("--db", type=Path, default=Path("data/knowledge.sqlite3"))
    args = parser.parse_args(argv)
    store = KnowledgeStore(args.db)
    try:
        report = SourceRefreshService(store).refresh(args.source, query=args.query, limit=args.limit)
        print(json.dumps({
            "source_id": report.source_id,
            "status": report.status,
            "records_received": report.records_received,
            "records_stored": report.records_stored,
            "bytes_received": report.bytes_received,
            "response_sha256": report.response_sha256,
            "fetched_at": report.fetched_at,
            "note": "External records remain draft until provenance and reuse terms are reviewed.",
        }, indent=2))
        return 0
    except (SourceRefreshError, KnowledgeError) as exc:
        parser.exit(2, f"knowledge refresh failed: {exc}\n")
    finally:
        store.close()


if __name__ == "__main__":
    raise SystemExit(main())
