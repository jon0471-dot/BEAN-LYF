#!/usr/bin/env python3
"""Independent SIGKILL at claim publication and takeover durable boundaries."""
from __future__ import annotations
import json
import os
from pathlib import Path
import signal
import subprocess
import sys
import tempfile
import time

ROOT = Path(__file__).resolve().parents[1]
STAGES = ('owner_metadata_committed', 'claim_published', 'owner_validated',
          'reclaimer_acquired', 'reclaimer_validated', 'stale_claim_archived',
          'takeover_published', 'claim_retired')


def main() -> int:
    godot = os.environ.get('GODOT_BIN', '')
    output = os.environ.get('M523_CLAIM_EVIDENCE_DIR', '')
    if not Path(godot).is_file() or not os.environ.get('DISPLAY') or not output:
        return 2
    evidence = Path(output)
    evidence.mkdir(parents=True, exist_ok=True)
    rows = []
    owner = None
    try:
        with tempfile.TemporaryDirectory(prefix='bean-m523-claim-') as temp:
            root = Path(temp)
            command = [godot, '--path', str(ROOT / 'app'), '--rendering-method', 'gl_compatibility',
                       '--script', 'res://tests/m523_claim_recovery.gd']
            for stage in STAGES:
                data = root / (stage + '-data')
                data.mkdir()
                env = dict(os.environ, HOME=str(root), XDG_DATA_HOME=str(data), XDG_CONFIG_HOME=str(data),
                           XDG_CACHE_HOME=str(data), GODOT_SILENCE_ROOT_WARNING='1', M523_CLAIM_CHECKPOINT=stage)
                marker = root / (stage + '-marker.json')
                env['M523_CLAIM_MARKER'] = str(marker)
                def run(phase):
                    result = subprocess.run(command, cwd=ROOT, env=dict(env, M523_CLAIM_PHASE=phase),
                                            capture_output=True, text=True, timeout=60)
                    if result.returncode:
                        raise RuntimeError(f'{stage} {phase}: exit {result.returncode} {result.stdout[-1200:]} {result.stderr[-1200:]}')
                    return result.stdout
                if stage not in STAGES[:2]:
                    run('seed')
                owner = subprocess.Popen(command, cwd=ROOT, env=dict(env, M523_CLAIM_PHASE='kill'),
                                         stdout=subprocess.DEVNULL, stderr=subprocess.STDOUT)
                deadline = time.monotonic() + 30
                while time.monotonic() < deadline and owner.poll() is None and not marker.exists():
                    time.sleep(.02)
                if owner.poll() is not None or not marker.exists():
                    raise RuntimeError(stage + ': no durable marker in live owner')
                written = json.loads(marker.read_text())
                if written['checkpoint'] != stage:
                    raise RuntimeError('Wrong durable claim checkpoint')
                owner.kill()
                code = owner.wait(timeout=10)
                if code != -signal.SIGKILL:
                    raise RuntimeError('Owner was not SIGKILLed')
                owner_pid = owner.pid
                owner = None
                states = []
                for _ in range(2):
                    stdout = run('inspect')
                    if 'M523 CLAIM ROW: ' not in stdout:
                        raise RuntimeError(stage + ': no recovered journal row')
                    states.append(json.loads(stdout.split('M523 CLAIM ROW: ', 1)[1].splitlines()[0]))
                if states[0] != states[1] or (written['operation_id'] and (states[0]['operation_id'] != written['operation_id'] or states[0]['blueprint_sha256'] != written['blueprint_sha256'])):
                    raise RuntimeError(stage + ': original operation/checksum changed on replay')
                row = {'checkpoint': stage, 'owner_pid': owner_pid, 'owner_exit': code,
                       'actually_killed': True, 'pre_recovery': written, 'post_restart': states,
                       'recovered': True, 'manual_repair_required': False}
                rows.append(row)
                (evidence / 'claim-recovery.json').write_text(json.dumps({'schema': 1, 'checkpoints': rows,
                    'complete': len(rows) == len(STAGES)}, indent=2) + '\n')
            contention = []
            for scenario in ('live_owner', 'two_reclaimers', 'two_creature_reclaimers'):
                data = root / (scenario + '-data')
                data.mkdir()
                env = dict(os.environ, HOME=str(root), XDG_DATA_HOME=str(data), XDG_CONFIG_HOME=str(data),
                           XDG_CACHE_HOME=str(data), GODOT_SILENCE_ROOT_WARNING='1', M523_CLAIM_CHECKPOINT=scenario,
                           M523_CLAIM_KIND='creature' if scenario == 'two_creature_reclaimers' else 'operation')
                marker = root / (scenario + '-marker.json')
                env['M523_CLAIM_MARKER'] = str(marker)
                seed = subprocess.run(command, cwd=ROOT, env=dict(env, M523_CLAIM_PHASE='seed'),
                                      capture_output=True, text=True, timeout=60)
                if seed.returncode:
                    raise RuntimeError(f'{scenario} seed failed: {seed.stderr[-1200:]}')
                if scenario == 'live_owner':
                    owner = subprocess.Popen(command, cwd=ROOT, env=dict(env, M523_CLAIM_PHASE='hold'),
                                             stdout=subprocess.DEVNULL, stderr=subprocess.STDOUT)
                    deadline = time.monotonic() + 20
                    while time.monotonic() < deadline and owner.poll() is None and not marker.exists():
                        time.sleep(.02)
                    if owner.poll() is not None or not marker.exists():
                        raise RuntimeError('Live owner never acquired stale claim')
                    contender = subprocess.run(command, cwd=ROOT, env=dict(env, M523_CLAIM_PHASE='contend'),
                                               capture_output=True, text=True, timeout=60)
                    if contender.returncode or 'M523 CLAIM CONTENDER: ' not in contender.stdout:
                        raise RuntimeError('Live-owner contender failed: ' + contender.stderr[-1000:])
                    attempt = json.loads(contender.stdout.split('M523 CLAIM CONTENDER: ', 1)[1].splitlines()[0])
                    if not attempt['error'] or attempt['pid'] == owner.pid:
                        raise RuntimeError('Live owner was incorrectly reclaimed by unrelated process')
                    owner.kill()
                    code = owner.wait(timeout=10)
                    if code != -signal.SIGKILL:
                        raise RuntimeError('Live owner was not externally SIGKILLed')
                    contention.append({'scenario': scenario, 'owner_pid': owner.pid, 'owner_exit': code,
                                       'contender': attempt, 'incorrect_takeover': False})
                    owner = None
                else:
                    barrier = root / 'claim-race-go'
                    processes = []
                    try:
                        for i in range(2):
                            ready = root / f'claim-ready-{i}'
                            proc = subprocess.Popen(command, cwd=ROOT, env=dict(env, M523_CLAIM_PHASE='race',
                                M523_CLAIM_READY=str(ready), M523_CLAIM_BARRIER=str(barrier)),
                                stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
                            processes.append(proc)
                        deadline = time.monotonic() + 20
                        while time.monotonic() < deadline and not all((root / f'claim-ready-{i}').exists() for i in range(2)):
                            if any(proc.poll() is not None for proc in processes):
                                raise RuntimeError('Race contender exited before barrier')
                            time.sleep(.02)
                        if not all((root / f'claim-ready-{i}').exists() for i in range(2)):
                            raise RuntimeError('Race contender readiness timeout')
                        barrier.write_text('go')
                        attempts = []
                        for proc in processes:
                            stdout, _ = proc.communicate(timeout=60)
                            if proc.returncode or 'M523 CLAIM CONTENDER: ' not in stdout:
                                raise RuntimeError('Race contender failed: ' + stdout[-1400:])
                            attempts.append(json.loads(stdout.split('M523 CLAIM CONTENDER: ', 1)[1].splitlines()[0]))
                        if sum(not item['error'] for item in attempts) != 1 or len({item['pid'] for item in attempts}) != 2:
                            raise RuntimeError('Two reclaimers both acquired or neither acquired: ' + str(attempts))
                        contention.append({'scenario': scenario, 'attempts': attempts, 'one_owner': True})
                    finally:
                        for proc in processes:
                            if proc.poll() is None:
                                proc.kill()
                                proc.wait(timeout=10)
                inspected = subprocess.run(command, cwd=ROOT, env=dict(env, M523_CLAIM_PHASE='inspect'),
                                           capture_output=True, text=True, timeout=60)
                if inspected.returncode or 'M523 CLAIM ROW: ' not in inspected.stdout:
                    raise RuntimeError(f'{scenario} restart failed: {inspected.stdout[-1000:]} {inspected.stderr[-1000:]}')
                contention[-1]['recovered'] = json.loads(inspected.stdout.split('M523 CLAIM ROW: ', 1)[1].splitlines()[0])
            (evidence / 'claim-recovery.json').write_text(json.dumps({'schema': 1, 'checkpoints': rows,
                'contention': contention, 'complete': len(rows) == len(STAGES) and len(contention) == 3}, indent=2) + '\n')
        print('M523 CLAIM: eight real SIGKILL boundaries and three contention scenarios recovered')
        return 0
    except Exception as exc:
        (evidence / 'claim-error.json').write_text(json.dumps({'error': str(exc), 'completed': rows}, indent=2) + '\n')
        print('M523 CLAIM ERROR: ' + str(exc), file=sys.stderr)
        return 1
    finally:
        if owner is not None and owner.poll() is None:
            owner.kill()
            owner.wait(timeout=10)


if __name__ == '__main__':
    raise SystemExit(main())
