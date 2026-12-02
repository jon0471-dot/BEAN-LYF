#!/usr/bin/env python3
"""Create and validate the exact-commit, credential-free guest source handoff."""
from __future__ import annotations
import argparse
import hashlib
import io
import json
import os
from pathlib import Path
import re
import subprocess
import tarfile

MAX_BYTES = 32 * 1024 * 1024
REQUIRED = {'BEAN-LYF/pyproject.toml', 'BEAN-LYF/bean_ai/__init__.py',
            'BEAN-LYF/app/project.godot', 'BEAN-LYF/tests/m523_vm_guest.py',
            'BEAN-LYF/app/tests/m523_recovery_matrix.gd'}


def sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open('rb') as f:
        for block in iter(lambda: f.read(1 << 20), b''):
            h.update(block)
    return h.hexdigest()


def validate(path: Path, expected: str) -> None:
    if not re.fullmatch(r'[0-9a-f]{64}', expected) or not path.is_file() or path.stat().st_size > MAX_BYTES or sha256(path) != expected:
        raise ValueError('Source archive missing, oversized or SHA-256 mismatch')
    seen = set()
    with tarfile.open(path, 'r:gz') as tar:
        for member in tar:
            name = member.name.rstrip('/')
            parts = name.split('/')
            if (name in seen or parts[0] != 'BEAN-LYF' or any(x in ('', '.', '..', '.git') for x in parts)
                    or not (member.isfile() or member.isdir()) or member.size > MAX_BYTES):
                raise ValueError('Unsafe or duplicate source archive entry')
            seen.add(name)
    if not REQUIRED <= seen:
        raise ValueError('Source archive missing required tracked files')


def create(repo: Path, commit: str, output: Path) -> str:
    if not re.fullmatch(r'[0-9a-f]{40}', commit):
        raise ValueError('Invalid triggering commit')
    head = subprocess.run(['git', '-C', str(repo), 'rev-parse', 'HEAD'], check=True, capture_output=True, text=True).stdout.strip()
    if head != commit:
        raise ValueError('Host checkout does not match triggering commit')
    if output.exists():
        raise ValueError('Refusing to overwrite archive')
    output.parent.mkdir(parents=True, exist_ok=True)
    descriptor = os.open(output, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
    try:
        with os.fdopen(descriptor, 'wb') as stream:
            subprocess.run(['git', '-C', str(repo), 'archive', '--format=tar.gz', '--prefix=BEAN-LYF/', commit],
                           stdout=stream, check=True)
        result = sha256(output)
        validate(output, result)
        return result
    except BaseException:
        output.unlink(missing_ok=True)
        raise


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--repo', type=Path, required=True)
    p.add_argument('--commit', required=True)
    p.add_argument('--output', type=Path, required=True)
    p.add_argument('--manifest', type=Path, required=True)
    a = p.parse_args()
    root = Path(os.environ.get('RUNNER_TEMP', '/nonexistent')).resolve()
    if not root.is_dir() or not a.output.resolve().is_relative_to(root) or not a.manifest.resolve().is_relative_to(root):
        p.error('Archive and manifest must be in RUNNER_TEMP')
    result = create(a.repo, a.commit, a.output)
    a.manifest.write_text(json.dumps({'commit': a.commit, 'source_sha256': result, 'size': a.output.stat().st_size}) + '\n')
    a.manifest.chmod(0o600)
    print('Verified tracked source archive SHA-256: ' + result + ', bytes: ' + str(a.output.stat().st_size))


if __name__ == '__main__':
    main()
