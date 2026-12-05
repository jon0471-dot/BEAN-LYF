#!/usr/bin/env python3
"""Capture and validate one consistent cognitive SQLite snapshot.

Does NOT snapshot Godot physical state or establish a cross-store barrier.
Caller must quiesce Godot writers before separately copying user:// data.
"""
from __future__ import annotations
import argparse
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
    with sqlite3.connect(f'file:{source.resolve().as_posix()}?mode=ro', uri=True) as origin:
        with sqlite3.connect(pending) as target:
            boundary('before_backup')
            origin.backup(target)
            boundary('after_backup')
            result = target.execute('PRAGMA integrity_check').fetchone()
            if result is None or result[0] != 'ok':
                raise SnapshotError('SQLite snapshot integrity failed')
        with pending.open('rb') as f:
            os.fsync(f.fileno())
        boundary('before_publish')
        os.link(pending, output)
        boundary('after_publish')
        with sqlite3.connect(f'file:{output.resolve().as_posix()}?mode=ro', uri=True) as installed:
            if installed.execute('PRAGMA integrity_check').fetchone()[0] != 'ok':
                raise SnapshotError('published SQLite snapshot failed read-back')
        pending.unlink()


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('database', type=Path)
    parser.add_argument('snapshot', type=Path)
    args = parser.parse_args()
    try:
        snapshot(args.database, args.snapshot)
        print('SQLITE SNAPSHOT VERIFIED (COGNITIVE STORE ONLY)')
        return 0
    except (OSError, sqlite3.Error, SnapshotError) as exc:
        print('SNAPSHOT REPAIR REQUIRED:', exc, file=sys.stderr)
        return 1


if __name__ == '__main__':
    sys.exit(main())
