"""Bounded guest-local service/endpoint evidence. Never export bearer tokens."""
from __future__ import annotations
import json
from pathlib import Path
from urllib.parse import urlsplit


def service_snapshot(pid: int, connection: Path, log: Path) -> dict:
    row: dict = {'pid': pid, 'alive': Path(f'/proc/{pid}').is_dir(),
                 'connection_exists': connection.is_file(), 'connection_readable': False,
                 'token_present': False, 'endpoint_host': None, 'endpoint_port': None,
                 'listener': False, 'listener_owned_by_service': False,
                 'process_identity': None, 'startup_log': []}
    proc = Path(f'/proc/{pid}/stat')
    if row['alive'] and proc.is_file():
        try:
            text = proc.read_text(errors='replace')
            end = text.rfind(') ')
            fields = text[end + 2:].split() if end >= 0 else []
            if len(fields) > 19:
                boot = Path('/proc/sys/kernel/random/boot_id').read_text().strip()
                row['process_identity'] = f'{boot}:{fields[19]}'
                row['alive'] = fields[0] != 'Z'
        except OSError:
            pass
    token = ''
    if connection.is_file() and connection.stat().st_size <= 4096:
        try:
            info = json.loads(connection.read_text())
            if not isinstance(info, dict):
                raise ValueError('connection record is not an object')
            token = info.get('token', '')
            endpoint = urlsplit(info.get('url', ''))
            row['connection_readable'] = info.get('schema') == 1
            row['token_present'] = isinstance(token, str) and 32 <= len(token) <= 256
            if endpoint.scheme == 'http' and endpoint.hostname == '127.0.0.1' and endpoint.port:
                row['endpoint_host'], row['endpoint_port'] = endpoint.hostname, endpoint.port
        except (OSError, ValueError, TypeError):
            row['connection_readable'] = False
    if row['endpoint_port']:
        # /proc/net/tcp is a read-only kernel listener listing; do not send
        # network traffic or copy credentials into an outbound probe.
        expected = '0100007F:%04X' % row['endpoint_port']
        for name in ('tcp', 'tcp6'):
            path = Path('/proc/net') / name
            if path.is_file():
                for line in path.read_text().splitlines()[1:]:
                    parts = line.split()
                    if len(parts) > 9 and parts[1] == expected and parts[3] == '0A':
                        row['listener'] = True
                        inode = parts[9]
                        fd_dir = Path(f'/proc/{pid}/fd')
                        try:
                            row['listener_owned_by_service'] = any(
                                fd.readlink().as_posix() == f'socket:[{inode}]'
                                for fd in fd_dir.iterdir())
                        except OSError:
                            pass
    if log.is_file():
        with log.open('rb') as source:
            source.seek(max(0, log.stat().st_size - 4096))
            lines = source.read(4096).decode('utf-8', 'replace').splitlines()[-12:]
        # Allow only the known service-startup fields; arbitrary diagnostics
        # become bounded type/length markers rather than leaking a credential.
        for line in lines:
            try:
                message = json.loads(line)
            except ValueError:
                row['startup_log'].append({'type': 'non_json', 'length': min(len(line), 4096)})
                continue
            if isinstance(message, dict) and message.get('status') == 'service_started':
                row['startup_log'].append({'status': 'service_started',
                                           'local_only': message.get('local_only') is True,
                                           'address_matches': message.get('address') ==
                                           f"http://127.0.0.1:{row['endpoint_port']}"})
            else:
                row['startup_log'].append({'type': 'other', 'length': min(len(line), 4096)})
    # `token` is local only and is never inserted into row or logs.
    return row
