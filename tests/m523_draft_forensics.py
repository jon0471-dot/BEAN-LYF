#!/usr/bin/env python3
"""Bounded read-only draft/intent evidence on the isolated guest fixture.

The Godot checkpoint marker supplies the *runtime-resolved* draft directory.
No directory creation, migration, recovery, fsync or application startup here.
"""
from __future__ import annotations
import base64
import hashlib
import json
import os
from pathlib import Path
import stat
import subprocess
import sys

DRAFT = 'b9131b19-5e2b-4b90-82b8-54ca314c61fa'
ROOT = Path('/var/tmp/m523_vm_intent_persisted')
MAX_FILE = 1048576
MAX_ENTRIES = 48
MAX_TOTAL = 4194304


def file_evidence(path: Path) -> dict:
    info = path.lstat()
    row = {'path': str(path), 'type': 'regular' if stat.S_ISREG(info.st_mode) else
           'symlink' if stat.S_ISLNK(info.st_mode) else 'other', 'size': info.st_size,
           'mode': oct(stat.S_IMODE(info.st_mode)), 'mtime_ns': info.st_mtime_ns,
           'inode': info.st_ino, 'blocks': getattr(info, 'st_blocks', None)}
    if not stat.S_ISREG(info.st_mode) or info.st_size > MAX_FILE:
        row['error'] = 'non-regular or oversized; raw bytes not read'
        return row
    raw = path.read_bytes()  # NO write, flush, sync or repair
    row.update(size=len(raw), sha256=hashlib.sha256(raw).hexdigest(),
               raw_base64=base64.b64encode(raw).decode('ascii'))
    try:
        obj = json.loads(raw)
        row['json'] = {'valid': isinstance(obj, dict)}
        if isinstance(obj, dict):
            row['json'].update({key: obj.get(key) for key in ('schema', 'draft_id', 'revision',
                                'prompt', 'approved_creature_id', 'base_creature_revision')})
            bp = obj.get('blueprint')
            history = obj.get('history')
            row['json']['blueprint'] = {'type': type(bp).__name__,
                'id': bp.get('id') if isinstance(bp, dict) else None,
                'sha256_canonical_python': hashlib.sha256(json.dumps(bp, sort_keys=True,
                    separators=(',', ':')).encode()).hexdigest() if isinstance(bp, dict) else None}
            row['json']['history'] = {'type': type(history).__name__,
                'count': len(history) if isinstance(history, list) else None,
                'revisions': [h.get('revision') if isinstance(h, dict) else None
                              for h in history[:24]] if isinstance(history, list) else None}
            row['json']['structure_valid'] = (obj.get('schema') == 1 and obj.get('draft_id') == DRAFT
                and isinstance(obj.get('revision'), int) and isinstance(obj.get('prompt'), str)
                and isinstance(bp, dict) and isinstance(history, list) and len(history) <= 24)
    except (ValueError, UnicodeDecodeError) as exc:
        row['json'] = {'valid': False, 'parser_error': str(exc), 'error_type': type(exc).__name__}
    return row


def inspect(store: Path) -> dict:
    if store != ROOT:
        raise ValueError('Only the isolated intent_persisted fixture is allowed')
    marker = json.loads((store / 'owner-checkpoint.json').read_bytes())
    draft_dir = Path(marker['draft_directory'])
    # Trust the runtime Godot path only when it lies under this exact guest home.
    expected = store / 'data' / 'BEAN LYF' / 'm523_matrix_vm_intent_persisted' / 'drafts'
    if (marker.get('checkpoint') != 'intent_persisted' or marker.get('draft_id') != DRAFT
            or draft_dir != expected or not draft_dir.is_dir()):
        raise ValueError('Runtime draft directory or fixture identity mismatch')
    target = draft_dir / DRAFT
    if not target.is_dir() or target.is_symlink():
        raise ValueError('Draft identity directory absent or symlinked')
    paths = sorted((p for p in draft_dir.iterdir() if p.name == DRAFT or p.name.startswith(DRAFT + '.')),
                   key=str)
    files = []
    for item in paths:
        if item == target:
            files.extend(sorted(target.rglob('*'), key=str))
        else:
            files.append(item)
    if len(files) > MAX_ENTRIES:
        raise ValueError('Too many draft evidence entries; no truncated inventory')
    if sum(p.lstat().st_size for p in files if p.is_file() and not p.is_symlink()) > MAX_TOTAL:
        raise ValueError('Draft evidence exceeds private artifact bound')
    entries = [file_evidence(p) for p in files]
    operations = store / 'data' / 'BEAN LYF' / 'm523_matrix_vm_intent_persisted' / 'operations'
    intent = operations / f'{DRAFT}_{1:020d}.json'
    intent_row = file_evidence(intent)
    if intent_row.get('json', {}).get('valid'):
        intent_obj = json.loads(base64.b64decode(intent_row['raw_base64']))
        immutable = intent_obj.get('blueprint_json', '')
        comparison = {'operation_id': intent_obj.get('operation_id'),
            'draft_id': intent_obj.get('draft_id'), 'draft_revision': intent_obj.get('draft_revision'),
            'creature_id': intent_obj.get('creature_id'), 'event_id': intent_obj.get('outbox_event_id'),
            'blueprint_sha256': intent_obj.get('blueprint_sha256'),
            'immutable_digest_valid': hashlib.sha256(immutable.encode()).hexdigest() == intent_obj.get('blueprint_sha256')}
        try:
            bp = json.loads(immutable)
            comparison['immutable_blueprint_id'] = bp.get('id') if isinstance(bp, dict) else None
            comparison['immutable_blueprint_canonical_python_sha256'] = hashlib.sha256(
                json.dumps(bp, sort_keys=True, separators=(',', ':')).encode()).hexdigest()
        except ValueError as exc:
            comparison['immutable_blueprint_parse_error'] = str(exc)
    else:
        comparison = {'error': 'intent cannot be compared'}
    owner = operations / f'{DRAFT}_{1:020d}.claim' / 'owner.json'
    owner_row = file_evidence(owner)
    owner_row.pop('raw_base64', None)  # ownership tokens NEVER leave the guest
    owner_row.pop('json', None)
    if owner_row.get('size', 0) <= 8192 and owner.is_file():
        try:
            metadata = json.loads(owner.read_bytes())
            owner_row.update(valid=isinstance(metadata, dict),
                             pid=metadata.get('pid'), process_identity=metadata.get('process_start_ticks'),
                             token_present=bool(metadata.get('ownership_token')))
        except (ValueError, UnicodeDecodeError) as exc:
            owner_row['parse_error'] = str(exc)
    filesystem = subprocess.run(['findmnt', '-n', '--target', str(target), '-o',
                                'SOURCE,FSTYPE,OPTIONS'], capture_output=True, text=True,
                                timeout=10).stdout.strip() if os.name == 'posix' else 'not a Linux guest'
    kernel = subprocess.run(['dmesg', '--ctime', '--level=err,warn'], capture_output=True,
                            text=True, timeout=10).stdout[-1500:] if os.name == 'posix' else ''
    return {'marker': marker, 'draft_directory': str(draft_dir), 'draft_entries': entries,
            'intent': intent_row, 'intent_comparison': comparison, 'owner': owner_row,
            'filesystem': filesystem, 'kernel': kernel}


if __name__ == '__main__':
    print('M523 DRAFT FORENSICS: ' + json.dumps(inspect(Path(sys.argv[1]))))
