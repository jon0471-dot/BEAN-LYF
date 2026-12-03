#!/usr/bin/env python3
"""Read-only synthetic approval-intent evidence, before/after disposable VM crash.

Never fsync, repair, parse as a prerequisite, or modify the source directory.
Raw bytes are bounded and returned only to the private hosted evidence directory.
"""
from __future__ import annotations
import base64
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys

MAX_FILE = 1048576
MAX_LIST = 40
DRAFT = 'b9131b19-5e2b-4b90-82b8-54ca314c61fa'


def inspection(store: Path) -> dict:
    root = store.resolve()
    if root != Path('/var/tmp/m523_vm_intent_persisted'):
        raise ValueError('Only the isolated first-checkpoint guest fixture may be inspected')
    dirs = sorted(x for x in root.rglob('operations') if x.is_dir())
    if len(dirs) != 1:
        return {'error': 'Expected exactly one approval operations directory', 'count': len(dirs)}
    directory = dirs[0]
    entries = sorted(directory.iterdir(), key=lambda p: p.name)[:MAX_LIST]
    result = {'directory': str(directory), 'directory_entries': [x.name for x in entries],
              'filesystem': subprocess.run(['findmnt', '-n', '--target', str(directory), '-o', 'SOURCE,FSTYPE,OPTIONS'],
                                          capture_output=True, text=True, timeout=10).stdout.strip(),
              'kernel': subprocess.run(['dmesg', '--ctime', '--level=err,warn'], capture_output=True,
                                       text=True, timeout=10).stdout[-1500:]}
    claim = directory / f'{DRAFT}_{1:020d}.claim'
    result['claim_entries'] = sorted(x.name for x in claim.iterdir())[:MAX_LIST] if claim.is_dir() else []
    owner = claim / 'owner.json'
    result['claim_owner'] = {'exists': owner.exists()}
    if owner.is_file() and owner.stat().st_size <= 8192:
        raw = owner.read_bytes()  # no tokens/raw claim metadata exported
        result['claim_owner'].update(size=len(raw), sha256=hashlib.sha256(raw).hexdigest())
        try:
            parsed = json.loads(raw)
            result['claim_owner'].update(valid=isinstance(parsed, dict),
                                          pid=parsed.get('pid') if isinstance(parsed, dict) else None,
                                          start_ticks=parsed.get('process_start_ticks') if isinstance(parsed, dict) else None,
                                          has_ownership_token=bool(parsed.get('ownership_token')) if isinstance(parsed, dict) else False)
        except (ValueError, UnicodeDecodeError):
            result['claim_owner']['valid'] = False
    for suffix in ('.json', '.json.tmp'):
        path = directory / f'{DRAFT}_{1:020d}{suffix}'
        entry = {'path': str(path), 'exists': path.exists()}
        if path.exists():
            stat = path.stat()
            entry.update(size=stat.st_size, mtime_ns=stat.st_mtime_ns, mode=oct(stat.st_mode & 0o777),
                         inode=stat.st_ino, blocks=stat.st_blocks)
            if stat.st_size <= MAX_FILE:
                data = path.read_bytes()  # no flush, no sync, no write
                entry['sha256'] = hashlib.sha256(data).hexdigest()
                entry['raw_base64'] = base64.b64encode(data).decode('ascii')
                try:
                    obj = json.loads(data)
                    entry['json'] = {'valid': isinstance(obj, dict),
                                     'operation_id': obj.get('operation_id') if isinstance(obj, dict) else None,
                                     'creature_id': obj.get('creature_id') if isinstance(obj, dict) else None,
                                     'event_id': obj.get('outbox_event_id') if isinstance(obj, dict) else None,
                                     'state': obj.get('state') if isinstance(obj, dict) else None}
                except (ValueError, UnicodeDecodeError) as exc:
                    entry['json'] = {'valid': False, 'error_type': type(exc).__name__}
            else:
                entry['error'] = 'oversized evidence; no raw read'
        result[suffix] = entry
    return result


if __name__ == '__main__':
    print('M523 INTENT FORENSICS: ' + json.dumps(inspection(Path(sys.argv[1]))))
