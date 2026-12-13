"""Million-record bulk acquisition from the official Wikidata JSON dump.

The downloader is opt-in. The importer streams the top-level JSON array and writes
bounded batches into the local KnowledgeStore; it never puts dump files in Git.
"""
from __future__ import annotations

import argparse
import bz2
import hashlib
import json
import os
import re
import shutil
import sys
from dataclasses import asdict, dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Iterator, TextIO
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
from urllib.request import Request, urlopen

from .knowledge_store import KnowledgeError, KnowledgeRecord, KnowledgeStore

WIKIDATA_DUMP_URL = (
    "https://dumps.wikimedia.org/wikidatawiki/entities/latest-all.json.bz2"
)
WIKIDATA_DUMP_HOST = "dumps.wikimedia.org"
MAX_RECORDS_PER_RUN = 1_000_000
MAX_ENTITY_JSON_CHARS = 16 * 1024 * 1024
MAX_CONTENT_BYTES = 1_048_576
DOWNLOAD_CHUNK_BYTES = 1024 * 1024
JSON_CHUNK_CHARS = 64 * 1024
_ENTITY_ID = re.compile(r"^(?:Q|P)[1-9][0-9]*$")
_LANGUAGE = re.compile(r"^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$")


class BulkHarvestError(RuntimeError):
    """The source dump or bulk-harvest operation is invalid."""


@dataclass(frozen=True, slots=True)
class HarvestReport:
    source_id: str
    entities_scanned: int
    records_imported: int
    entities_skipped: int
    invalid_entities: int
    max_records: int
    reached_limit: bool
    dump_path: str
    dump_bytes: int
    retrieved_at: str


@dataclass(frozen=True, slots=True)
class DownloadReport:
    path: str
    bytes_downloaded: int
    sha256: str
    resumed: bool
    url: str


def _utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        while True:
            chunk = stream.read(DOWNLOAD_CHUNK_BYTES)
            if not chunk:
                break
            digest.update(chunk)
    return digest.hexdigest()


