#!/usr/bin/env python3
"""Owner-local deletion checkpoint. Quarantine is evidence, not secure erasure.

Each root is one Godot store. A published tombstone is permanent: it blocks ID
reuse and recovery of a missing index. No cross-store/cognitive transaction.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import sys
import uuid

UUID = re.compile(r"[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\Z")
REVISION = re.compile(r"draft_(\d{20})\.json\Z")


class RepairRequired(Exception):
    pass


def boundary(stage: str) -> None:
    """Replace in disposable tests to simulate interruption at each boundary."""


def sync_dir(path: Path) -> None:
    if os.name != 'nt':
        fd = os.open(path, os.O_RDONLY | getattr(os, 'O_DIRECTORY', 0))
        try:
            os.fsync(fd)
        finally:
            os.close(fd)


def digest(path: Path) -> str:
    if not path.is_file() or path.is_symlink():
        raise RepairRequired('missing or non-regular evidence: ' + str(path))
    return hashlib.sha256(path.read_bytes()).hexdigest()


def publish_new(path: Path, data: bytes, stage: str) -> None:
    temp = path.with_name('.' + path.name + '.pending-' + uuid.uuid4().hex)
    boundary(stage + '_prepare')
    with temp.open('xb') as f:
        f.write(data)
        f.flush()
        os.fsync(f.fileno())
    sync_dir(path.parent)
    boundary(stage + '_publish')
    # No replace: a competing or interrupted publication remains visible.
    os.link(temp, path)
    sync_dir(path.parent)
    temp.unlink()
    sync_dir(path.parent)


def check_dependencies(journal: Path, kind: str, entity_id: str) -> None:
    boundary('dependency_verification')
    if not journal.is_dir():
        return
    # Conservative: any ambiguous journal entry blocks deletion. Completed
    # approvals also require an explicit owner review before physical deletion.
    for path in journal.rglob('*'):
        if path.is_symlink():
            raise RepairRequired('unknown approval journal owner; evidence preserved')
        if not path.is_file():
            continue
        if path.name != 'owner.json' and path.suffix != '.json':
            raise RepairRequired('unknown approval journal evidence; preserve')
        try:
            obj = json.loads(path.read_text(encoding='utf-8'))
        except (OSError, ValueError, UnicodeError) as exc:
            raise RepairRequired('invalid approval journal evidence; preserve') from exc
        if not isinstance(obj, dict):
            raise RepairRequired('invalid approval journal owner; preserve')
        if obj.get('draft_id') == entity_id and kind == 'draft':
            raise RepairRequired('draft is referenced by approval evidence')
        if obj.get('creature_id') == entity_id and kind == 'creature':
            raise RepairRequired('creature is referenced by approval evidence')
        # An owner.json without an intent may be an active/unknown claim.
        if path.name == 'owner.json':
            raise RepairRequired('approval ownership cannot be ruled out; preserve')


def inventory(root: Path, kind: str, entity_id: str) -> dict[str, str]:
    if kind == 'creature':
        archive = root / (entity_id + '.json')
        raw = json.loads(archive.read_text(encoding='utf-8'))
        if not isinstance(raw, dict) or type(raw.get('schema')) is not int or raw['schema'] != 1 or type(raw.get('revision')) is not int or raw['revision'] < 1 or not isinstance(raw.get('blueprint'), dict) or raw['blueprint'].get('id') != entity_id:
            raise RepairRequired('invalid creature archive')
        return {archive.name: digest(archive)}
    folder = root / entity_id
    if not folder.is_dir() or folder.is_symlink():
        raise RepairRequired('missing draft folder')
    names = sorted(x.name for x in folder.iterdir())
    if not names:
        raise RepairRequired('empty draft inventory')
    result = {}
    revisions = set()
    for name in names:
        match = REVISION.fullmatch(name)
        if match is None:
            raise RepairRequired('unknown draft evidence; preserve')
        rev = int(match.group(1))
        if rev <= 0 or rev in revisions:
            raise RepairRequired('duplicate or invalid revision')
        revisions.add(rev)
        path = folder / name
        raw = json.loads(path.read_text(encoding='utf-8'))
        if not isinstance(raw, dict) or type(raw.get('schema')) is not int or raw['schema'] != 1 or raw.get('draft_id') != entity_id or type(raw.get('revision')) is not int or raw['revision'] != rev or not isinstance(raw.get('blueprint'), dict):
            raise RepairRequired('invalid draft snapshot identity')
        result[name] = digest(path)
    return result


def validate_catalog(root: Path) -> dict:
    path = root / 'catalog.json'
    catalog = {'schema': 1, 'creatures': []} if not path.exists() else json.loads(path.read_text(encoding='utf-8'))
    if not isinstance(catalog, dict) or type(catalog.get('schema')) is not int or catalog['schema'] != 1 or not isinstance(catalog.get('creatures'), list):
        raise RepairRequired('invalid catalog; preserve')
    ids = set()
    for row in catalog['creatures']:
        if not isinstance(row, dict) or not UUID.fullmatch(str(row.get('id', ''))) or not isinstance(row.get('name'), str) or row['id'] in ids:
            raise RepairRequired('invalid catalog entry; preserve')
        ids.add(row['id'])
    return catalog


def write_catalog(root: Path, entity_id: str) -> None:
    path = root / 'catalog.json'
    catalog = validate_catalog(root)
    if entity_id not in {row['id'] for row in catalog['creatures']}:
        return
    catalog['creatures'] = [row for row in catalog['creatures'] if row['id'] != entity_id]
    temp = root / ('.catalog.' + entity_id + '.pending-' + uuid.uuid4().hex)
    pending = list(root.glob('.catalog.' + entity_id + '.pending-*'))
    desired = json.dumps(catalog, sort_keys=True).encode()
    if pending:
        if len(pending) != 1 or pending[0].read_bytes() != desired:
            raise RepairRequired('conflicting interrupted catalog publication; preserve')
        temp = pending[0]
    else:
        with temp.open('xb') as f:
            f.write(desired)
            f.flush()
            os.fsync(f.fileno())
        sync_dir(root)
    boundary('catalog_publication')
    os.replace(temp, path)
    sync_dir(root)
    installed = json.loads(path.read_text(encoding='utf-8'))
    if installed != catalog:
        raise RepairRequired('installed catalog verification failed')


def delete(root: Path, kind: str, entity_id: str, journal: Path) -> str:
    if kind not in ('draft', 'creature') or UUID.fullmatch(entity_id) is None:
        raise RepairRequired('invalid deletion identity')
    if not root.is_dir():
        raise RepairRequired('store root does not exist')
    tomb = root / ('delete_' + entity_id + '.json')
    quarantine = root / ('.delete_' + entity_id + '.quarantine')
    pending = list(root.glob('.' + tomb.name + '.pending-*'))
    if pending:
        if len(pending) != 1:
            raise RepairRequired('multiple deletion owners; preserve evidence')
        candidate = json.loads(pending[0].read_text(encoding='utf-8'))
        if (not isinstance(candidate, dict) or candidate.get('schema') != 1 or candidate.get('kind') != kind
                or candidate.get('entity_id') != entity_id or not UUID.fullmatch(str(candidate.get('operation_id', '')))
                or not isinstance(candidate.get('inventory'), dict) or not candidate['inventory']):
            raise RepairRequired('invalid pending deletion owner; preserve')
        if tomb.exists():
            if tomb.read_bytes() != pending[0].read_bytes():
                raise RepairRequired('conflicting published tombstone owner; preserve')
        else:
            check_dependencies(journal, kind, entity_id)
            if inventory(root, kind, entity_id) != candidate['inventory']:
                raise RepairRequired('pending deletion inventory changed; preserve')
            boundary('tombstone_publish')
            os.link(pending[0], tomb)
            sync_dir(root)
        pending[0].unlink()
        sync_dir(root)
    if tomb.exists():
        record = json.loads(tomb.read_text(encoding='utf-8'))
        if (not isinstance(record, dict) or record.get('schema') != 1 or record.get('kind') != kind
                or record.get('entity_id') != entity_id or not UUID.fullmatch(str(record.get('operation_id', '')))
                or not isinstance(record.get('inventory'), dict) or not record['inventory']):
            raise RepairRequired('invalid/unknown deletion owner; preserve evidence')
        files = record['inventory']
        if any(not isinstance(k, str) or not isinstance(v, str) or re.fullmatch('[0-9a-f]{64}', v) is None or ('/' in k or '\\' in k) for k, v in files.items()):
            raise RepairRequired('invalid deletion inventory; preserve evidence')
        if (kind == 'creature' and set(files) != {entity_id + '.json'}) or (kind == 'draft' and any(REVISION.fullmatch(k) is None or int(REVISION.fullmatch(k).group(1)) <= 0 for k in files)):
            raise RepairRequired('deletion inventory contains an unknown target; preserve evidence')
    else:
        if quarantine.exists():
            raise RepairRequired('orphaned quarantine; preserve evidence')
        check_dependencies(journal, kind, entity_id)
        if kind == 'creature':
            validate_catalog(root)  # a corrupt index cannot move the archive
        files = inventory(root, kind, entity_id)
        record = {'schema': 1, 'kind': kind, 'entity_id': entity_id,
                  'operation_id': str(uuid.uuid4()), 'inventory': files}
        publish_new(tomb, json.dumps(record, sort_keys=True).encode(), 'tombstone')
    boundary('quarantine_preparation')
    quarantine.mkdir(exist_ok=True)
    sync_dir(root)
    source = root / entity_id if kind == 'draft' else root
    for name, expected in sorted(files.items()):
        original = source / name
        moved = quarantine / name
        boundary('quarantine_' + name)
        if moved.exists():
            if digest(moved) != expected:
                raise RepairRequired('quarantine hash conflict; preserve evidence')
            if original.exists():
                raise RepairRequired('source reappeared alongside quarantine; preserve')
        else:
            if digest(original) != expected:
                raise RepairRequired('source changed since deletion began; preserve')
            os.replace(original, moved)
            sync_dir(quarantine)
            sync_dir(source)
            if digest(moved) != expected:
                raise RepairRequired('quarantined bytes did not verify')
    if kind == 'creature':
        write_catalog(root, entity_id)
    else:
        if source.exists():
            if any(source.iterdir()):
                raise RepairRequired('new or unknown draft evidence; preserve')
            boundary('final_cleanup')
            source.rmdir()
            sync_dir(root)
    # Tombstone and quarantined bytes remain inspectable permanently.
    if any(digest(quarantine / name) != expected for name, expected in files.items()):
        raise RepairRequired('completion verification failed')
    if kind == 'creature':
        installed = json.loads((root / 'catalog.json').read_text(encoding='utf-8')) if (root / 'catalog.json').exists() else {'creatures': []}
        if any(row.get('id') == entity_id for row in installed['creatures']):
            raise RepairRequired('catalog still references deleted creature')
    elif source.exists():
        raise RepairRequired('draft folder still exists')
    return record['operation_id']


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('kind', choices=('draft', 'creature'))
    parser.add_argument('root', type=Path)
    parser.add_argument('entity_id')
    parser.add_argument('journal', type=Path)
    args = parser.parse_args()
    try:
        print('QUARANTINED', delete(args.root, args.kind, args.entity_id, args.journal))
        return 0
    except (RepairRequired, OSError, ValueError, KeyError, TypeError) as exc:
        print('REPAIR REQUIRED:', exc, file=sys.stderr)
        return 1


if __name__ == '__main__':
    sys.exit(main())
