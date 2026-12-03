#!/usr/bin/env python3
"""Kill initial intent owner AND restarted recovery owner at actual durable writes."""
from __future__ import annotations
import json
import os
from pathlib import Path
import signal
import sqlite3
import subprocess
import sys
import tempfile
import time

ROOT = Path(__file__).resolve().parents[1]


def main() -> int:
    godot = os.environ.get("GODOT_BIN", "")
    output = os.environ.get("M523_SECOND_CRASH_EVIDENCE_DIR", "")
    if not Path(godot).is_file() or not os.environ.get("DISPLAY") or not output:
        return 2
    evidence = Path(output)
    evidence.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="bean-m523-double-crash-") as temp:
        root = Path(temp)
        scenarios = ("typed_archive", "target_habitat", "outbox_enqueued")
        rows = []
        service = None
        owner = None
        try:
            for scenario in scenarios:
                base = root / scenario
                base.mkdir()
                data = base / "data"
                data.mkdir()
                models = base / "models"
                models.mkdir()
                service_data = base / "service"
                connection = data / "BEAN LYF" / "ai" / "connection.json"
                env = dict(os.environ, HOME=str(base), XDG_DATA_HOME=str(data), XDG_CONFIG_HOME=str(data),
                           XDG_CACHE_HOME=str(data), M523_MATRIX_STORE_KEY="intent_persisted",
                           GODOT_SILENCE_ROOT_WARNING="1")
                command = [godot, "--path", str(ROOT / "app"), "--rendering-method", "gl_compatibility",
                           "--script", "res://tests/m523_recovery_matrix.gd"]
                service_command = [sys.executable, "-m", "bean_ai", "serve", "--data-dir", str(service_data),
                                   "--model-dir", str(models), "--connection-file", str(connection)]
                def start_service():
                    nonlocal service
                    connection.unlink(missing_ok=True)
                    service = subprocess.Popen(service_command, cwd=ROOT, env=env,
                                               stdout=subprocess.DEVNULL, stderr=subprocess.STDOUT)
                    deadline = time.monotonic() + 15
                    while time.monotonic() < deadline and not connection.exists() and service.poll() is None:
                        time.sleep(.02)
                    if not connection.is_file() or service.poll() is not None:
                        raise RuntimeError("Python service unavailable: " + scenario)

                def stop_service():
                    nonlocal service
                    service.terminate()
                    service.wait(timeout=10)
                    if service.returncode:
                        raise RuntimeError("Service shutdown failed")
                    service = None

                def kill_at(checkpoint, phase):
                    nonlocal owner
                    marker = base / (phase + "-marker.json")
                    proc_env = dict(env, M523_MATRIX_CHECKPOINT=checkpoint, M523_MATRIX_PHASE=phase,
                                    M523_MATRIX_MARKER=str(marker))
                    owner = subprocess.Popen(command, cwd=ROOT, env=proc_env,
                                             stdout=subprocess.DEVNULL, stderr=subprocess.STDOUT)
                    deadline = time.monotonic() + 35
                    while time.monotonic() < deadline and owner.poll() is None and not marker.exists():
                        time.sleep(.02)
                    if owner.poll() is not None or not marker.is_file():
                        raise RuntimeError(f"{scenario}: {phase} marker absent in live owner")
                    recorded = json.loads(marker.read_text())
                    if recorded["checkpoint"] != checkpoint:
                        raise RuntimeError("Checkpoint signal mismatched durable boundary")
                    owner.kill()
                    exit_code = owner.wait(timeout=10)
                    if exit_code != -signal.SIGKILL:
                        raise RuntimeError("Process was not SIGKILLed")
                    result = {"checkpoint": checkpoint, "phase": phase, "marker": recorded,
                              "pid": owner.pid, "exit_code": exit_code, "actually_killed": True}
                    owner = None
                    return result

                start_service()
                initial = kill_at("intent_persisted", "kill")
                stop_service()
                start_service()
                interrupted = kill_at(scenario, "recovery_kill")
                if initial["marker"]["operation_id"] != interrupted["marker"]["operation_id"]:
                    raise RuntimeError("Recovery created a second logical operation")
                stop_service()
                start_service()
                states = []
                for i in range(2):
                    inspect = subprocess.run(command, cwd=ROOT,
                                             env=dict(env, M523_MATRIX_CHECKPOINT="intent_persisted",
                                                      M523_MATRIX_PHASE="inspect"),
                                             capture_output=True, text=True, timeout=90)
                    if inspect.returncode or "M523 MATRIX ROW: " not in inspect.stdout:
                        raise RuntimeError(f"{scenario}: post-second-crash restart failed: {inspect.stdout[-2500:]}")
                    states.append(json.loads(inspect.stdout.split("M523 MATRIX ROW: ", 1)[1].splitlines()[0]))
                # A momentary RPC socket is not a persisted store. Continue to
                # compare recovery_error and every durable identity/revision.
                persisted = lambda row: {k: v for k, v in row.items() if k != 'rpc_connected'}
                if persisted(states[0]) != persisted(states[1]) or states[0]["creature_id"] != initial["marker"]["creature_id"] or states[0]["operation_id"] != initial["marker"]["operation_id"] or states[0]["event_id"] != initial["marker"]["event_id"]:
                    changed = {key: [states[0].get(key), states[1].get(key)]
                               for key in states[0].keys() | states[1].keys()
                               if key != 'rpc_connected' and states[0].get(key) != states[1].get(key)}
                    identity = {key: [initial['marker'].get(key), states[0].get(key)]
                                for key in ('creature_id', 'operation_id', 'event_id')
                                if initial['marker'].get(key) != states[0].get(key)}
                    raise RuntimeError('Second-crash recovery changed: ' + json.dumps(
                        {'scenario': scenario, 'fields': changed, 'identity': identity})[:1400])
                stop_service()
                with sqlite3.connect(service_data / "bean-ai.sqlite3") as db:
                    integrity = db.execute("PRAGMA integrity_check").fetchone()[0]
                    events = db.execute("SELECT creature_id,event_id FROM creature_events").fetchall()
                if integrity != "ok" or events != [(states[0]["creature_id"], states[0]["event_id"])]:
                    raise RuntimeError("Repeated recovery corrupted SQLite event identity")
                rows.append({"scenario": scenario, "initial_kill": initial, "recovery_kill": interrupted,
                             "post_restart": states, "sqlite_integrity": integrity, "events": events,
                             "recovered": True})
                (evidence / "second-crash.json").write_text(json.dumps({"schema": 1, "scenarios": rows,
                    "complete": len(rows) == len(scenarios)}, indent=2) + "\n")
            print("M523 SECOND CRASH: three independent reconciliation interruptions recovered")
            return 0
        except Exception as exc:
            (evidence / "second-crash-error.json").write_text(json.dumps({"error": str(exc), "completed": rows}, indent=2) + "\n")
            print("M523 SECOND CRASH ERROR: " + str(exc), file=sys.stderr)
            return 1
        finally:
            if owner is not None and owner.poll() is None:
                owner.kill()
                owner.wait(timeout=10)
            if service is not None and service.poll() is None:
                service.terminate()
                service.wait(timeout=10)


if __name__ == "__main__":
    raise SystemExit(main())