def download_wikidata_dump(
    destination: str | Path,
    *,
    max_bytes: int = 200 * 1024 * 1024 * 1024,
    timeout: float = 60.0,
    user_agent: str | None = None,
) -> DownloadReport:
    """Download the official full Wikidata JSON dump with a resumable .part file.

    Requests are sent only to dumps.wikimedia.org over HTTPS. A valid, descriptive
    User-Agent is sent because Wikimedia requires identifiable automated clients.
    A failed download leaves a .part file that can be resumed on the next run.
    """
    if type(max_bytes) is not int or max_bytes <= 0:
        raise BulkHarvestError("max_bytes must be a positive integer")
    if timeout <= 0:
        raise BulkHarvestError("timeout must be positive")

    target = Path(destination)
    target.parent.mkdir(parents=True, exist_ok=True)
    if target.is_file() and target.stat().st_size > 0:
        if target.stat().st_size > max_bytes:
            raise BulkHarvestError("existing dump exceeds the configured download ceiling")
        return DownloadReport(
            str(target), target.stat().st_size, _sha256_file(target), False,
            WIKIDATA_DUMP_URL,
        )

    part = target.with_name(target.name + ".part")
    existing = part.stat().st_size if part.is_file() else 0
    if existing >= max_bytes:
        raise BulkHarvestError("partial dump already reaches the configured download ceiling")

    contact = os.environ.get("BEAN_DATA_CONTACT", "").strip()
    contact_text = contact or "https://github.com/jon0471-dot/BEAN-LYF"
    agent = user_agent or (
        "BEAN-LYF-KnowledgeHarvester/1.0 "
        f"(+https://github.com/jon0471-dot/BEAN-LYF; contact: {contact_text})"
    )
    headers = {"User-Agent": agent, "Accept": "application/octet-stream"}
    if existing:
        headers["Range"] = f"bytes={existing}-"

    request = Request(WIKIDATA_DUMP_URL, headers=headers, method="GET")
    try:
        response = urlopen(request, timeout=timeout)
    except HTTPError as exc:
        raise BulkHarvestError(f"Wikidata dump server returned HTTP {exc.code}") from exc
    except (URLError, TimeoutError, OSError) as exc:
        raise BulkHarvestError(f"could not download Wikidata dump: {exc}") from exc

    with response:
        final = urlsplit(response.geturl())
        if final.scheme != "https" or final.hostname != WIKIDATA_DUMP_HOST:
            raise BulkHarvestError("dump download redirected outside its approved HTTPS host")

        status = response.getcode()
        content_range = response.headers.get("Content-Range", "")
        resumed = bool(existing and status == 206 and content_range.startswith(f"bytes {existing}-"))
        if existing and not resumed:
            # A server that ignores Range must not have its response appended.
            existing = 0
        elif status not in (200, 206):
            raise BulkHarvestError(f"unexpected dump HTTP status: {status}")
        elif status == 206 and not resumed:
            raise BulkHarvestError("server returned a partial response without a valid resume range")

        try:
            content_length = int(response.headers.get("Content-Length", ""))
        except ValueError:
            content_length = -1
        if content_length >= 0 and existing + content_length > max_bytes:
            raise BulkHarvestError("Wikidata dump exceeds the configured download ceiling")
        if content_length >= 0:
            free = shutil.disk_usage(target.parent).free
            # Keep 512 MiB free for the database and temporary SQLite/WAL activity.
            if free < content_length + 512 * 1024 * 1024:
                raise BulkHarvestError(
                    "insufficient free disk space for the dump plus a 512 MiB safety reserve"
                )

        digest = hashlib.sha256()
        if resumed:
            with part.open("rb") as previous:
                while True:
                    chunk = previous.read(DOWNLOAD_CHUNK_BYTES)
                    if not chunk:
                        break
                    digest.update(chunk)

        mode = "ab" if resumed else "wb"
        bytes_written = existing
        try:
            with part.open(mode) as output:
                while True:
                    chunk = response.read(DOWNLOAD_CHUNK_BYTES)
                    if not chunk:
                        break
                    bytes_written += len(chunk)
                    if bytes_written > max_bytes:
                        raise BulkHarvestError("download exceeded the configured byte ceiling")
                    output.write(chunk)
                    digest.update(chunk)
                output.flush()
                os.fsync(output.fileno())
        except Exception:
            # Preserve the partial file for a safe Range retry.
            raise

        expected_total = existing + content_length if content_length >= 0 else -1
        if expected_total >= 0 and bytes_written != expected_total:
            raise BulkHarvestError(
                f"incomplete dump download: received {bytes_written} bytes, expected {expected_total}"
            )

    os.replace(part, target)
    return DownloadReport(
        str(target), bytes_written, digest.hexdigest(), resumed, WIKIDATA_DUMP_URL
    )


def iter_json_array(
    stream: TextIO,
    *,
    chunk_chars: int = JSON_CHUNK_CHARS,
    max_item_chars: int = MAX_ENTITY_JSON_CHARS,
) -> Iterator[dict[str, Any]]:
    """Yield objects from a large JSON array without loading the whole dump."""
    if chunk_chars < 1 or max_item_chars < 1:
        raise ValueError("JSON streaming limits must be positive")
    decoder = json.JSONDecoder()
    buffer = ""
    opened = False
    saw_value = False
    expect_value = True
    finished = False

    while not finished:
        chunk = stream.read(chunk_chars)
        eof = not chunk
        if chunk:
            buffer += chunk

        while True:
            buffer = buffer.lstrip()
            if not opened:
                if not buffer:
                    break
                if buffer[0] != "[":
                    raise BulkHarvestError("Wikidata dump must contain a top-level JSON array")
                buffer = buffer[1:]
                opened = True
                continue

            if not buffer:
                break
            if buffer[0] == ",":
                if expect_value:
                    raise BulkHarvestError("unexpected comma in Wikidata JSON array")
                buffer = buffer[1:]
                expect_value = True
                continue
            if buffer[0] == "]":
                if expect_value and saw_value:
                    raise BulkHarvestError("trailing comma in Wikidata JSON array")
                buffer = buffer[1:]
                if buffer.strip():
                    raise BulkHarvestError("unexpected content after Wikidata JSON array")
                finished = True
                break

            if not expect_value:
                raise BulkHarvestError("missing comma between Wikidata JSON array items")

            try:
                value, end = decoder.raw_decode(buffer)
            except json.JSONDecodeError as exc:
                if len(buffer) > max_item_chars:
                    raise BulkHarvestError("a Wikidata entity exceeds the JSON item size limit") from exc
                if eof:
                    raise BulkHarvestError("truncated or invalid Wikidata JSON array") from exc
                break

            if not isinstance(value, dict):
                raise BulkHarvestError("Wikidata JSON array contains a non-object item")
            yield value
            saw_value = True
            expect_value = False
            buffer = buffer[end:]
            if len(buffer) > max_item_chars and not buffer.lstrip().startswith((",", "]")):
                # raw_decode normally leaves only a delimiter and the next object.
                raise BulkHarvestError("Wikidata JSON parser exceeded its bounded buffer")

        if eof and not finished:
            raise BulkHarvestError("Wikidata JSON array ended before its closing bracket")

    # Consume any remaining whitespace to ensure the file contains exactly one JSON value.
    while True:
        trailing = stream.read(chunk_chars)
        if not trailing:
            break
        if trailing.strip():
            raise BulkHarvestError("unexpected content after Wikidata JSON array")


