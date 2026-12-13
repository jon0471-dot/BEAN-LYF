"""Crossref bibliographic metadata bulk metadata connector.

Source documentation: https://www.crossref.org/documentation/retrieve-metadata/rest-api/
This adapter imports source metadata only; it does not fetch full-text articles or media.
Records are kept in draft until the operator reviews source terms and quality.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import time
from datetime import datetime, timezone
from urllib.error import HTTPError, URLError
from urllib.parse import quote, urlencode, urlsplit
from urllib.request import Request, urlopen

from .knowledge_store import KnowledgeError, KnowledgeRecord, KnowledgeStore

SOURCE_ID = "crossref-bulk"
SOURCE_HOST = "api.crossref.org"
PUBLISHER = "Crossref"
SOURCE_TITLE = "Crossref bibliographic metadata"
DOMAIN = "shared"
SOURCE_CLASS = "research"
DEFAULT_LICENSE = "CC0-1.0"
DEFAULT_QUERY = "knowledge"
MAX_PER_RUN = 5000
PAGE_SIZE = 100
MAX_RESPONSE_BYTES = 20 * 1024 * 1024


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _fetch_json(url: str) -> tuple[dict, dict[str, str]]:
    parsed = urlsplit(url)
    if parsed.scheme != "https" or parsed.hostname != SOURCE_HOST:
        raise RuntimeError("connector refused a URL outside its allow-listed HTTPS host")
    headers = {
        "Accept": "application/json",
        "User-Agent": "BEAN-LYF-knowledge-harvester/1.0 (+https://github.com/jon0471-dot/BEAN-LYF)",
    }
    for attempt in range(5):
        request = Request(url, headers=headers, method="GET")
        try:
            with urlopen(request, timeout=45) as response:
                final = urlsplit(response.geturl())
                if final.scheme != "https" or final.hostname != SOURCE_HOST:
                    raise RuntimeError("source redirected outside its allow-listed host")
                content_type = response.headers.get("Content-Type", "").lower()
                if "json" not in content_type:
                    raise RuntimeError(f"source response is not JSON: {content_type}")
                body = response.read(MAX_RESPONSE_BYTES + 1)
                if len(body) > MAX_RESPONSE_BYTES:
                    raise RuntimeError("source response exceeded 20 MiB")
                value = json.loads(body.decode("utf-8"))
                if not isinstance(value, dict):
                    raise RuntimeError("source JSON root must be an object")
                return value, dict(response.headers.items())
        except HTTPError as exc:
            if exc.code not in (429, 500, 502, 503, 504) or attempt == 4:
                raise RuntimeError(f"source returned HTTP {exc.code}") from exc
            retry = exc.headers.get("Retry-After", "")
            try:
                delay = min(60.0, max(1.0, float(retry)))
            except ValueError:
                delay = min(30.0, 2.0 ** attempt)
            time.sleep(delay)
        except (URLError, TimeoutError) as exc:
            if attempt == 4:
                raise RuntimeError(f"source request failed: {exc}") from exc
            time.sleep(min(30.0, 2.0 ** attempt))
    raise RuntimeError("source request exhausted retries")


def _clean(value, maximum: int = 2000) -> str:
    if value is None:
        return ""
    if isinstance(value, (list, tuple)):
        value = "; ".join(str(item) for item in value if item is not None)
    value = re.sub(r"\s+", " ", str(value)).strip()
    return value[:maximum]


def _date(value: str) -> str:
    value = str(value or "").strip()
    if re.fullmatch(r"\\d{4}", value):
        return value + "-01-01"
    if re.fullmatch(r"\\d{4}-\\d{2}", value):
        return value + "-01"
    return value


def _record(
    external_id: str,
    title: str,
    content: str,
    canonical_url: str,
    retrieved_at: str,
    *,
    license_id: str = DEFAULT_LICENSE,
    published_at: str = "",
    tags: tuple[str, ...] = (),
    language: str = "en",
) -> KnowledgeRecord:
    stable = hashlib.sha256(f"{SOURCE_ID}:{external_id}".encode("utf-8")).hexdigest()[:32]
    record = KnowledgeRecord(
        record_id=f"{SOURCE_ID}-{stable}",
        title=_clean(title, 300) or f"{SOURCE_TITLE} record {external_id}",
        domain=DOMAIN,
        content=_clean(content, 16000) or f"Source record ID: {external_id}",
        source_class=SOURCE_CLASS,
        source_title=f"{SOURCE_TITLE} record {external_id}",
        publisher=PUBLISHER,
        license_id=_clean(license_id, 120) or "source-terms-review-required",
        canonical_url=canonical_url,
        published_at=_date(published_at),
        retrieved_at=retrieved_at,
        language=_clean(language, 24) or "und",
        kind="reference",
        tags=tuple(dict.fromkeys((SOURCE_ID, *tags)))[:64],
        status="draft",
        sensitivity="public",
        license_reviewed=False,
    )
    record.validate()
    return record


def _import_records(db_path: str, records, limit: int) -> int:
    if not 1 <= limit <= MAX_PER_RUN:
        raise ValueError(f"limit must be from 1 to {MAX_PER_RUN}")
    store = KnowledgeStore(db_path)
    stored = 0
    batch = []
    try:
        for record in records:
            batch.append(record)
            if len(batch) >= 250:
                stored += store.add_records(batch, batch_limit=250)
                batch = []
            if stored + len(batch) >= limit:
                break
        if batch:
            batch = batch[: max(0, limit - stored)]
            stored += store.add_records(batch, batch_limit=250)
        print(json.dumps({
            "source": SOURCE_ID,
            "records_stored": stored,
            "per_run_limit": limit,
            "database": store.stats(),
            "status": "draft",
        }, indent=2))
        return stored
    finally:
        store.close()


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=f"Import real {SOURCE_TITLE} records into BEAN LYF.")
    parser.add_argument("--query", default=DEFAULT_QUERY)
    parser.add_argument("--limit", type=int, default=5000)
    parser.add_argument("--db", default="data/knowledge/knowledge.sqlite3")
    args = parser.parse_args(argv)
    if not 1 <= args.limit <= MAX_PER_RUN:
        parser.error(f"--limit must be from 1 to {MAX_PER_RUN}")
    _import_records(args.db, iter_records(args.query, args.limit), args.limit)
    return 0

def parse_item(item: dict, retrieved_at: str | None = None) -> KnowledgeRecord | None:
    if not isinstance(item, dict) or not item.get("DOI"):
        return None
    titles = item.get("title") if isinstance(item.get("title"), list) else []
    title = _clean(titles[0] if titles else "", 300)
    if not title:
        return None
    doi = str(item["DOI"])
    authors = []
    for author in (item.get("author") or [])[:12]:
        if isinstance(author, dict):
            name = " ".join(x for x in (_clean(author.get("given"),100),_clean(author.get("family"),120)) if x)
            if name:
                authors.append(name)
    date_parts = (item.get("published") or item.get("issued") or {}).get("date-parts") or []
    published = "-".join(str(x).zfill(2) for x in date_parts[0]) if date_parts else ""
    content = "\n".join([
        f"DOI: {doi}", f"Title: {title}", f"Publisher: {_clean(item.get('publisher'),200)}",
        f"Type: {_clean(item.get('type'),80)}", f"Authors: {', '.join(authors)}",
        f"Published: {published}", f"Journal: {_clean((item.get('container-title') or [''])[0],200)}",
    ])
    doi_url = "https://doi.org/" + quote(doi, safe="/")
    return _record(doi, title, content, doi_url, retrieved_at or _now(),
                   published_at=published, tags=(str(item.get("type") or "work"),))


def iter_records(query: str, limit: int):
    fetched = 0
    cursor = "*"
    retrieved_at = _now()
    while fetched < limit:
        params = {"query.bibliographic": query, "rows": min(1000, limit-fetched),
                  "cursor": cursor,
                  "select": "DOI,title,publisher,type,published,issued,author,container-title"}
        mailto = os.environ.get("CROSSREF_MAILTO", "").strip()
        if mailto:
            params["mailto"] = mailto
        data, _ = _fetch_json("https://api.crossref.org/works?" + urlencode(params))
        message = data.get("message") or {}
        items = message.get("items") or []
        if not items:
            break
        for item in items:
            record = parse_item(item, retrieved_at)
            if record:
                yield record
                fetched += 1
                if fetched >= limit:
                    return
        next_cursor = message.get("next-cursor")
        if not next_cursor or len(items) < 1:
            break
        cursor = next_cursor


if __name__ == "__main__":
    raise SystemExit(main())
