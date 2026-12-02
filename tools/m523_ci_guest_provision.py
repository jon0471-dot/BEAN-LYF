#!/usr/bin/env python3
"""Provision a throwaway Ubuntu guest on an approved hosted Actions runner.

No host device, GitHub token, personal key or model enters the guest. The cloud
image and Godot archive must match their respective official checksum files.
The output qcow2 and SSH keys remain under RUNNER_TEMP and must never be uploaded.
"""
from __future__ import annotations
import argparse
import base64
import hashlib
import json
import os
from pathlib import Path
import re
import socket
import subprocess
import time
try:
    from m523_source_handoff import validate as validate_source  # direct CLI: tools/ on sys.path
except ModuleNotFoundError:
    from tools.m523_source_handoff import validate as validate_source  # unit-test import

IMAGE_URL = 'https://cloud-images.ubuntu.com/releases/noble/release-20260801/ubuntu-24.04-server-cloudimg-amd64.img'
IMAGE_SHA256 = '0533b0655c32e68b31d792ecd6ccfca95abdbc536c4446874fe0513bd4140ffe'
SUMS_URL = 'https://cloud-images.ubuntu.com/releases/noble/release-20260801/SHA256SUMS'
GODOT_URL = 'https://github.com/godotengine/godot/releases/download/4.7.2-stable/'
GODOT_FILE = 'Godot_v4.7.2-stable_linux.x86_64.zip'
GODOT_SHA256 = 'cadd3204e728a35d3f13adb7fd0d7902636b79f6b95c40c265eb73b6c35329e4'


def digest(path: Path) -> str:
    h = hashlib.sha256()
    with path.open('rb') as stream:
        for block in iter(lambda: stream.read(1 << 20), b''):
            h.update(block)
    return h.hexdigest()


def checksum_entry(text: str, filename: str) -> str:
    matches = [match.group(1).lower() for line in text.splitlines()
               if (match := re.fullmatch(r'([0-9a-fA-F]{64})\s+\*?(?:\./)?' + re.escape(filename), line.strip()))]
    if len(matches) != 1:
        raise ValueError('Official checksum file must contain exactly one entry for ' + filename)
    return matches[0]


def run(*cmd: str, timeout: int = 90) -> subprocess.CompletedProcess[str]:
    return subprocess.run(cmd, text=True, capture_output=True, check=True, timeout=timeout)


