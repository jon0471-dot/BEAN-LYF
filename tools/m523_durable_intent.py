#!/usr/bin/env python3
"""Fail-closed approval-intent publication on a local filesystem.

Invoked by Godot after closing a unique same-directory temporary file. The
file AND directory must be synced before reporting success on POSIX. Windows
uses _commit/FlushFileBuffers plus MoveFileExW WRITE_THROUGH, but no equivalent
parent-directory fsync guarantee is asserted for Windows. Never remove an
incomplete, conflicting, or otherwise damaged file.
"""
from __future__ import annotations
import argparse
import ctypes
import hashlib
import json
import os
from pathlib import Path
import re
import stat
import sys

MAX_BYTES = 1048576
KEY = re.compile(r'([0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})_(\d{20})\.json')
UUID = re.compile(r'[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}')


class RepairRequired(ValueError):
    """Preserve all bytes; a human must inspect the conflicting evidence."""


def _checked(path: Path, key: re.Match[str], operation: str) -> bytes:
    try:
        info = path.lstat()
        if not stat.S_ISREG(info.st_mode) or info.st_size == 0 or info.st_size > MAX_BYTES:
            raise RepairRequired('missing, non-regular, empty, or oversized intent')
        data = path.read_bytes()
        obj = json.loads(data)
        if (not isinstance(obj, dict) or obj.get('schema') != 1 or
                obj.get('draft_id') != key.group(1) or
                obj.get('draft_revision') != int(key.group(2)) or
                obj.get('operation_id') != operation or
                not UUID.fullmatch(str(obj.get('creature_id', ''))) or
                not UUID.fullmatch(str(obj.get('outbox_event_id', ''))) or
                not isinstance(obj.get('blueprint_json'), str) or
                not isinstance(obj.get('plan_json'), str) or
                hashlib.sha256(obj['blueprint_json'].encode()).hexdigest() != obj.get('blueprint_sha256') or
                hashlib.sha256(obj['plan_json'].encode()).hexdigest() != obj.get('plan_sha256')):
            raise RepairRequired('invalid intent schema, identity, or payload digest')
        return data
    except (OSError, UnicodeError, json.JSONDecodeError, KeyError, TypeError) as exc:
        raise RepairRequired('intent cannot be read or parsed') from exc


def _boundary(name: str, fault: str) -> None:
    if fault == name:
        raise RuntimeError('simulated interruption at ' + name)


def _promote(source: Path, target: Path) -> None:
    if os.name != 'nt':
        os.replace(source, target)
        return
    # Python's os.replace() on Windows omits MOVEFILE_WRITE_THROUGH. Request
    # it explicitly; this is NOT an assertion of durable parent directories.
    kernel32 = ctypes.WinDLL('kernel32', use_last_error=True)
    fn = kernel32.MoveFileExW
    fn.argtypes = (ctypes.c_wchar_p, ctypes.c_wchar_p, ctypes.c_uint32)
    fn.restype = ctypes.c_int
    if not fn(str(source), str(target), 0x1 | 0x8):  # REPLACE_EXISTING | WRITE_THROUGH
        raise OSError(ctypes.get_last_error(), 'MoveFileExW failed')


def sync_directories(directory: Path) -> None:
    if os.name == 'nt':
        return  # Windows directory durability not established; no claim made.
    while True:
        fd = os.open(directory, os.O_RDONLY | getattr(os, 'O_DIRECTORY', 0))
        try:
            os.fsync(fd)
        finally:
            os.close(fd)
        if directory == directory.parent:
            return
        directory = directory.parent


