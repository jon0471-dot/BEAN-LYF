"""Import every curated JSONL knowledge data batch from one directory.

This command is explicit and local-only. It does not fetch sources or mark
external records as verified. Imported records retain their draft status.
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path
from typing import Any

from .knowledge_ingest import ingest_jsonl
from .knowledge_store import KnowledgeError, KnowledgeStore

MAX_BATCHES_PER_RUN = 100
MAX_RECORDS_PER_FILE = 1_000_000


def discover_batches(directory: str | Path) -> list[Path]:
    root = Path(directory)
    if not root.is_dir():
        raise KnowledgeError("batch directory must exist")
    files = sorted(path for path in root.glob("*.jsonl") if path.is_file())
    if not files:
        raise KnowledgeError("no JSONL data batches found")
    if len(files) > MAX_BATCHES_PER_RUN:
        raise KnowledgeError("batch directory contains more than 100 JSONL files")
    return files


def import_batch_directory(
    directory: str | Path,
    database: str | Path,
    *,
    batch_size: int = 500,
    max_records_per_file: int = 5000,
    dry_run: bool = False,
) -> dict[str, Any]:
    if not 1 <= batch_size <= 1000:
        raise KnowledgeError("batch_size must be from 1 to 1000")
    if not 1 <= max_records_per_file <= MAX_RECORDS_PER_FILE:
        raise KnowledgeError("max_records_per_file must be from 1 to 1,000,000")

    files = discover_batches(directory)
    store = None if dry_run else KnowledgeStore(database)
    file_reports: list[dict[str, Any]] = []
    total_seen = total_accepted = total_invalid = 0
    try:
        for path in files:
            report = ingest_jsonl(
                path,
                store,
                batch_size=batch_size,
                max_records=max_records_per_file,
                dry_run=dry_run,
            )
            total_seen += report.records_seen
            total_accepted += report.records_accepted
            total_invalid += report.invalid_records
            file_reports.append({
                "file": path.name,
                "records_seen": report.records_seen,
                "records_accepted": report.records_accepted,
                "invalid_records": report.invalid_records,
                "bytes_read": report.bytes_read,
                "errors": list(report.errors),
            })
        return {
            "batch_files": len(files),
            "records_seen": total_seen,
            "records_accepted": total_accepted,
            "invalid_records": total_invalid,
            "dry_run": dry_run,
            "database": store.stats() if store is not None else None,
            "files": file_reports,
            "note": (
                "Dry run only; no database writes were made."
                if dry_run else
                "Records preserve their declared trust state; draft records remain unavailable to verified-only retrieval."
            ),
        }
    finally:
        if store is not None:
            store.close()


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Import all curated BEAN LYF knowledge JSONL data batches."
    )
    parser.add_argument("--directory", type=Path, default=Path("knowledge/data_batches"))
    parser.add_argument("--db", type=Path, default=Path("data/knowledge/knowledge.sqlite3"))
    parser.add_argument("--batch-size", type=int, default=500)
    parser.add_argument("--max-records-per-file", type=int, default=5000)
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args(argv)
    try:
        result = import_batch_directory(
            args.directory,
            args.db,
            batch_size=args.batch_size,
            max_records_per_file=args.max_records_per_file,
            dry_run=args.dry_run,
        )
        print(json.dumps(result, indent=2, ensure_ascii=False))
        return 1 if result["invalid_records"] else 0
    except KnowledgeError as exc:
        parser.exit(2, f"batch import failed: {exc}\n")


if __name__ == "__main__":
    raise SystemExit(main())