def guest_script(commit: str, source_sha256: str) -> str:
    assert re.fullmatch("[0-9a-f]{64}", source_sha256)
    assert re.fullmatch('[0-9a-f]{40}', commit)
    return '''#!/bin/bash
set -euo pipefail
exec > >(tee -a /var/log/bean-durability-prepare.log) 2>&1
trap 'echo M523_PREP_FAILED_LINE=$LINENO; touch /var/lib/bean-durability-failed' ERR
export DEBIAN_FRONTEND=noninteractive
mkdir -p /opt/bean
# Local NoCloud seed only: no private-repository network access or Git metadata.
echo '__SOURCE_SHA256__  /var/lib/bean-source.tar.gz' | sha256sum --check --strict
mkdir -p /home/bean/BEAN-LYF
tar -xzf /var/lib/bean-source.tar.gz -C /home/bean/BEAN-LYF --strip-components=1 --no-same-owner
for required in pyproject.toml bean_ai/__init__.py app/project.godot tests/m523_vm_guest.py app/tests/m523_recovery_matrix.gd; do
    test -f "/home/bean/BEAN-LYF/$required"
done
test ! -e /home/bean/BEAN-LYF/.git
printf '{"commit":"%s","source_sha256":"%s"}\n' __COMMIT__ __SOURCE_SHA256__ > /home/bean/BEAN-LYF/.m523-source-manifest.json
python3 - <<'PYMANIFEST'
import json
m=json.load(open('/home/bean/BEAN-LYF/.m523-source-manifest.json'))
assert m == {'commit': '__COMMIT__', 'source_sha256': '__SOURCE_SHA256__'}
PYMANIFEST
rm -f /var/lib/bean-source.tar.gz
python3 -m pip install --break-system-packages /home/bean/BEAN-LYF
df -h /
test "$(df --output=avail -B1 / | tail -1 | tr -d ' ')" -ge 1073741824
cd /opt/bean
curl --fail --location --retry 3 --max-time 300 -o "__GODOT_FILE__" '__GODOT_URL____GODOT_FILE__'
curl --fail --location --retry 3 --max-time 120 -o SHA512-SUMS.txt '__GODOT_URL__SHA512-SUMS.txt'
awk '{ name=$2; sub(/^\\*/, "", name); sub(/^\\.\\//, "", name); if (name == "__GODOT_FILE__") print $1 "  " name }' SHA512-SUMS.txt > godot-checksum.txt
test "$(wc -l < godot-checksum.txt)" -eq 1
sha512sum --check --strict godot-checksum.txt
echo '__GODOT_SHA256__  __GODOT_FILE__' | sha256sum --check --strict
echo M523_PREP_GODOT_ARCHIVE_VERIFIED
unzip -q '__GODOT_FILE__'
echo M523_PREP_GODOT_EXTRACTED
install -m 755 Godot_v4.7.2-stable_linux.x86_64 /opt/bean/Godot_4.7.2
ldd /opt/bean/Godot_4.7.2 | grep 'not found' && { echo M523_GODOT_RUNTIME_DEPENDENCY_MISSING; exit 1; } || true
godot_version=$(/opt/bean/Godot_4.7.2 --version 2>&1) || { code=$?; echo "M523_GODOT_STARTUP_EXIT=$code OUTPUT=$godot_version" | tail -c 700; exit 1; }
echo "M523_PREP_GODOT_VERSION=$godot_version"
[[ $godot_version == 4.7.2.stable.official* ]]
GODOT_SILENCE_ROOT_WARNING=1 timeout 3600s /opt/bean/Godot_4.7.2 --headless --path /home/bean/BEAN-LYF/app --editor --import
echo M523_PREP_GODOT_IMPORTED
df -h /
test "$(df --output=avail -B1 / | tail -1 | tr -d ' ')" -ge 1073741824
python3 /home/bean/BEAN-LYF/tests/m523_vm_guest.py --help >/dev/null
test "$(findmnt -n --target /var/tmp -o FSTYPE)" != tmpfs
touch /var/lib/bean-durability-ready
'''.replace('__COMMIT__', commit).replace('__SOURCE_SHA256__', source_sha256).replace('__GODOT_URL__', GODOT_URL).replace('__GODOT_FILE__', GODOT_FILE).replace('__GODOT_SHA256__', GODOT_SHA256)