def _preferred_entry(
    values: Any, languages: tuple[str, ...]
) -> tuple[str, str]:
    if not isinstance(values, dict):
        return "", ""
    for language in languages:
        entry = values.get(language)
        if isinstance(entry, dict) and isinstance(entry.get("value"), str):
            value = entry["value"].strip()
            if value:
                return language, value
    # Keep multilingual coverage when no requested language is available.
    for language in sorted(values):
        entry = values.get(language)
        if isinstance(entry, dict) and isinstance(entry.get("value"), str):
            value = entry["value"].strip()
            if value:
                return language, value
    return "", ""


def _format_statement_value(value: Any) -> str:
    if isinstance(value, (str, int, float, bool)):
        return str(value)[:300]
    if not isinstance(value, dict):
        return ""
    if isinstance(value.get("id"), str):
        return value["id"][:80]
    if isinstance(value.get("time"), str):
        return value["time"][:100]
    if isinstance(value.get("amount"), str):
        unit = value.get("unit", "")
        suffix = f" {unit}" if isinstance(unit, str) and unit else ""
        return (value["amount"] + suffix)[:300]
    if isinstance(value.get("text"), str):
        language = value.get("language", "")
        suffix = f" [{language}]" if isinstance(language, str) and language else ""
        return (value["text"] + suffix)[:300]
    if "latitude" in value and "longitude" in value:
        return f"{value.get('latitude')}, {value.get('longitude')}"[:300]
    if isinstance(value.get("numeric-id"), int):
        return f"numeric-id:{value['numeric-id']}"
    return json.dumps(value, ensure_ascii=False, sort_keys=True)[:300]


