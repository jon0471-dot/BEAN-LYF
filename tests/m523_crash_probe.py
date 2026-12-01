#!/usr/bin/env python3
"""Isolated *diagnostic* crash probe; does not constitute approval recovery.

The owner Godot process is SIGKILLed independently after a durable Forge save.
The separate Python service and Godot process are restarted against the same
throwaway data. The expected orphan demonstrates why a journal is required.
"""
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
    output_dir = os.environ.get("M523_CRASH_PROBE_EVIDENCE_DIR", "")
    if not Path(godot).is_file() or not os.environ.get("DISPLAY") or not output_dir:
        print("Requires GODOT_BIN, DISPLAY and M523_CRASH_PROBE_EVIDENCE_DIR", file=sys.stderr)
        return 2
    evidence = Path(output_dir)
    evidence.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="bean-m523-crash-diagnostic-") as temporary:
        base = Path(temporary)
        data = base / "data"
        data.mkdir()
        service_data = base / "service"
        models = base / "models"
        models.mkdir()
        connection = data / "BEAN LYF" / "ai" / "connection.json"
        marker = base / "forge-checkpoint.json"
        environment = dict(os.environ, XDG_DATA_HOME=str(data), XDG_CONFIG_HOME=str(data),
                           XDG_CACHE_HOME=str(data), HOME=str(base),
                           M523_PROBE_MARKER=str(marker), GODOT_SILENCE_ROOT_WARNING="1")
        service_command = [sys.executable, "-m", "bean_ai", "serve", "--data-dir", str(service_data),
                           "--model-dir", str(models), "--connection-file", str(connection)]
        trace = []
        service = None
        try:
            def start_service(label):
                nonlocal service
                service = subprocess.Popen(service_command, cwd=ROOT, env=environment,
                                           stdout=subprocess.DEVNULL, stderr=subprocess.STDOUT)
                deadline = time.monotonic() + 15
                while time.monotonic() < deadline and service.poll() is None and not connection.is_file():
                    time.sleep(.02)
                if not connection.is_file() or service.poll() is not None:
                    raise RuntimeError("Python service did not start at " + label)
                token = hashlib.sha256(json.loads(connection.read_text())["token"].encode()).hexdigest()
                trace.append({"stage": label, "service_pid": service.pid, "token_sha256": token})
                return token

            def stop_service():
                nonlocal service
                service.terminate()
                service.wait(timeout=10)
                if service.returncode != 0:
                    raise RuntimeError("Service did not stop cleanly")
                service = None

            token_before = start_service("before_crash")
            command = [godot, "--path", str(ROOT / "app"), "--rendering-method", "gl_compatibility",
                       "--script", "res://tests/m523_crash_probe.gd"]
            owner = subprocess.Popen(command, cwd=ROOT, env=dict(environment, M523_PROBE_PHASE="kill"),
                                     stdout=subprocess.DEVNULL, stderr=subprocess.STDOUT)
            deadline = time.monotonic() + 25
            while time.monotonic() < deadline and owner.poll() is None and not marker.is_file():
                time.sleep(.02)
            if not marker.is_file() or owner.poll() is not None:
                raise RuntimeError("Forge checkpoint was not persisted in a live owner process")
            checkpoint = json.loads(marker.read_text())
            if checkpoint.get("checkpoint") != "forge_snapshot":
                raise RuntimeError("Incorrect checkpoint marker")
            owner.kill()  # independent controller, real SIGKILL; no graceful compensation
            code = owner.wait(timeout=10)
            if code != -signal.SIGKILL:
                raise RuntimeError("Owner was not SIGKILLed: " + str(code))
            trace.append({"stage": "forge_snapshot", "owner_pid": owner.pid,
                          "checkpoint": checkpoint, "owner_exit_code": code, "actually_killed": True})
            stop_service()
            token_after = start_service("after_crash")
            if token_before == token_after:
                raise RuntimeError("Python service did not rotate connection token")
            for attempt in range(2):
                result = subprocess.run(command, cwd=ROOT,
                                        env=dict(environment, M523_PROBE_PHASE="inspect"),
                                        capture_output=True, text=True, timeout=60)
                if result.returncode != 0 or "M523 CRASH DIAGNOSTIC:" not in result.stdout:
                    raise RuntimeError(f"Restart probe {attempt} failed: {result.stdout[-2500:]} {result.stderr[-1000:]}")
                row = json.loads(result.stdout.split("M523 CRASH DIAGNOSTIC: ", 1)[1].splitlines()[0])
                trace.append({"stage": "godot_restart_inspection", "attempt": attempt + 1,
                              "exit_code": result.returncode, "state": row})
            stop_service()
            sqlite_file = service_data / "bean-ai.sqlite3"
            with sqlite3.connect(sqlite_file) as db:
                integrity = db.execute("PRAGMA integrity_check").fetchone()[0]
                event_count = db.execute("SELECT COUNT(*) FROM creature_events").fetchone()[0]
            if integrity != "ok" or event_count != 0:
                raise RuntimeError(f"Unexpected service SQLite state: {integrity}, events={event_count}")
            trace.append({"stage": "sqlite_integrity", "integrity": integrity, "events": event_count})
            matrix = {"schema": 1, "purpose": "diagnostic: NOT recovery acceptance", "checkpoints": [
                {"checkpoint": "forge_snapshot", "store": "Forge", "actually_killed": True,
                 "pre_recovery": checkpoint, "post_restart": trace[-3]["state"],
                 "reconciliation": "none exists", "recovered": False,
                 "manual_repair_required": True, "evidence": "trace"}],
                      "trace": trace}
            (evidence / "crash-probe-matrix.json").write_text(json.dumps(matrix, indent=2) + "\n")
            print("DIAGNOSTIC: SIGKILL after Forge save leaves an orphan; no recovery exists")
            return 0
        except Exception as exc:
            (evidence / "crash-probe-error.json").write_text(json.dumps({"error": str(exc), "trace": trace}, indent=2))
            print("CRASH PROBE ERROR: " + str(exc), file=sys.stderr)
            return 1
        finally:
            if service is not None and service.poll() is None:
                service.terminate()
                service.wait(timeout=10)


if __name__ == "__main__":
    raise SystemExit(main())