def provision(directory: Path, commit: str, archive: Path, source_sha256: str) -> dict:
    if not re.fullmatch('[0-9a-f]{40}', commit):
        raise ValueError('Expected exact triggering SHA')
    validate_source(archive, source_sha256)
    directory.mkdir(parents=True, exist_ok=False)
    image = directory / 'ubuntu-cloud.img'
    sums = directory / 'SHA256SUMS'
    run('curl', '--fail', '--location', '--retry', '3', '--max-time', '900', '-o', str(sums), SUMS_URL, timeout=1000)
    official = checksum_entry(sums.read_text(), 'ubuntu-24.04-server-cloudimg-amd64.img')
    if official != IMAGE_SHA256:
        raise ValueError('Official cloud checksum entry differs from pinned SHA-256')
    run('curl', '--fail', '--location', '--retry', '3', '--max-time', '1800', '-o', str(image), IMAGE_URL, timeout=1900)
    if digest(image) != IMAGE_SHA256:
        raise ValueError('Downloaded Ubuntu image differs from official pinned SHA-256')
    source_info = json.loads(run('qemu-img', 'info', '--output=json', str(image)).stdout)
    if source_info.get('format') not in ('qcow2', 'raw') or source_info.get('backing-filename'):
        raise ValueError('Unexpected cloud image format/backing chain')
    base = directory / 'guest-base.qcow2'
    run('qemu-img', 'convert', '-f', source_info['format'], '-O', 'qcow2', str(image), str(base), timeout=900)
    # The published cloud image is small. Guest apt + verified Godot extraction
    # exhausted its original root filesystem on hosted TCG run 46822379903.
    # Enlarge ONLY this newly converted disposable qcow2 before first boot;
    # cloud-init growpart/resizefs expands the guest root partition on boot.
    if json.loads(run('qemu-img', 'info', '--output=json', str(base)).stdout)['virtual-size'] < 12 * 1024**3:
        run('qemu-img', 'resize', str(base), '12G')
    key = directory / 'id_ed25519'
    hostkey = directory / 'guest_host_ed25519'
    run('ssh-keygen', '-q', '-t', 'ed25519', '-N', '', '-f', str(key))
    run('ssh-keygen', '-q', '-t', 'ed25519', '-N', '', '-f', str(hostkey))
    (directory / 'known_hosts').write_text('bean-m523-disposable ' + (directory / 'guest_host_ed25519.pub').read_text().strip() + '\n')
    # JSON is valid cloud-config YAML; cloud-init receives secrets only via a
    # temporary local ISO, never a public artifact or network request.
    cloud = {'ssh_pwauth': False, 'disable_root': True,
             'users': [{'name': 'bean', 'groups': 'sudo', 'shell': '/bin/bash',
                        'lock_passwd': True, 'sudo': 'ALL=(ALL) NOPASSWD:ALL',
                        'ssh_authorized_keys': [(directory / 'id_ed25519.pub').read_text().strip()]}],
             'ssh_keys': {'ed25519_private': hostkey.read_text(),
                          'ed25519_public': (directory / 'guest_host_ed25519.pub').read_text().strip()},
             'package_update': True,
             'packages': ['openssh-server', 'python3', 'python3-pip', 'curl', 'unzip', 'ca-certificates', 'libfontconfig1', 'libx11-6', 'libxcursor1', 'libxinerama1', 'libxrandr2', 'libxi6', 'libgl1', 'libasound2t64', 'libudev1'],
             'write_files': [{'path': '/var/lib/bean-source.tar.gz', 'permissions': '0600', 'encoding': 'b64',
                              'content': base64.b64encode(archive.read_bytes()).decode('ascii')},
                             {'path': '/usr/local/bin/bean-prepare.sh', 'permissions': '0755',
                              'content': guest_script(commit, source_sha256)}],
             'runcmd': [['/bin/bash', '/usr/local/bin/bean-prepare.sh']]}
    user_data = directory / 'user-data'
    user_data.write_text('#cloud-config\n' + json.dumps(cloud, indent=2) + '\n')
    user_data.chmod(0o600)
    meta = directory / 'meta-data'
    meta.write_text('instance-id: bean-durability-' + commit[:12] + '\nlocal-hostname: bean-durability\n')
    seed = directory / 'seed.iso'
    run('cloud-localds', str(seed), str(user_data), str(meta))
    seed.chmod(0o600)
    user_data.unlink()  # ISO is the only temporary carrier after seed creation
    with socket.socket() as listener:
        listener.bind(('127.0.0.1', 0))
        port = listener.getsockname()[1]
    cmd = ['qemu-system-x86_64', '-accel', 'tcg', '-cpu', 'max', '-m', '4096', '-smp', '2',
           '-nographic', '-no-reboot', '-drive', f'file={base},format=qcow2,if=virtio',
           '-drive', f'file={seed},format=raw,media=cdrom,readonly=on',
           '-nic', f'user,hostfwd=tcp:127.0.0.1:{port}-:22']
    ssh = ['ssh', '-p', str(port), '-i', str(key), '-o', 'BatchMode=yes',
           '-o', 'ConnectTimeout=5', '-o', 'StrictHostKeyChecking=yes',
           '-o', 'HostKeyAlias=bean-m523-disposable',
           '-o', 'UserKnownHostsFile=' + str(directory / 'known_hosts'), 'bean@127.0.0.1']
    with (directory / 'provision-qemu.log').open('wb') as log:
        vm = subprocess.Popen(cmd, stdout=log, stderr=subprocess.STDOUT)
        try:
            deadline = time.monotonic() + 4200
            while time.monotonic() < deadline:
                if vm.poll() is not None:
                    raise RuntimeError('Guest exited before preparation completed: ' + (directory / 'provision-qemu.log').read_text(errors='replace')[-2000:])
                # Under TCG, cloud-init apt activity can delay even an SSH
                # handshake beyond the per-attempt timeout. Keep waiting for
                # the bounded whole-guest deadline instead of declaring a
                # transiently slow SSH probe to be an OS crash failure.
                try:
                    probe = subprocess.run(ssh + ['test -f /var/lib/bean-durability-ready'], capture_output=True, timeout=20)
                    if probe.returncode == 0:
                        break
                    failed = subprocess.run(ssh + ['test -f /var/lib/bean-durability-failed'], capture_output=True, timeout=20)
                except subprocess.TimeoutExpired:
                    time.sleep(5)
                    continue
                if failed.returncode == 0:
                    detail = subprocess.run(ssh + ['tail -n 60 /var/log/bean-durability-prepare.log'], capture_output=True, text=True, timeout=15)
                    raise RuntimeError('Guest preparation failed: ' + detail.stdout[-3500:])
                time.sleep(5)
            else:
                try:
                    status = subprocess.run(ssh + ['tail -n 12 /var/log/bean-durability-prepare.log; ps -eo comm,stat | grep -E "Godot|cloud-init|unzip" | head -n 10'],
                                            capture_output=True, text=True, timeout=25)
                    detail = status.stdout[-1200:].replace('\n', ' | ')
                except subprocess.TimeoutExpired:
                    detail = 'SSH status probe timed out'
                raise TimeoutError('Guest did not reach verified preparation marker within 70 minutes; status: ' + detail)
            manifest = json.loads(run(*ssh, 'cat /home/bean/BEAN-LYF/.m523-source-manifest.json', timeout=20).stdout)
            if manifest != {'commit': commit, 'source_sha256': source_sha256}:
                raise RuntimeError('Guest source manifest differs from triggering commit or archive hash')
            godot = run(*ssh, '/opt/bean/Godot_4.7.2 --version', timeout=30).stdout.strip()
            if not godot.startswith('4.7.2.stable.official'):
                raise RuntimeError('Guest Godot version mismatch: ' + godot)
            subprocess.run(ssh + ['sudo poweroff'], capture_output=True, timeout=30)
            vm.wait(timeout=90)
            if vm.returncode != 0:
                raise RuntimeError('Prepared guest shutdown did not exit cleanly')
        finally:
            if vm.poll() is None:
                vm.kill()
                vm.wait(timeout=15)
    final_info = json.loads(run('qemu-img', 'info', '--output=json', str(base)).stdout)
    if final_info.get('format') != 'qcow2' or final_info.get('backing-filename'):
        raise RuntimeError('Prepared guest has an unexpected backing chain')
    base.chmod(0o444)
    return {'ubuntu_source': IMAGE_URL, 'ubuntu_sha256': IMAGE_SHA256,
            'cloud_format': source_info['format'], 'prepared_base_sha256': digest(base),
            'commit': commit, 'source_sha256': source_sha256, 'godot_version': godot,
            'guest_host_fingerprint': run('ssh-keygen', '-lf', str(hostkey) + '.pub').stdout.strip(),
            'qemu_version': run('qemu-system-x86_64', '--version').stdout.splitlines()[0],
            'boot': 'prepared guest cleanly shut down; base immutable after preparation'}


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--directory', type=Path, required=True)
    parser.add_argument('--commit', required=True)
    parser.add_argument('--source-archive', type=Path, required=True)
    parser.add_argument('--source-sha256', required=True)
    parser.add_argument('--evidence', type=Path, required=True)
    args = parser.parse_args()
    root = Path(os.environ.get('RUNNER_TEMP', '')).resolve()
    if not root.is_dir() or not args.directory.resolve().is_relative_to(root) or not args.evidence.resolve().is_relative_to(root) or not args.source_archive.resolve().is_relative_to(root):
        parser.error('All guest data/evidence must stay under RUNNER_TEMP')
    args.evidence.parent.mkdir(parents=True, exist_ok=True)
    try:
        result = provision(args.directory, args.commit, args.source_archive, args.source_sha256)
    except Exception as exc:
        log = args.directory / 'provision-qemu.log'
        tail = log.read_bytes()[-6000:].decode('utf-8', errors='replace') if log.is_file() else ''
        failure = {'result': 'BLOCKED: provisioning failed', 'error': str(exc),
                   'qemu_log_tail': tail, 'cloud_source': IMAGE_URL,
                   'pinned_sha256': IMAGE_SHA256, 'commit': args.commit}
        (args.evidence.parent / 'guest-provision-failure.json').write_text(json.dumps(failure, indent=2) + '\n')
        reason = str(exc)
        detail = (reason[:320] + ' [end of reason] ' + reason[-560:]).replace('\n', ' | ').replace('%', '%25')
        print('::error title=Disposable guest provisioning failed::' + detail, flush=True)
        if tail:
            print('M523 QEMU diagnostic tail: ' + tail[-1500:].replace('\n', ' | '), flush=True)
        return 1
    args.evidence.write_text(json.dumps(result, indent=2) + '\n')
    print('M523 PREPARED GUEST: ' + json.dumps(result))
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