def wikidata_entity_to_record(
    entity: dict[str, Any],
    *,
    retrieved_at: str,
    languages: tuple[str, ...] = ("en", "ta"),
    max_claims: int = 32,
    promote_verified: bool = False,
    reviewer: str = "",
) -> KnowledgeRecord | None:
    """Convert one CC0 Wikidata item/property to the BEAN knowledge schema."""
    entity_id = entity.get("id")
    if not isinstance(entity_id, str) or not _ENTITY_ID.fullmatch(entity_id):
        return None
    label_language, label = _preferred_entry(entity.get("labels"), languages)
    if not label:
        return None
    _, description = _preferred_entry(entity.get("descriptions"), (label_language,) + languages)
    description = description[:1500]

    alias_map = entity.get("aliases")
    aliases: list[str] = []
    if isinstance(alias_map, dict):
        alias_languages = languages or (label_language,)
        for language in alias_languages:
            language_entries = alias_map.get(language, [])
            if not isinstance(language_entries, list):
                continue
            for item in language_entries[:8]:
                if isinstance(item, dict) and isinstance(item.get("value"), str):
                    alias = item["value"].strip()
                    if alias and alias.casefold() != label.casefold() and alias not in aliases:
                        aliases.append(alias[:120])
                        if len(aliases) >= 24:
                            break
            if len(aliases) >= 24:
                break

    facts: list[str] = []
    claims = entity.get("claims")
    if isinstance(claims, dict) and max_claims:
        count = 0
        for property_id in sorted(claims):
            statements = claims[property_id]
            if not isinstance(statements, list):
                continue
            for statement in statements:
                if count >= max_claims:
                    break
                if not isinstance(statement, dict):
                    continue
                mainsnak = statement.get("mainsnak")
                if not isinstance(mainsnak, dict) or mainsnak.get("snaktype") != "value":
                    continue
                datavalue = mainsnak.get("datavalue")
                if not isinstance(datavalue, dict):
                    continue
                formatted = _format_statement_value(datavalue.get("value"))
                if formatted:
                    facts.append(f"{property_id}: {formatted}")
                    count += 1
            if count >= max_claims:
                break

    content_parts = [f"Entity ID: {entity_id}", f"Label ({label_language}): {label}"]
    if description:
        content_parts.append(f"Description: {description}")
    if aliases:
        content_parts.append("Aliases: " + "; ".join(aliases))
    if facts:
        content_parts.append(
            "Structured statements (property identifiers are Wikidata properties):\n"
            + "\n".join(facts)
        )
    content = "\n".join(content_parts)
    if len(content.encode("utf-8")) > MAX_CONTENT_BYTES:
        # The configured field limits above should make this unreachable, but keep
        # the record contract safe if a future source shape grows unexpectedly.
        content = content.encode("utf-8")[:MAX_CONTENT_BYTES].decode("utf-8", errors="ignore")

    status = "verified" if promote_verified else "draft"
    return KnowledgeRecord(
        record_id=f"wikidata-{entity_id.lower()}",
        title=label[:300],
        domain="shared",
        content=content,
        source_class="official",
        source_title=f"Wikidata structured entity {entity_id}",
        publisher="Wikidata contributors",
        license_id="CC0-1.0",
        canonical_url=f"https://www.wikidata.org/wiki/{entity_id}",
        retrieved_at=retrieved_at,
        language=label_language or "und",
        kind="reference",
        tags=("wikidata", "structured-knowledge", f"language-{(label_language or 'und').lower()}"),
        status=status,
        sensitivity="public",
        license_reviewed=promote_verified,
        reviewed_by=reviewer if promote_verified else "",
        review_note=(
            "Operator approved the official Wikidata CC0 source and its provenance policy; "
            "this does not imply independent verification of every statement."
            if promote_verified else ""
        ),
    )


def harvest_wikidata_dump(
    dump_path: str | Path,
    store: KnowledgeStore,
    *,
    max_records: int = MAX_RECORDS_PER_RUN,
    batch_size: int = 500,
    languages: tuple[str, ...] = ("en", "ta"),
    max_claims: int = 32,
    promote_verified: bool = False,
    reviewer: str = "",
) -> HarvestReport:
    """Stream and import up to one million Q/P entities from a local Wikidata dump."""
    path = Path(dump_path)
    if not path.is_file():
        raise BulkHarvestError("dump_path must point to an existing regular file")
    if not 1 <= max_records <= MAX_RECORDS_PER_RUN:
        raise BulkHarvestError(f"max_records must be between 1 and {MAX_RECORDS_PER_RUN}")
    if not 1 <= batch_size <= 1000:
        raise BulkHarvestError("batch_size must be between 1 and 1000")
    if not 0 <= max_claims <= 200:
        raise BulkHarvestError("max_claims must be between 0 and 200")
    if promote_verified and not reviewer.strip():
        raise BulkHarvestError("--promote-verified requires a non-empty reviewer name")

    retrieved_at = _utc_now()
    entities_scanned = records_imported = skipped = invalid = 0
    batch: list[KnowledgeRecord] = []
    reached_limit = False

    def flush() -> None:
        nonlocal records_imported, batch
        if batch:
            records_imported += store.add_records(batch, batch_limit=batch_size)
            batch = []

    opener = bz2.open if path.name.lower().endswith(".bz2") else open
    try:
        with opener(path, "rt", encoding="utf-8", errors="strict") as stream:
            for entity in iter_json_array(stream):
                entity_id = entity.get("id")
                if not isinstance(entity_id, str) or not _ENTITY_ID.fullmatch(entity_id):
                    continue
                entities_scanned += 1
                try:
                    record = wikidata_entity_to_record(
                        entity,
                        retrieved_at=retrieved_at,
                        languages=languages,
                        max_claims=max_claims,
                        promote_verified=promote_verified,
                        reviewer=reviewer,
                    )
                except (KnowledgeError, TypeError, ValueError):
                    invalid += 1
                    continue
                if record is None:
                    skipped += 1
                    continue
                batch.append(record)
                if len(batch) >= batch_size:
                    flush()
                if records_imported + len(batch) >= max_records:
                    reached_limit = True
                    break
            flush()
    except (OSError, EOFError, UnicodeDecodeError, ValueError) as exc:
        if isinstance(exc, BulkHarvestError):
            raise
        raise BulkHarvestError(f"could not parse Wikidata dump: {exc}") from exc

    return HarvestReport(
        source_id="wikidata-json-dump",
        entities_scanned=entities_scanned,
        records_imported=records_imported,
        entities_skipped=skipped,
        invalid_entities=invalid,
        max_records=max_records,
        reached_limit=reached_limit,
        dump_path=str(path),
        dump_bytes=path.stat().st_size,
        retrieved_at=retrieved_at,
    )


