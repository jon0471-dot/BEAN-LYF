#!/usr/bin/env python3
"""Capture and validate one consistent local SQLite database snapshot.

The caller must quiesce writers before snapshotting a live database. This
utility protects the SQLite file only; it does not claim a cross-store
transaction or application-level restore test.
"""
from __future__ import annotations
import argparse
from contextlib import closing
import os
from pathlib import Path
import sqlite3
import sys
import uuid


class SnapshotError(RuntimeError):
    pass


def boundary(stage: str) -> None:
    """Disposable fault-injection seam."""


def snapshot(source: Path, output: Path) -> None:
    if not source.is_file() or source.is_symlink() or output.exists():
        raise SnapshotError('source must be a regular database; output must not exist')
    if not output.parent.is_dir():
        raise SnapshotError('output parent does not exist')
    pending = output.with_name('.' + output.name + '.pending-' + uuid.uuid4().hex)
    # A retained pending snapshot must be inspected, not silently replaced.
    if list(output.parent.glob('.' + output.name + '.pending-*')):
        raise SnapshotError('interrupted snapshot requires owner review')
    # sqlite3.Connection's context manager commits/rolls back but does not close
    # the handle. Close both connections before syncing or publishing the file;
    # Windows otherwise keeps the pending database locked.
    with closing(sqlite3.connect(f'file:{source.resolve().as_posix()}?mode=ro', uri=True)) as origin:
        with closing(sqlite3.connect(pending)) as target:
            boundary('before_backup')
            origin.backup(target)
            boundary('after_backup')
            result = target.execute('PRAGMA integrity_check').fetchone()
            if result is None or result[0] != 'ok':
                raise SnapshotError('SQLite snapshot integrity failed')
            target.commit()
    # fsync on Windows requires a write-capable descriptor.
    with pending.open('rb+') as f:
        os.fsync(f.fileno())
    boundary('before_publish')
    # Hard-link publication fails if another actor created the destination.
    os.link(pending, output)
    # Retain the pending inode until post-publication checks complete: an
    # interruption must leave evidence for inspection, not silently succeed.
    boundary('after_publish')
    pending.unlink()


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', type=Path)
    parser.add_argument('output', type=Path)
    args = parser.parse_args()
    try:
        snapshot(args.source, args.output)
    except (OSError, SnapshotError, sqlite3.Error) as exc:
        print(f'ERROR: {exc}', file=sys.stderr)
        return 1
    print('SNAPSHOT VERIFIED')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
