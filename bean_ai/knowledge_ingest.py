"""Streaming JSONL importer for large BEAN LYF knowledge batches.

This module never downloads or executes source material. Fetching, extraction,
rights review and promotion to verified status are separate, explicit steps.
"""
from __future__ import annotations

import argparse
import json
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from .knowledge_store import KnowledgeError, KnowledgeRecord, KnowledgeStore

MAX_RECORD_BYTES = 1_048_576
MAX_IMPORT_BYTES = 50 * 1024 * 1024 * 1024
MAX_RECORDS_PER_RUN = 1_000_000


@dataclass(frozen=True, slots=True)
class ImportReport:
    records_seen: int
    records_accepted: int
    invalid_records: int
    bytes_read: int
    dry_run: bool
    errors: tuple[str, ...]


def ingest_jsonl(path: str | Path, store: KnowledgeStore | None, *,
                 batch_size: int = 500, max_records: int = MAX_RECORDS_PER_RUN,
                 dry_run: bool = False) -> ImportReport:
    source = Path(path)
    if not source.is_file():
        raise KnowledgeError("JSONL input path is not a regular file")
    file_size = source.stat().st_size
    if file_size > MAX_IMPORT_BYTES:
        raise KnowledgeError("import file exceeds the configured 50 GiB per-run limit")
    if not 1 <= batch_size <= 1000:
        raise KnowledgeError("batch_size must be from 1 to 1000")
    if not 1 <= max_records <= MAX_RECORDS_PER_RUN:
        raise KnowledgeError("max_records must be from 1 to 1,000,000")
    if not dry_run and store is None:
        raise KnowledgeError("a KnowledgeStore is required unless dry_run=True")

    seen = accepted = invalid = bytes_read = 0
    errors: list[str] = []
    batch: list[KnowledgeRecord] = []

    def flush() -> None:
        nonlocal accepted, batch
        if batch and not dry_run:
            accepted += store.add_records(batch, batch_limit=batch_size)  # type: ignore[union-attr]
        elif batch:
            accepted += len(batch)
        batch = []

    with source.open("rb") as stream:
        line_number = 0
        while True:
            raw = stream.readline(MAX_RECORD_BYTES + 1)
            if not raw:
                break
            line_number += 1
            bytes_read += len(raw)
            if len(raw) > MAX_RECORD_BYTES:
                invalid += 1
                if len(errors) < 100:
                    errors.append(f"line {line_number}: record exceeds 1 MiB")
                if not raw.endswith(b"\n"):
                    while True:
                        remainder = stream.readline(MAX_RECORD_BYTES + 1)
                        bytes_read += len(remainder)
                        if not remainder or remainder.endswith(b"\n"):
                            break
                continue
            if not raw.strip():
                continue
            if seen >= max_records:
                if len(errors) < 100:
                    errors.append("maximum record count reached; remaining input was not processed")
                break
            seen += 1
            try:
                value: Any = json.loads(raw.decode("utf-8"))
                record = KnowledgeRecord.from_dict(value)
                batch.append(record)
            except (UnicodeDecodeError, json.JSONDecodeError, KnowledgeError, TypeError) as exc:
                invalid += 1
                if len(errors) < 100:
                    errors.append(f"line {line_number}: {type(exc).__name__}: {exc}")
                continue
            if len(batch) >= batch_size:
                flush()
        flush()

    return ImportReport(seen, accepted, invalid, bytes_read, dry_run, tuple(errors))


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Import a bounded BEAN LYF knowledge JSONL file.")
    parser.add_argument("input", type=Path, help="UTF-8 JSONL input file")
    parser.add_argument("--db", type=Path, default=Path("data/knowledge.sqlite3"))
    parser.add_argument("--batch-size", type=int, default=500)
    parser.add_argument("--max-records", type=int, default=MAX_RECORDS_PER_RUN)
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args(argv)
    store = None if args.dry_run else KnowledgeStore(args.db)
    try:
        report = ingest_jsonl(args.input, store, batch_size=args.batch_size,
                              max_records=args.max_records, dry_run=args.dry_run)
        print(json.dumps({
            "records_seen": report.records_seen,
            "records_accepted": report.records_accepted,
            "invalid_records": report.invalid_records,
            "bytes_read": report.bytes_read,
            "dry_run": report.dry_run,
            "errors": list(report.errors),
        }, indent=2))
        return 1 if report.invalid_records else 0
    finally:
        if store is not None:
            store.close()


if __name__ == "__main__":
    raise SystemExit(main())