def _parse_languages(value: str) -> tuple[str, ...]:
    raw = value.strip()
    if raw.lower() in {"all", "*"}:
        return ()
    languages = tuple(dict.fromkeys(item.strip() for item in raw.split(",") if item.strip()))
    if not languages or any(not _LANGUAGE.fullmatch(item) for item in languages):
        raise argparse.ArgumentTypeError("languages must be a comma-separated BCP-47 language list or 'all'")
    return languages


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Download and stream-import up to one million real Wikidata entities."
    )
    parser.add_argument("--dump", type=Path, help="Path to an existing latest-all.json.bz2 dump")
    parser.add_argument("--download", action="store_true", help="Download the official current dump first")
    parser.add_argument("--max-download-gib", type=int, default=200,
                        help="Hard download ceiling in GiB (default: 200)")
    parser.add_argument("--db", type=Path, default=Path("data/knowledge/knowledge.sqlite3"))
    parser.add_argument("--max-records", type=int, default=MAX_RECORDS_PER_RUN)
    parser.add_argument("--batch-size", type=int, default=500)
    parser.add_argument("--languages", type=_parse_languages, default=("en", "ta"),
                        help="Preferred labels, e.g. en,ta,ml; use 'all' to accept any language")
    parser.add_argument("--max-claims", type=int, default=32)
    parser.add_argument("--promote-verified", action="store_true",
                        help="Explicitly approve Wikidata CC0/source provenance for retrieval")
    parser.add_argument("--reviewer", default="", help="Required with --promote-verified")
    args = parser.parse_args(argv)

    try:
        if args.download:
            dump = args.dump or (args.db.parent / "sources" / "wikidata-latest-all.json.bz2")
            max_bytes = args.max_download_gib * 1024 * 1024 * 1024
            download_report = download_wikidata_dump(dump, max_bytes=max_bytes)
            print(json.dumps({"download": asdict(download_report)}, indent=2))
        else:
            dump = args.dump
            if dump is None:
                parser.error("provide --dump or use --download")

        store = KnowledgeStore(args.db)
        try:
            report = harvest_wikidata_dump(
                dump,
                store,
                max_records=args.max_records,
                batch_size=args.batch_size,
                languages=args.languages,
                max_claims=args.max_claims,
                promote_verified=args.promote_verified,
                reviewer=args.reviewer,
            )
            print(json.dumps({
                "harvest": asdict(report),
                "database": store.stats(),
                "trust_note": (
                    "Imported as verified under the operator's source-level approval; "
                    "individual statements are still not guaranteed correct."
                    if args.promote_verified else
                    "Imported as draft. Review the source policy before promoting records for retrieval."
                ),
            }, indent=2))
        finally:
            store.close()
        return 0
    except (BulkHarvestError, KnowledgeError) as exc:
        parser.exit(2, f"knowledge harvest failed: {exc}\n")


if __name__ == "__main__":
    raise SystemExit(main())
