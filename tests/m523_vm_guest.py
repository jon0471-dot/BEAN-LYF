#!/usr/bin/env python3
"""Run inside a disposable, persistent-disk guest, never on the host.

The host VM controller terminates the VM after a real Godot checkpoint. This
script does not reboot or power off anything. Guest image must contain the repo,
Godot, Python package and a writable persistent /var/tmp on the overlay disk.
"""
from __future__ import annotations
import argparse
import json
import os
from pathlib import Path
import sqlite3
import subprocess
import sys
import time

from m523_transport_diagnostics import service_snapshot

ROOT = Path(__file__).resolve().parents[1]
STAGES = ('intent_persisted', 'typed_archive', 'catalog_index', 'target_habitat',
          'life_profile', 'old_habitat_detached', 'outbox_enqueued',
          'outbox_acknowledged', 'studio_draft_link')


def run(phase: str, checkpoint: str, store: Path, godot: str) -> dict:
    if checkpoint not in STAGES or not Path(godot).is_file():
        raise ValueError('Unknown checkpoint or missing guest Godot')
    store.mkdir(parents=True, exist_ok=True)
    data = store / 'data'
    data.mkdir(exist_ok=True)
    models = store / 'models'
    models.mkdir(exist_ok=True)
    service_data = store / 'service'
    connection = data / 'BEAN LYF' / 'ai' / 'connection.json'
    marker = store / 'owner-checkpoint.json'
    env = dict(os.environ, HOME=str(store), XDG_DATA_HOME=str(data),
               XDG_CONFIG_HOME=str(data), XDG_CACHE_HOME=str(data),
               GODOT_SILENCE_ROOT_WARNING='1', M523_MATRIX_CHECKPOINT=checkpoint,
               M523_MATRIX_STORE_KEY='vm_' + checkpoint, M523_MATRIX_MARKER=str(marker))
    command = [godot, '--headless', '--path', str(ROOT / 'app'),
               '--script', 'res://tests/m523_recovery_matrix.gd']
    connection.unlink(missing_ok=True)  # ephemeral service credentials only
    service_log = store / 'service-start.log'
    service_log.touch(mode=0o600)
    service_log.chmod(0o600)
    service_output = service_log.open('wb')
    service = subprocess.Popen([sys.executable, '-m', 'bean_ai', 'serve',
                                '--data-dir', str(service_data), '--model-dir', str(models),
                                '--connection-file', str(connection)],
                               cwd=ROOT, env=env, stdout=service_output,
                               stderr=subprocess.STDOUT)
    service_output.close()
    owner = None
    try:
        deadline = time.monotonic() + 90
        while not connection.is_file() and time.monotonic() < deadline and service.poll() is None:
            time.sleep(.05)
        if not connection.is_file() or service.poll() is not None:
            if phase == 'recover':
                failure = {'checkpoint': checkpoint, 'attempts': [],
                           'service_start': service_snapshot(service.pid, connection, service_log),
                           'service_process_returncode': service.poll()}
                report = store / 'ack-trace.json'
                report.write_text(json.dumps(failure, indent=2) + '\n')
                report.chmod(0o600)
            raise RuntimeError('Receiver did not start')
        if phase == 'hold':
            if marker.exists():
                raise RuntimeError('Refusing to overwrite an existing guest crash marker')
            owner = subprocess.Popen(command, cwd=ROOT, env=dict(env, M523_MATRIX_PHASE='kill'),
                                     stdout=subprocess.DEVNULL, stderr=subprocess.STDOUT)
            deadline = time.monotonic() + 180
            while not marker.is_file() and time.monotonic() < deadline and owner.poll() is None:
                time.sleep(.05)
            if not marker.is_file() or owner.poll() is not None:
                raise RuntimeError('Live Godot checkpoint not reached')
            recorded = json.loads(marker.read_text())
            if recorded.get('checkpoint') != checkpoint or not all(recorded.get(key) for key in ('creature_id', 'operation_id', 'event_id')):
                raise RuntimeError('Guest checkpoint identity missing')
            print('M523 VM READY: ' + json.dumps(recorded), flush=True)
            # Host must abruptly terminate the disposable VM while owner lives.
            deadline = time.monotonic() + 240
            while owner.poll() is None and time.monotonic() < deadline:
                time.sleep(.1)
            raise RuntimeError('VM was not terminated while Godot owner was alive')
        if phase != 'recover':
            raise ValueError('Unknown guest phase')
        recorded = json.loads(marker.read_text())
        if recorded.get('checkpoint') != checkpoint:
            raise RuntimeError('Crash marker does not match requested checkpoint')
        states = []
        trace = []
        for attempt in range(2):
            before_service = service_snapshot(service.pid, connection, service_log)
            result = subprocess.run(command, cwd=ROOT, env=dict(env, M523_MATRIX_PHASE='inspect', M523_ACK_TRACE='1'),
                                    capture_output=True, text=True, timeout=110)
            lines = [json.loads(line.split(': ', 1)[1]) for line in result.stdout.splitlines()
                     if line.startswith(('M523 ACK TRACE: ', 'M523 APPROVAL ACK TRACE: ',
                                         'M523 RPC TRANSPORT: '))]
            if result.returncode or 'M523 MATRIX ROW: ' not in result.stdout:
                trace.append({'attempt': attempt + 1, 'stages': lines[:80],
                              'godot_exit_code': result.returncode,
                              'matrix_row_present': 'M523 MATRIX ROW: ' in result.stdout,
                              'service_before': before_service,
                              'service_after': service_snapshot(service.pid, connection, service_log),
                              'service_process_returncode': service.poll()})
                report = store / 'ack-trace.json'
                report.write_text(json.dumps({'checkpoint': checkpoint, 'marker': recorded,
                                              'attempts': trace}, indent=2) + '\n')
                report.chmod(0o600)
                raise RuntimeError('Reconciliation failed: ' + result.stdout[-1500:] + result.stderr[-800:])
            state = json.loads(result.stdout.split('M523 MATRIX ROW: ', 1)[1].splitlines()[0])
            db_path = service_data / 'bean-ai.sqlite3'
            with sqlite3.connect(db_path) as db:
                rows = db.execute('SELECT creature_id,event_id,sequence FROM creature_events WHERE event_id=?',
                                  (recorded['event_id'],)).fetchall()
                integrity = db.execute('PRAGMA integrity_check').fetchone()[0]
            trace.append({'attempt': attempt + 1, 'stages': lines[:80], 'receiver_events': rows,
                          'receiver_count': len(rows), 'sqlite_integrity': integrity, 'state': state,
                          'service_before': before_service,
                          'service_after': service_snapshot(service.pid, connection, service_log),
                          'service_process_returncode': service.poll()})
            # The private guest trace is separate from any credentials or raw payloads.
            report = store / 'ack-trace.json'
            report.write_text(json.dumps({'checkpoint': checkpoint, 'marker': recorded,
                                          'attempts': trace}, indent=2) + '\n')
            report.chmod(0o600)
            for key in ('creature_id', 'operation_id', 'event_id'):
                if state[key] != recorded[key]:
                    raise RuntimeError('Reconciliation changed ' + key)
            states.append(state)
        if states[0] != states[1] or states[0]['journal_state'] != 'COMPLETED':
            changed = {key: [states[0].get(key), states[1].get(key)]
                       for key in states[0].keys() | states[1].keys()
                       if states[0].get(key) != states[1].get(key)}
            raise RuntimeError('Repeated reconciliation was not idempotent: journal=' +
                               repr(states[0].get('journal_state')) + ', recovery_error=' +
                               repr(states[0].get('recovery_error'))[:200] + ', delivery=' +
                               repr(states[0].get('delivery_state')) + ', connection=' +
                               repr(states[0].get('connection_exists')) + ', rpc=' +
                               repr(states[0].get('rpc_connected')) + ', outbox_pending=' +
                               repr(states[0].get('outbox_pending')) + ', changed=' + json.dumps(changed)[:200])
        with sqlite3.connect(service_data / 'bean-ai.sqlite3') as db:
            integrity = db.execute('PRAGMA integrity_check').fetchone()[0]
            events = db.execute('SELECT creature_id,event_id,sequence FROM creature_events').fetchall()
        expected = 2 if checkpoint == 'old_habitat_detached' else 1
        if integrity != 'ok' or len(events) != expected or sum(
                row[0] == recorded['creature_id'] and row[1] == recorded['event_id'] for row in events) != 1:
            raise RuntimeError('Receiver integrity/dedup failed')
        return {'checkpoint': checkpoint, 'pre_crash': recorded, 'restarts': states,
                'sqlite_integrity': integrity, 'events': events,
                'result': 'passed_guest_validation_only'}
    finally:
        if owner is not None and owner.poll() is None:
            owner.kill()
            owner.wait(timeout=10)
        if service.poll() is None:
            service.terminate()
            service.wait(timeout=10)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('phase', choices=('hold', 'recover'))
    parser.add_argument('--checkpoint', required=True, choices=STAGES)
    parser.add_argument('--store', required=True, type=Path)
    parser.add_argument('--godot', required=True)
    args = parser.parse_args()
    result = run(args.phase, args.checkpoint, args.store, args.godot)
    if args.phase == 'recover':
        print('M523 VM RECOVERED: ' + json.dumps(result), flush=True)
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
