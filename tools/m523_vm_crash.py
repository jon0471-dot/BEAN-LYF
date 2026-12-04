#!/usr/bin/env python3
"""Opt-in disposable QEMU whole-guest crash controller; never powers off host.

Requires a PREPROVISIONED qcow2 Linux guest with SSH, the checkout and Godot.
The base image is read-only to this harness: each case gets a new qcow2 overlay.
No VM or suitable image was present in the development sandbox; this controller
must not be reported as executed until a complete evidence JSON is produced.
"""
from __future__ import annotations
import argparse
import hashlib
import json
import os
from pathlib import Path
import shlex
import shutil
import socket
import subprocess
import sys
import tempfile
import time

STAGES = ('intent_persisted', 'typed_archive', 'catalog_index', 'target_habitat',
          'life_profile', 'old_habitat_detached', 'outbox_enqueued',
          'outbox_acknowledged', 'studio_draft_link')


def preflight() -> dict:
    devices = ('/dev/kvm', '/dev/mapper/control', '/dev/loop-control')
    commands = ('qemu-system-x86_64', 'qemu-img', 'ssh', 'dmsetup', 'losetup')
    found = {name: shutil.which(name) for name in commands}
    access = {path: {'exists': Path(path).exists(), 'user_read_write': os.access(path, os.R_OK | os.W_OK)}
              for path in devices}
    return {'commands': found, 'devices': access,
            'vm_capable': bool(found['qemu-system-x86_64'] and found['qemu-img'] and found['ssh']),
            'vm_guest_image_provided': False,
            'storage_fault_capable': bool(found['dmsetup'] and access['/dev/mapper/control']['user_read_write']),
            'physical_power_loss_control_provided': False,
            'note': 'No host shutdown; VM and storage fault testing require separate disposable provisioning.'}


