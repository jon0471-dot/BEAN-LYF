#!/usr/bin/env python3
"""Read-only hosted-runner QEMU/DM inventory; optional test-only loop activation.

Never supplies a host block device to losetup or dmsetup. This probe does not
boot a guest, model power loss or validate application storage durability.
"""
from __future__ import annotations
import argparse
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import uuid


def call(*args: str, timeout: int = 20) -> subprocess.CompletedProcess[str]:
    return subprocess.run(args, capture_output=True, text=True, timeout=timeout)


def inventory() -> dict:
    programs = {name: shutil.which(name) for name in (
        'qemu-system-x86_64', 'qemu-img', 'dmsetup', 'losetup', 'lsblk')}
    report: dict = {'programs': programs, 'qemu_tcg': 'UNTESTED',
                    'loop_dm_flakey': 'UNTESTED', 'guest_boot': 'UNTESTED',
                    'physical_power_loss': 'UNTESTED'}
    if programs['qemu-system-x86_64']:
        version = call('qemu-system-x86_64', '--version')
        report['qemu_version'] = version.stdout.splitlines()[0] if version.returncode == 0 else version.stderr
        accelerators = call('qemu-system-x86_64', '-accel', 'help')
        if accelerators.returncode == 0 and 'tcg' in accelerators.stdout.split():
            try:
                subprocess.run(['qemu-system-x86_64', '-machine', 'none', '-accel', 'tcg',
                                '-nodefaults', '-display', 'none', '-serial', 'none',
                                '-monitor', 'none', '-nographic'], capture_output=True,
                               timeout=4, check=False)
                report['qemu_tcg'] = 'UNTESTED: emulator exited early; no guest booted'
            except subprocess.TimeoutExpired:
                report['qemu_tcg'] = 'INITIALIZED: no guest CPU or OS boot verified'
        else:
            report['qemu_tcg'] = 'BLOCKED: TCG accelerator unavailable'
    if programs['dmsetup']:
        result = call('dmsetup', 'targets')
        report['dm_flakey_target'] = 'available' if result.returncode == 0 and 'flakey' in result.stdout else 'unavailable or permission denied'
    return report


def activate_disposable_loop(scratch: Path) -> dict:
    if getattr(os, 'geteuid', lambda: -1)() != 0 or not os.environ.get('GITHUB_ACTIONS'):
        raise RuntimeError('Disposable loop activation requires root on an approved Actions runner')
    root = Path(os.environ.get('RUNNER_TEMP', '')).resolve()
    if not root.is_dir() or root == Path('/') or not scratch.resolve().is_relative_to(root):
        raise RuntimeError('Scratch must be under the hosted runner temporary directory')
    if not all(shutil.which(x) for x in ('losetup', 'dmsetup')):
        return {'result': 'BLOCKED: losetup or dmsetup missing'}
    with tempfile.TemporaryDirectory(prefix='m523-only-disposable-', dir=scratch) as temporary:
        image = Path(temporary) / 'isolated-loop.raw'
        # Exclusive new sparse regular file. Never accept a caller-supplied device.
        with image.open('xb') as file:
            file.truncate(16 * 1024 * 1024)
        loop = ''
        mapping = 'm523_disposable_' + uuid.uuid4().hex[:16]
        try:
            attached = call('losetup', '--find', '--show', str(image))
            if attached.returncode:
                return {'result': 'BLOCKED: loop allocation denied', 'error': attached.stderr.strip()[:300]}
            loop = attached.stdout.strip()
            if not loop.startswith('/dev/loop'):
                raise RuntimeError('Unexpected loop device; refuse mapping')
            backing = call('losetup', '--noheadings', '--output', 'BACK-FILE', loop)
            if backing.returncode or str(image) not in backing.stdout:
                raise RuntimeError('Loop backing file is not the newly created disposable image')
            targets = call('dmsetup', 'targets')
            if targets.returncode or 'flakey' not in targets.stdout:
                return {'result': 'BLOCKED: dm-flakey target unavailable or denied', 'detail': targets.stderr.strip()[:300]}
            sectors = image.stat().st_size // 512
            table = f'0 {sectors} flakey {loop} 0 1 1 drop_writes'
            created = call('dmsetup', 'create', mapping, '--table', table)
            if created.returncode:
                return {'result': 'BLOCKED: cannot activate disposable dm-flakey mapping', 'detail': created.stderr.strip()[:300]}
            info = call('dmsetup', 'table', mapping)
            if info.returncode or loop not in info.stdout or 'flakey' not in info.stdout:
                raise RuntimeError('Mapping was created but cannot be verified')
            return {'result': 'AVAILABLE: disposable loop and dm-flakey activation only; no write-loss trial',
                    'table': info.stdout.strip(), 'image_bytes': image.stat().st_size,
                    'scope': 'new temporary regular file, not runner root device'}
        finally:
            if call('dmsetup', 'info', mapping).returncode == 0:
                removed = call('dmsetup', 'remove', '--retry', mapping)
                if removed.returncode:
                    raise RuntimeError('Disposable mapping cleanup failed; inspect runner before reuse')
            if loop:
                detached = call('losetup', '--detach', loop)
                if detached.returncode:
                    raise RuntimeError('Disposable loop cleanup failed; inspect runner before reuse')


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--activate-disposable-loop', action='store_true')
    parser.add_argument('--scratch', type=Path)
    parser.add_argument('--evidence', type=Path)
    args = parser.parse_args()
    report = inventory()
    if args.activate_disposable_loop:
        if not args.scratch:
            parser.error('--scratch is required for optional activation')
        report['loop_dm_flakey'] = activate_disposable_loop(args.scratch)
    if args.evidence:
        args.evidence.parent.mkdir(parents=True, exist_ok=True)
        args.evidence.write_text(json.dumps(report, indent=2) + '\n')
    print(json.dumps(report, indent=2))
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
