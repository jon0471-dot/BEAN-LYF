#!/usr/bin/env python3
"""Independent SIGKILL matrix for nine previously untested journal boundaries."""
from __future__ import annotations
import hashlib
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
    output = os.environ.get("M523_MATRIX_EVIDENCE_DIR", "")
    if not Path(godot).is_file() or not os.environ.get("DISPLAY") or not output:
        print("Requires GODOT_BIN, DISPLAY and M523_MATRIX_EVIDENCE_DIR", file=sys.stderr)
        return 2
    evidence = Path(output)
    evidence.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="bean-m523-matrix-") as temporary:
        base = Path(temporary)
        data = base / "data"
        data.mkdir()
        models = base / "models"
        models.mkdir()
        service_data = base / "service"
        connection = data / "BEAN LYF" / "ai" / "connection.json"
        marker = base / "forge-marker.json"
        env = dict(os.environ, HOME=str(base), XDG_DATA_HOME=str(data), XDG_CONFIG_HOME=str(data),
                   XDG_CACHE_HOME=str(data), M523_MATRIX_MARKER=str(marker), GODOT_SILENCE_ROOT_WARNING="1")
        command = [godot, "--path", str(ROOT / "app"), "--rendering-method", "gl_compatibility",
                   "--script", "res://tests/m523_recovery_matrix.gd"]
        trace = []
        service = None
        owner = None
        try:
            def start_service(label):
                nonlocal service
                connection.unlink(missing_ok=True)
                service_command = [sys.executable, "-m", "bean_ai", "serve", "--data-dir", str(service_data),
                                   "--model-dir", str(models), "--connection-file", str(connection)]
                service = subprocess.Popen(service_command, cwd=ROOT, env=env,
                                           stdout=subprocess.DEVNULL, stderr=subprocess.STDOUT)
                deadline = time.monotonic() + 15
                while time.monotonic() < deadline and service.poll() is None and not connection.exists():
                    time.sleep(.02)
                if not connection.is_file() or service.poll() is not None:
                    raise RuntimeError("Python service failed to start at " + label)
                token = hashlib.sha256(json.loads(connection.read_text())["token"].encode()).hexdigest()
                trace.append({"stage": label, "service_pid": service.pid, "token_sha256": token})
                return token

            def stop_service():
                nonlocal service
                service.terminate()
                service.wait(timeout=10)
                if service.returncode != 0:
                    raise RuntimeError("Python service failed clean shutdown")
                service = None

            checkpoints = ("intent_persisted", "typed_archive", "catalog_index", "target_habitat",
                           "life_profile", "old_habitat_detached", "outbox_enqueued", "outbox_acknowledged",
                           "studio_draft_link")
            rows = []
            for checkpoint_name in checkpoints:
                marker = base / (checkpoint_name + "-marker.json")
                env["M523_MATRIX_MARKER"] = str(marker)
                before = start_service(checkpoint_name + "_before_kill")
                owner = subprocess.Popen(command, cwd=ROOT,
                                         env=dict(env, M523_MATRIX_CHECKPOINT=checkpoint_name, M523_MATRIX_PHASE="kill"),
                                         stdout=subprocess.DEVNULL, stderr=subprocess.STDOUT)
                deadline = time.monotonic() + 35
                while time.monotonic() < deadline and owner.poll() is None and not marker.exists():
                    time.sleep(.02)
                if not marker.is_file() or owner.poll() is not None:
                    raise RuntimeError(checkpoint_name + ": durable marker absent in live owner")
                written = json.loads(marker.read_text())
                if written.get("checkpoint") != checkpoint_name:
                    raise RuntimeError("Incorrect checkpoint marker")
                owner.kill()
                code = owner.wait(timeout=10)
                if code != -signal.SIGKILL:
                    raise RuntimeError("Owner not independently SIGKILLed: " + str(code))
                trace.append({"stage": checkpoint_name, "owner_pid": owner.pid, "exit_code": code,
                              "actually_killed": True, "marker": written})
                owner = None
                stop_service()
                after = start_service(checkpoint_name + "_after_kill")
                if before == after:
                    raise RuntimeError("Python service token did not rotate")
                states = []
                for number in range(2):
                    inspected = subprocess.run(command, cwd=ROOT,
                                               env=dict(env, M523_MATRIX_CHECKPOINT=checkpoint_name,
                                                        M523_MATRIX_PHASE="inspect"),
                                               capture_output=True, text=True, timeout=90)
                    if inspected.returncode or "M523 MATRIX ROW: " not in inspected.stdout:
                        raise RuntimeError(f"{checkpoint_name} restart {number+1} failed: {inspected.stdout[-3000:]} {inspected.stderr[-1000:]}")
                    claim_observations = [json.loads(line.split('M523 CLAIM LIFECYCLE: ', 1)[1])
                                          for line in inspected.stdout.splitlines()
                                          if line.startswith('M523 CLAIM LIFECYCLE: ')]
                    state = json.loads(inspected.stdout.split("M523 MATRIX ROW: ", 1)[1].splitlines()[0])
                    if state["creature_id"] != written["creature_id"] or state["operation_id"] != written["operation_id"] or state["event_id"] != written["event_id"]:
                        raise RuntimeError("Reconciliation changed stable identities")
                    states.append(state)
                    trace.append({"stage": checkpoint_name + "_reconciliation", "attempt": number+1,
                                  "godot_exit": inspected.returncode, "state": state,
                                  "claim_observations": claim_observations})
                # RPC liveness is a momentary diagnostic, not a persisted store:
                # a connection can close between the two bounded observations.
                persisted = lambda row: {k: v for k, v in row.items() if k != "rpc_connected"}
                if persisted(states[0]) != persisted(states[1]):
                    changed = {key: [states[0].get(key), states[1].get(key)]
                               for key in states[0].keys() | states[1].keys()
                               if key != "rpc_connected" and states[0].get(key) != states[1].get(key)}
                    raise RuntimeError(checkpoint_name + ": repeated reconciliation changed stores: " + json.dumps(changed)[:1200])
                stop_service()
                with sqlite3.connect(service_data / "bean-ai.sqlite3") as db:
                    integrity = db.execute("PRAGMA integrity_check").fetchone()[0]
                    events = db.execute("SELECT creature_id,event_id,sequence FROM creature_events").fetchall()
                expected_events = 2 if checkpoint_name == "old_habitat_detached" else 1
                if integrity != "ok" or len(events) != expected_events or sum(event[1] == written["event_id"] and event[0] == written["creature_id"] for event in events) != 1:
                    raise RuntimeError(f"{checkpoint_name}: SQLite event integrity failed: {integrity}, {events}")
                row = {"checkpoint": checkpoint_name, "actually_killed": True, "owner_exit_code": code,
                       "pre_recovery": written, "post_restart": states, "sqlite_integrity": integrity,
                       "sqlite_event_count": len(events), "recovered": True, "manual_repair_required": False}
                rows.append(row)
                (evidence / "recovery-matrix.json").write_text(json.dumps({"schema": 1, "checkpoints": rows,
                    "trace": trace, "complete": len(rows) == len(checkpoints)}, indent=2) + "\n")
                # Every boundary uses a NEW disposable home, stores and service.
                # The existing temp parent remains for diagnostic preservation.
                data = base / (checkpoint_name + "-data")
                data.mkdir()
                models = base / (checkpoint_name + "-models")
                models.mkdir()
                service_data = base / (checkpoint_name + "-service")
                connection = data / "BEAN LYF" / "ai" / "connection.json"
                env.update(HOME=str(base), XDG_DATA_HOME=str(data), XDG_CONFIG_HOME=str(data),
                           XDG_CACHE_HOME=str(data))
            print("M523 MATRIX: nine independent owner SIGKILL checkpoints recovered")
            return 0
        except Exception as exc:
            (evidence / "recovery-error.json").write_text(json.dumps({"error": str(exc), "trace": trace, "completed": rows if "rows" in locals() else []}, indent=2) + "\n")
            print("M523 MATRIX ERROR: " + str(exc), file=sys.stderr)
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