def fingerprint(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open('rb') as source:
        for block in iter(lambda: source.read(1 << 20), b''):
            digest.update(block)
    return digest.hexdigest()


def wait_ssh(ssh: list[str], vm: subprocess.Popen, timeout: int = 240) -> None:
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if vm.poll() is not None:
            raise RuntimeError('Disposable VM exited before SSH became ready')
        try:
            result = subprocess.run(ssh + ['true'], capture_output=True, timeout=18)
            if result.returncode == 0:
                return
        except subprocess.TimeoutExpired:
            pass  # TCG SSH handshake may be transiently slow; respect total deadline.
        time.sleep(2)
    raise TimeoutError('Guest SSH never became ready')


def guest_command(repo: str, phase: str, stage: str, store: str, godot: str) -> str:
    args = ['python3', 'tests/m523_vm_guest.py', phase, '--checkpoint', stage,
            '--store', store, '--godot', godot]
    return 'cd ' + shlex.quote(repo) + ' && ' + shlex.join(args)


def source_manifest_matches(text: str, commit: str, source_sha256: str) -> bool:
    try:
        value = json.loads(text)
    except (ValueError, TypeError):
        return False
    return value == {'commit': commit, 'source_sha256': source_sha256}


def inspect_intent(ssh: list[str], repo: str, store: str, evidence: Path, boot: int) -> dict:
    """Copy bounded read-only guest evidence to runner temp; never print raw bytes."""
    cmd = 'cd ' + shlex.quote(repo) + ' && python3 tests/m523_intent_forensics.py ' + shlex.quote(store)
    output = subprocess.run(ssh + [cmd], capture_output=True, text=True, timeout=90)
    if output.returncode or 'M523 INTENT FORENSICS: ' not in output.stdout:
        raise RuntimeError('Read-only intent inspection failed: ' + output.stderr[-500:])
    row = json.loads(output.stdout.split('M523 INTENT FORENSICS: ', 1)[1].splitlines()[0])
    evidence.mkdir(parents=True, exist_ok=True)
    raw = evidence / ('intent-boot-' + str(boot) + '.json')
    raw.write_text(json.dumps(row, indent=2) + '\n')
    raw.chmod(0o600)
    summary = {k: ({item: value for item, value in v.items() if item != 'raw_base64'}
                   if k in ('.json', '.json.tmp') else v) for k, v in row.items() if k != 'kernel'}
    (evidence / ('intent-boot-' + str(boot) + '-summary.json')).write_text(json.dumps(summary, indent=2) + '\n')
    compact = {key: {'exists': summary[key].get('exists'), 'size': summary[key].get('size'),
                     'sha256': summary[key].get('sha256'), 'json': summary[key].get('json'),
                     'mtime_ns': summary[key].get('mtime_ns'), 'blocks': summary[key].get('blocks')}
               for key in ('.json', '.json.tmp') if key in summary}
    compact['directory'] = summary.get('directory')
    compact['entries'] = summary.get('directory_entries')
    compact['claim_entries'] = summary.get('claim_entries')
    compact['claim_owner'] = summary.get('claim_owner')
    compact['filesystem'] = summary.get('filesystem')
    print('::notice title=M523 intent forensics boot ' + str(boot) + '::' +
          json.dumps(compact).replace('%', '%25').replace('\n', '%0A'), flush=True)
    return summary


def inspect_draft(ssh: list[str], repo: str, store: str, evidence: Path, boot: int) -> dict:
    """Read-only, bounded guest capture; no raw draft text or tokens in logs."""
    cmd = 'cd ' + shlex.quote(repo) + ' && python3 tests/m523_draft_forensics.py ' + shlex.quote(store)
    output = subprocess.run(ssh + [cmd], capture_output=True, text=True, timeout=90)
    if output.returncode or 'M523 DRAFT FORENSICS: ' not in output.stdout:
        raise RuntimeError('Read-only draft inspection failed: ' + output.stderr[-500:])
    row = json.loads(output.stdout.split('M523 DRAFT FORENSICS: ', 1)[1].splitlines()[0])
    evidence.mkdir(parents=True, exist_ok=True)
    raw = evidence / ('draft-boot-' + str(boot) + '.json')
    raw.write_text(json.dumps(row, indent=2) + '\n')
    raw.chmod(0o600)
    summary = {'marker': row['marker'], 'draft_directory': row['draft_directory'],
               'files': [{'path': item['path'], 'type': item['type'], 'size': item['size'],
                          'sha256': item.get('sha256'), 'inode': item['inode'],
                          'mode': item.get('mode'), 'blocks': item['blocks'], 'mtime_ns': item['mtime_ns'],
                          'json': {key: value for key, value in item.get('json', {}).items()
                                   if key != 'prompt'}} for item in row['draft_entries']],
               'intent_comparison': row['intent_comparison'], 'owner': row['owner'],
               'filesystem': row['filesystem']}
    (evidence / ('draft-boot-' + str(boot) + '-summary.json')).write_text(json.dumps(summary, indent=2) + '\n')
    print('::notice title=Read-only draft boot ' + str(boot) + '::' +
          json.dumps(summary).replace('%', '%25').replace('\n', '%0A')[:9000], flush=True)
    return summary


def inspect_claims(ssh: list[str], repo: str, store: str, godot: str, evidence: Path, boot: int) -> dict:
    """Pure read-only journal.list_pending() probe; no Main or recovery."""
    marker = store + '/owner-checkpoint.json'
    script = ('cd ' + shlex.quote(repo) + ' && env HOME=' + shlex.quote(store) +
              ' XDG_DATA_HOME=' + shlex.quote(store + '/data') +
              ' XDG_CONFIG_HOME=' + shlex.quote(store + '/data') +
              ' XDG_CACHE_HOME=' + shlex.quote(store + '/data') +
              ' GODOT_SILENCE_ROOT_WARNING=1 M523_FORENSIC_MARKER=' + shlex.quote(marker) +
              ' ' + shlex.quote(godot) + ' --headless --path app --script res://tests/m523_readonly_claim_probe.gd')
    output = subprocess.run(ssh + [script], capture_output=True, text=True, timeout=90)
    if output.returncode or 'M523 READONLY CLAIM PROBE: ' not in output.stdout:
        raise RuntimeError('Read-only claim probe failed: ' + (output.stdout + output.stderr)[-500:])
    row = json.loads(output.stdout.split('M523 READONLY CLAIM PROBE: ', 1)[1].splitlines()[0])
    evidence.mkdir(parents=True, exist_ok=True)
    target = evidence / ('claim-boot-' + str(boot) + '.json')
    target.write_text(json.dumps(row, indent=2) + '\n')
    target.chmod(0o600)
    print('::notice title=Read-only claim boot ' + str(boot) + '::' +
          json.dumps(row).replace('%', '%25')[:7000], flush=True)
    return row


def run_case(args: argparse.Namespace, stage: str, base_hash: str) -> dict:
    # Keep overlays outside the checkout and never modify the supplied base.
    scratch = Path(args.scratch).resolve()
    scratch.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='m523-disposable-vm-', dir=scratch) as temporary:
        overlay = Path(temporary) / 'guest-overlay.qcow2'
        subprocess.run(['qemu-img', 'create', '-f', 'qcow2', '-F', 'qcow2',
                        '-b', str(args.base.resolve()), str(overlay)], check=True,
                       capture_output=True, text=True)
        with socket.socket() as listener:
            listener.bind(('127.0.0.1', 0))
            port = listener.getsockname()[1]
        vm_command = ['qemu-system-x86_64', '-m', str(args.ram_mb), '-smp', '2',
                      '-accel', 'tcg', '-cpu', 'max', '-nographic', '-no-reboot',
                      '-drive', 'file=' + str(overlay) + ',if=virtio,format=qcow2',
                      '-nic', f'user,hostfwd=tcp:127.0.0.1:{port}-:22']
        ssh = ['ssh', '-p', str(port), '-o', 'BatchMode=yes', '-o', 'ConnectTimeout=4',
               '-o', 'StrictHostKeyChecking=yes', '-o', 'HostKeyAlias=bean-m523-disposable',
               '-o', 'UserKnownHostsFile=' + str(args.known_hosts),
               *(['-i', str(args.ssh_key)] if args.ssh_key else []),
               args.ssh_user + '@127.0.0.1']
        store = '/var/tmp/m523_vm_' + stage  # must be on guest persistent overlay
        hold = guest_command(args.guest_repo, 'hold', stage, store, args.guest_godot)
        if args.draft_forensics:
            hold = 'M523_DRAFT_FORENSICS=1 ' + hold
        recovery = guest_command(args.guest_repo, 'recover', stage, store, args.guest_godot)
        attempts = []
        forensic_dir = args.evidence.parent / ('m52351-intent-forensics-' + args.evidence.stem)
        try:
            for boot in range(2):
                with (Path(temporary) / ('qemu-' + str(boot) + '.log')).open('wb') as log:
                    vm = subprocess.Popen(vm_command, stdout=log, stderr=subprocess.STDOUT)
                    try:
                        wait_ssh(ssh, vm)
                        version = subprocess.run(ssh + ['cat ' + shlex.quote(args.guest_repo + '/.m523-source-manifest.json')],
                                                 capture_output=True, text=True, timeout=20)
                        if version.returncode or not source_manifest_matches(version.stdout, args.expected_commit, args.source_sha256):
                            raise RuntimeError('Guest source manifest does not match triggering commit and archive SHA-256')
                        if boot == 1 and args.intent_forensics:
                            inspect_intent(ssh, args.guest_repo, store, forensic_dir, boot)
                            if args.draft_forensics:
                                inspect_draft(ssh, args.guest_repo, store, forensic_dir, boot)
                                inspect_claims(ssh, args.guest_repo, store, args.guest_godot, forensic_dir, boot)
                        if boot == 0:
                            owner = subprocess.Popen(ssh + [hold], stdout=subprocess.PIPE,
                                                     stderr=subprocess.PIPE, text=True)
                            try:
                                deadline = time.monotonic() + 300
                                marker = None
                                while time.monotonic() < deadline and owner.poll() is None:
                                    try:
                                        probe = subprocess.run(ssh + ['cat ' + shlex.quote(store + '/owner-checkpoint.json')],
                                                               capture_output=True, text=True, timeout=20)
                                        if probe.returncode == 0:
                                            marker = json.loads(probe.stdout)
                                            break
                                    except subprocess.TimeoutExpired:
                                        pass
                                    time.sleep(.2)
                                if marker is None or owner.poll() is not None or marker.get('checkpoint') != stage:
                                    if owner.poll() is None:
                                        owner.kill()
                                    output, error = owner.communicate(timeout=15)
                                    raise RuntimeError('Live guest owner checkpoint not established: ' +
                                                       (output + error)[-1000:])
                                # The diagnostic marker itself must survive the VM crash;
                                # fsync ONLY its file and directory, not the app's data.
                                # A global sync would change the actual crash boundary.
                                persist = subprocess.run(ssh + ["python3 -c " + shlex.quote(
                                    "import os; p=" + repr(store + '/owner-checkpoint.json') +
                                    "; f=os.open(p,os.O_RDONLY); os.fsync(f); os.close(f); " +
                                    "d=os.open(os.path.dirname(p),os.O_RDONLY); os.fsync(d); os.close(d)")],
                                    capture_output=True, text=True, timeout=30)
                                if persist.returncode or owner.poll() is not None:
                                    raise RuntimeError('Checkpoint marker could not be fsynced while owner was live')
                                if args.intent_forensics:
                                    pre = inspect_intent(ssh, args.guest_repo, store, forensic_dir, boot)
                                    if not pre.get('.json', {}).get('json', {}).get('valid'):
                                        raise RuntimeError('Pre-crash intent was not complete JSON')
                                    if pre['.json']['json']['operation_id'] != marker['operation_id']:
                                        raise RuntimeError('Pre-crash operation identity differed from checkpoint')
                                    if args.draft_forensics:
                                        draft = inspect_draft(ssh, args.guest_repo, store, forensic_dir, boot)
                                        if draft['intent_comparison'].get('operation_id') != marker['operation_id']:
                                            raise RuntimeError('Pre-crash draft comparison operation identity differed')
                                        inspect_claims(ssh, args.guest_repo, store, args.guest_godot, forensic_dir, boot)
                                marker_sha256 = hashlib.sha256(json.dumps(marker, sort_keys=True).encode()).hexdigest()
                                # Only the QEMU child launched above is killed; never the host.
                                vm.kill()
                                code = vm.wait(timeout=30)
                                if code != -9:
                                    raise RuntimeError('VM did not exit after SIGKILL')
                                attempts.append({'boot': 0, 'mechanism': 'SIGKILL of isolated QEMU VM process',
                                                 'vm_exit': code, 'qemu_pid': vm.pid, 'checkpoint': marker,
                                                 'checkpoint_sha256': marker_sha256, 'overlay_path': str(overlay)})
                            finally:
                                if owner.poll() is None:
                                    owner.kill()
                                owner.communicate(timeout=10)
                        else:
                            if args.forensic_only:
                                attempts.append({'boot': 1, 'inspection': 'read-only; reconciliation not attempted'})
                                continue
                            result = subprocess.run(ssh + [recovery], capture_output=True, text=True, timeout=360)
                            if args.intent_forensics:
                                trace_cmd = 'cat ' + shlex.quote(store + '/ack-trace.json')
                                trace = subprocess.run(ssh + [trace_cmd], capture_output=True, text=True, timeout=25)
                                if trace.returncode == 0:
                                    try:
                                        evidence = json.loads(trace.stdout)
                                        forensic_dir.mkdir(parents=True, exist_ok=True)
                                        target = forensic_dir / 'ack-trace.json'
                                        target.write_text(json.dumps(evidence, indent=2) + '\n')
                                        target.chmod(0o600)
                                        print('::notice title=M523 guest ack trace::' + json.dumps({
                                            'checkpoint': evidence.get('checkpoint'),
                                            'attempts': evidence.get('attempts', [])
                                        }).replace('%', '%25')[:8000], flush=True)
                                    except ValueError:
                                        raise RuntimeError('Guest acknowledgement evidence was not valid JSON')
                            if result.returncode or 'M523 VM RECOVERED: ' not in result.stdout:
                                raise RuntimeError('Guest recovery failed: ' + result.stdout[-1600:] + result.stderr[-1600:])
                            row = json.loads(result.stdout.split('M523 VM RECOVERED: ', 1)[1].splitlines()[0])
                            if row['pre_crash'] != attempts[0]['checkpoint'] or len(row['restarts']) != 2:
                                raise RuntimeError('Recovered operation/marker mismatch')
                            attempts.append({'boot': 1, 'recovery': row})
                    finally:
                        if vm.poll() is None:
                            vm.terminate()  # disposable VM only, never the host OS
                            try:
                                vm.wait(timeout=15)
                            except subprocess.TimeoutExpired:
                                vm.kill()
                                vm.wait(timeout=15)
        finally:
            # Small diagnostic metadata, never a full guest disk or credentials.
            diagnostics = args.evidence.parent / (args.evidence.stem + '-' + stage)
            diagnostics.mkdir(parents=True, exist_ok=True)
            for log in Path(temporary).glob('qemu-*.log'):
                with log.open('rb') as source:
                    source.seek(max(0, log.stat().st_size - 65536))
                    (diagnostics / log.name).write_bytes(source.read(65536))
            info = subprocess.run(['qemu-img', 'info', '--output=json', str(overlay)],
                                  capture_output=True, text=True, timeout=20)
            (diagnostics / 'overlay-info.json').write_text(info.stdout if info.returncode == 0 else
                                                          json.dumps({'error': info.stderr[-1000:]}))
        return {'stage': stage, 'vm': {'base_sha256': base_hash, 'overlay': 'fresh per case; discarded',
                'ram_mb': args.ram_mb, 'cpus': 2, 'acceleration': 'TCG', 'network': 'loopback SSH'},
                'attempts': attempts, 'model': 'whole_disposable_VM_crash_not_physical_power_loss',
                'result': 'forensic_only_not_reconciled' if args.forensic_only else 'passed'}


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('action', choices=('preflight', 'vm-run'))
    parser.add_argument('--base', type=Path, help='Preprovisioned disposable qcow2 guest; read only')
    parser.add_argument('--known-hosts', type=Path, help='Pinned SSH host key for preprovisioned guest')
    parser.add_argument('--ssh-user', default='')
    parser.add_argument('--ssh-key', type=Path, help='Disposable guest-only SSH identity, not GitHub credentials')
    parser.add_argument('--expected-commit', required=False, default='', help='Exact guest source manifest commit')
    parser.add_argument('--source-sha256', default='', help='Exact guest source archive SHA-256')
    parser.add_argument('--guest-repo', default='')
    parser.add_argument('--guest-godot', default='')
    parser.add_argument('--scratch', default=tempfile.gettempdir(), help='Overlay creation outside checkout')
    parser.add_argument('--evidence', type=Path)
    parser.add_argument('--ram-mb', type=int, default=2048)
    parser.add_argument('--stages', nargs='+', choices=STAGES, default=list(STAGES))
    parser.add_argument('--intent-forensics', action='store_true', help='Read-only first-stage evidence before QEMU kill and before reconciliation')
    parser.add_argument('--draft-forensics', action='store_true', help='Capture runtime-resolved draft; requires forensic-only intent inspection')
    parser.add_argument('--forensic-only', action='store_true', help='Do not reconcile after collecting the post-crash evidence')
    parser.add_argument('--ack-disposable-vm', default='', help='Must be I_CONFIRM_DISPOSABLE_VM')
    args = parser.parse_args()
    if args.action == 'preflight':
        print(json.dumps(preflight(), indent=2))
        return 0
    if args.forensic_only and not args.intent_forensics:
        parser.error('Forensic-only requires intent forensics')
    if args.draft_forensics and (not args.forensic_only or not args.intent_forensics or args.stages != ['intent_persisted']):
        parser.error('Draft forensics requires forensic-only first-stage intent inspection')
    if args.intent_forensics and args.stages != ['intent_persisted']:
        parser.error('Intent forensics must run only the first checkpoint')
    if args.ack_disposable_vm != 'I_CONFIRM_DISPOSABLE_VM':
        parser.error('Explicit disposable VM acknowledgement is required')
    if not preflight()['vm_capable']:
        parser.error('QEMU system emulator, qemu-img and SSH are required')
    if not args.base or not args.base.is_file() or not args.known_hosts or not args.known_hosts.is_file():
        parser.error('Existing qcow2 base image and pinned guest known-hosts file required')
    if args.ssh_key and not args.ssh_key.is_file():
        parser.error('Guest-only SSH identity file is missing')
    if not __import__('re').fullmatch(r'[0-9a-f]{40}', args.expected_commit) or not __import__('re').fullmatch(r'[0-9a-f]{64}', args.source_sha256):
        parser.error('Exact triggering commit and source archive digest required')
    if not args.evidence or not args.ssh_user or not args.guest_repo.startswith('/') or not args.guest_godot.startswith('/'):
        parser.error('Evidence path, SSH user and absolute guest repo/Godot paths required')
    if args.ram_mb < 1024 or args.ram_mb > 8192 or args.base.resolve() == args.evidence.resolve():
        parser.error('Unsafe VM memory budget or evidence path')
    image = subprocess.run(['qemu-img', 'info', '--output=json', str(args.base)],
                           check=True, capture_output=True, text=True)
    disk_info = json.loads(image.stdout)
    if disk_info.get('format') != 'qcow2' or disk_info.get('backing-filename'):
        parser.error('Only standalone qcow2 guest base images without backing chains are supported')
    base_hash = fingerprint(args.base)
    rows = []
    for stage in args.stages:
        rows.append(run_case(args, stage, base_hash))
        print('M523 VM ROW: ' + json.dumps(rows[-1]), flush=True)
        args.evidence.parent.mkdir(parents=True, exist_ok=True)
        args.evidence.write_text(json.dumps({'schema': 1, 'base_sha256': base_hash,
                                               'cases': rows, 'complete': not args.forensic_only and len(rows) == len(args.stages)}, indent=2) + '\n')
    print('M523 VM: ' + str(len(rows)) + (' read-only forensic transitions (not recovery passes)' if args.forensic_only else ' disposable whole-guest transitions passed'))
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
