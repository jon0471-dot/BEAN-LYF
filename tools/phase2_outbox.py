#!/usr/bin/env python3
"""Fail-closed local outbox publication/recovery; never changes event identity.

A lingering temporary is not assumed to be acknowledged. Preserve it for
review unless it exactly matches the requested publication. Backup bytes are
retained after success; recovery copies rather than consumes the backup.
"""
from __future__ import annotations
import argparse
import json
import os
from pathlib import Path
import re
import sys
import uuid

UUID = re.compile(r'[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\Z')
LIMIT = 16 * 1024 * 1024


class RepairRequired(Exception):
    pass


def boundary(stage: str) -> None:
    """Fault-injection hook for disposable tests."""


def sync_directory(path: Path) -> None:
    if os.name != 'nt':
        fd = os.open(path, os.O_RDONLY | getattr(os, 'O_DIRECTORY', 0))
        try:
            os.fsync(fd)
        finally:
            os.close(fd)


def validated(path: Path, creature_id: str) -> dict | None:
    if not path.exists():
        return None
    if path.is_symlink() or not path.is_file() or path.stat().st_size > LIMIT:
        raise RepairRequired('non-regular or oversized outbox copy: ' + path.name)
    obj = json.loads(path.read_text(encoding='utf-8'))
    if (not isinstance(obj, dict) or type(obj.get('schema')) is not int or obj['schema'] != 1 or
            obj.get('creature_id') != creature_id or type(obj.get('next_sequence')) is not int or
            obj['next_sequence'] < 1 or not isinstance(obj.get('events'), list)):
        raise RepairRequired('invalid outbox header: ' + path.name)
    expected = obj['next_sequence'] - len(obj['events'])
    if expected < 1 or len(obj['events']) > 10000:
        raise RepairRequired('invalid outbox sequence bounds: ' + path.name)
    seen = set()
    for event in obj['events']:
        if (not isinstance(event, dict) or type(event.get('schema_version')) is not int or
                event['schema_version'] != 1 or type(event.get('sequence')) is not int or
                event['sequence'] != expected or not UUID.fullmatch(str(event.get('event_id', ''))) or
                event['event_id'] in seen or event.get('creature_id') != creature_id or
                not isinstance(event.get('kind'), str) or not isinstance(event.get('payload'), dict)):
            raise RepairRequired('invalid outbox event identity/sequence: ' + path.name)
        seen.add(event['event_id'])
        expected += 1
    return obj


def _copy_new(source: Path, target: Path, creature_id: str) -> None:
    # Link never overwrites; on Windows filesystems without hardlinks fail closed.
    boundary('before_restore')
    os.link(source, target)
    sync_directory(target.parent)
    boundary('after_restore')
    if validated(target, creature_id) != validated(source, creature_id):
        raise RepairRequired('restored outbox failed verification')


def recover(path: Path, creature_id: str) -> None:
    backup = Path(str(path) + '.bak')
    temp = Path(str(path) + '.tmp')
    if not path.parent.is_dir():
        raise RepairRequired('outbox directory unavailable')
    boundary('recovery_scan')
    primary_error = None
    try:
        primary = validated(path, creature_id)
    except (RepairRequired, ValueError, UnicodeError, OSError) as exc:
        primary, primary_error = None, exc
    # Independently validate the other copies. A bad backup does not mask a
    # good primary but publication will refuse to replace the bad backup.
    backup_error = None
    try:
        old = validated(backup, creature_id)
    except (RepairRequired, ValueError, UnicodeError, OSError) as exc:
        old, backup_error = None, exc
    temp_error = None
    try:
        pending = validated(temp, creature_id)
    except (RepairRequired, ValueError, UnicodeError, OSError) as exc:
        pending, temp_error = None, exc
    if primary is not None:
        # Primary remains readable, but publish refuses to overwrite any
        # divergent staged temporary. A matching retry may finish it.
        return
    if primary_error is not None:
        # Never overwrite/destroy damaged primary evidence automatically.
        raise RepairRequired('primary is corrupt; preserve it and review valid backup')
    if old is not None:
        # Never discard a staged candidate; restore the known valid backup
        # to regain a readable outbox, then require explicit reconciliation.
        _copy_new(backup, path, creature_id)
        return
    if old is not None or backup_error is not None or pending is not None or temp_error is not None:
        raise RepairRequired('outbox has ambiguous backup/temporary evidence')
    # No files: newly created outbox; Godot starts sequence one.


def publish(path: Path, creature_id: str, expected: dict) -> None:
    temp = Path(str(path) + '.tmp')
    backup = Path(str(path) + '.bak')
    staged = validated(temp, creature_id)
    if staged != expected:
        raise RepairRequired('staged outbox differs from verified requested bytes')
    current = validated(path, creature_id)
    if backup.exists():
        old = validated(backup, creature_id)  # invalid backup is evidence, not trash
        if current is not None:
            raise RepairRequired('existing backup conflicts with active primary; preserve for repair')
        if old is None:
            raise RepairRequired('backup disappeared during publication')
        # Resume exactly the staged publish after old primary -> backup.
        boundary('before_publish')
    elif current is not None:
        boundary('before_backup')
        os.replace(path, backup)
        sync_directory(path.parent)
        if validated(backup, creature_id) != current:
            raise RepairRequired('backup promotion failed read-back')
        boundary('after_backup')
        boundary('before_publish')
    else:
        boundary('before_publish')
    os.replace(temp, path)
    sync_directory(path.parent)
    boundary('after_publish')
    if validated(path, creature_id) != expected:
        raise RepairRequired('published outbox failed read-back; backup retained')
    if backup.exists():
        # Both copies are independently valid. Preserve old evidence under a
        # fresh unique name rather than silently destroying it.
        boundary('before_backup_archive')
        archived = Path(str(path) + '.bak.recovery-' + uuid.uuid4().hex)
        os.replace(backup, archived)
        sync_directory(path.parent)
        boundary('after_backup_archive')



def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('operation', choices=('recover', 'publish'))
    parser.add_argument('path', type=Path)
    parser.add_argument('creature_id')
    args = parser.parse_args()
    try:
        if UUID.fullmatch(args.creature_id) is None:
            raise RepairRequired('invalid creature identity')
        if args.operation == 'recover':
            recover(args.path, args.creature_id)
        else:
            expected = validated(Path(str(args.path) + '.tmp'), args.creature_id)
            if expected is None:
                raise RepairRequired('missing staged outbox')
            publish(args.path, args.creature_id, expected)
        return 0
    except (RepairRequired, OSError, ValueError, UnicodeError, TypeError) as exc:
        print('OUTBOX REPAIR REQUIRED:', exc, file=sys.stderr)
        return 1


if __name__ == '__main__':
    sys.exit(main())
