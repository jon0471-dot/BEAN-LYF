#!/usr/bin/env python3
"""One real SIGKILL after a journaled Forge write; NOT the ten-boundary gate."""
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
    output = os.environ.get("M523_RECOVERY_EVIDENCE_DIR", "")
    if not Path(godot).is_file() or not os.environ.get("DISPLAY") or not output:
        print("Requires GODOT_BIN, DISPLAY and M523_RECOVERY_EVIDENCE_DIR", file=sys.stderr)
        return 2
    evidence = Path(output)
    evidence.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="bean-m523-recovery-") as temporary:
        base = Path(temporary)
        data = base / "data"
        data.mkdir()
        models = base / "models"
        models.mkdir()
        service_data = base / "service"
        connection = data / "BEAN LYF" / "ai" / "connection.json"
        marker = base / "forge-marker.json"
        env = dict(os.environ, HOME=str(base), XDG_DATA_HOME=str(data), XDG_CONFIG_HOME=str(data),
                   XDG_CACHE_HOME=str(data), M523_RECOVERY_MARKER=str(marker), GODOT_SILENCE_ROOT_WARNING="1")
        service_command = [sys.executable, "-m", "bean_ai", "serve", "--data-dir", str(service_data),
                           "--model-dir", str(models), "--connection-file", str(connection)]
        command = [godot, "--path", str(ROOT / "app"), "--rendering-method", "gl_compatibility",
                   "--script", "res://tests/m523_recovery_probe.gd"]
        trace = []
        service = None
        owner = None
        try:
            def start_service(label):
                nonlocal service
                connection.unlink(missing_ok=True)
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

            before = start_service("before_kill")
            owner = subprocess.Popen(command, cwd=ROOT, env=dict(env, M523_RECOVERY_PHASE="kill"),
                                     stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
            deadline = time.monotonic() + 30
            while time.monotonic() < deadline and owner.poll() is None and not marker.exists():
                time.sleep(.02)
            if not marker.is_file() or owner.poll() is not None:
                raise RuntimeError("Journaled Forge durable marker absent in a live owner")
            checkpoint = json.loads(marker.read_text())
            if checkpoint.get("checkpoint") != "forge_snapshot":
                raise RuntimeError("Wrong checkpoint")
            owner.kill()
            code = owner.wait(timeout=10)
            if code != -signal.SIGKILL:
                raise RuntimeError("Owner was not killed externally: " + str(code))
            trace.append({"stage": "forge_snapshot", "owner_pid": owner.pid,
                          "exit_code": code, "actually_killed": True, "marker": checkpoint})
            stop_service()
            after = start_service("after_kill")
            if before == after:
                raise RuntimeError("Python service token did not rotate")
            states = []
            for number in range(2):
                result = subprocess.run(command, cwd=ROOT, env=dict(env, M523_RECOVERY_PHASE="inspect"),
                                        capture_output=True, text=True, timeout=90)
                if result.returncode or "M523 RECOVERY PROBE: " not in result.stdout:
                    raise RuntimeError(f"Godot recovery restart {number+1} failed: {result.stdout[-3000:]} {result.stderr[-1000:]}")
                state = json.loads(result.stdout.split("M523 RECOVERY PROBE: ", 1)[1].splitlines()[0])
                if state["creature_id"] != checkpoint["creature_id"]:
                    raise RuntimeError("Reconciliation changed creature identity")
                states.append(state)
                trace.append({"stage": "godot_reconciliation", "attempt": number+1,
                              "godot_exit": result.returncode, "state": state})
            if states[0]["operation_id"] != states[1]["operation_id"] or states[0]["event_id"] != states[1]["event_id"]:
                raise RuntimeError("Repeated reconciliation changed operation/event identity")
            stop_service()
            with sqlite3.connect(service_data / "bean-ai.sqlite3") as db:
                integrity = db.execute("PRAGMA integrity_check").fetchone()[0]
                events = db.execute("SELECT creature_id,event_id,sequence FROM creature_events").fetchall()
            if integrity != "ok" or len(events) != 1 or events[0][0] != checkpoint["creature_id"] or events[0][1] != states[0]["event_id"]:
                raise RuntimeError(f"Python identity/event integrity failed: {integrity}, {events}")
            trace.append({"stage": "sqlite_integrity", "integrity": integrity, "events": events})
            matrix = {"schema": 1, "purpose": "single checkpoint of ten: journaled Forge SIGKILL recovery",
                      "checkpoints": [{"checkpoint": "forge_snapshot", "actually_killed": True,
                                       "pre_recovery": checkpoint, "post_restart": states,
                                       "reconciliation": "twice in fresh Godot processes", "recovered": True,
                                       "manual_repair_required": False}], "trace": trace}
            (evidence / "recovery-matrix.json").write_text(json.dumps(matrix, indent=2) + "\n")
            print("M523 RECOVERY: actual SIGKILL after journaled Forge save, two restarts, one SQLite event")
            return 0
        except Exception as exc:
            (evidence / "recovery-error.json").write_text(json.dumps({"error": str(exc), "trace": trace}, indent=2) + "\n")
            print("M523 RECOVERY ERROR: " + str(exc), file=sys.stderr)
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