def sync_claim_owner(path: Path) -> None:
    """Verify and persist owner evidence before publishing a claim directory."""
    info = path.lstat()
    if not stat.S_ISREG(info.st_mode) or info.st_size <= 0 or info.st_size > 8192:
        raise RepairRequired('claim owner is empty, non-regular, or oversized')
    before = path.read_bytes()
    try:
        owner = json.loads(before)
    except (ValueError, UnicodeError) as exc:
        raise RepairRequired('claim owner metadata is invalid; preserve for repair') from exc
    if (not isinstance(owner, dict) or not isinstance(owner.get('pid'), int)
            or owner['pid'] <= 0 or not owner.get('process_start_ticks')
            or not UUID.fullmatch(str(owner.get('ownership_token', '')))):
        raise RepairRequired('claim owner identity is invalid; preserve for repair')
    fd = os.open(path, os.O_RDWR | getattr(os, 'O_NOFOLLOW', 0))
    try:
        os.fsync(fd)
    finally:
        os.close(fd)
    sync_directories(path.parent)
    if path.read_bytes() != before:
        raise RepairRequired('claim owner changed during sync; preserve for repair')


def publish(temporary: Path, destination: Path, expected_sha256: str,
            operation: str, *, fault: str = '') -> None:
    """Install either a complete new JSON or leave the previous file untouched.

    `fault` is only for in-process deterministic tests; the production CLI
    never enables it. No exception cleans or repairs any original evidence.
    """
    if (temporary.parent != destination.parent or not KEY.fullmatch(destination.name)
            or not temporary.name.startswith(destination.name + '.tmp.')
            or not UUID.fullmatch(operation) or not re.fullmatch('[0-9a-f]{64}', expected_sha256)):
        raise RepairRequired('invalid paths, identity, or digest')
    key = KEY.fullmatch(destination.name)
    assert key is not None
    if destination.exists() or destination.is_symlink():
        _checked(destination, key, operation)  # never overwrite a damaged or different operation
    payload = _checked(temporary, key, operation)
    if hashlib.sha256(payload).hexdigest() != expected_sha256:
        raise RepairRequired('temporary file differs from expected Godot bytes')
    _boundary('before_file_sync', fault)
    fd = os.open(temporary, os.O_RDWR | getattr(os, 'O_NOFOLLOW', 0))
    try:
        if os.fstat(fd).st_ino != temporary.stat().st_ino:
            raise RepairRequired('temporary file changed during validation')
        os.fsync(fd)  # POSIX fsync; on Windows CRT _commit calls FlushFileBuffers.
    finally:
        os.close(fd)
    _boundary('before_rename', fault)
    # Recheck the authoritative file immediately before promotion; claim
    # acquisition is the cross-process lock and identity is still checked here.
    if destination.exists() or destination.is_symlink():
        _checked(destination, key, operation)
    _promote(temporary, destination)
    _boundary('before_directory_sync', fault)
    sync_directories(destination.parent)
    # Windows has no portable directory fsync. Do not label its observed
    # success equivalent to POSIX OS-crash/power-loss durability.
    _boundary('before_verification', fault)
    if _checked(destination, key, operation) != payload:
        raise RepairRequired('installed intent differs from verified temporary bytes')


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('temporary', type=Path, nargs='?')
    parser.add_argument('destination', type=Path, nargs='?')
    parser.add_argument('sha256', nargs='?')
    parser.add_argument('operation_id', nargs='?')
    parser.add_argument('--sync-owner', type=Path)
    parser.add_argument('--sync-directory', type=Path)
    args = parser.parse_args()
    try:
        if args.sync_owner and not args.sync_directory and not args.destination and not args.sha256 and not args.operation_id:
            sync_claim_owner(args.sync_owner)
        elif args.sync_directory and not args.sync_owner and not args.destination and not args.sha256 and not args.operation_id:
            sync_directories(args.sync_directory)
        elif args.temporary and args.destination and args.sha256 and args.operation_id and not args.sync_owner and not args.sync_directory:
            publish(args.temporary, args.destination, args.sha256, args.operation_id)
        else:
            raise RepairRequired('invalid durability helper invocation')
    except (OSError, ValueError) as exc:
        print('Approval intent publication requires repair: ' + str(exc), file=sys.stderr)
        return 2
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
