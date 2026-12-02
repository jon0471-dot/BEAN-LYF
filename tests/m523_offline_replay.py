#!/usr/bin/env python3
"""Durable offline approval outbox, fresh sender/receiver and repeat restart."""
from __future__ import annotations
import json
import os
from pathlib import Path
import sqlite3
import subprocess
import sys
import tempfile
import time

ROOT = Path(__file__).resolve().parents[1]


def main() -> int:
    godot = os.environ.get("GODOT_BIN", "")
    output = os.environ.get("M523_OFFLINE_EVIDENCE_DIR", "")
    if not Path(godot).is_file() or not os.environ.get("DISPLAY") or not output:
        return 2
    evidence = Path(output)
    evidence.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="bean-m523-offline-") as temp:
        base = Path(temp)
        data = base / "data"
        data.mkdir()
        models = base / "models"
        models.mkdir()
        service_data = base / "service"
        connection = data / "BEAN LYF" / "ai" / "connection.json"
        env = dict(os.environ, HOME=str(base), XDG_DATA_HOME=str(data), XDG_CONFIG_HOME=str(data),
                   XDG_CACHE_HOME=str(data), GODOT_SILENCE_ROOT_WARNING="1")
        command = [godot, "--path", str(ROOT / "app"), "--rendering-method", "gl_compatibility",
                   "--script", "res://tests/m523_offline_replay.gd"]
        service_command = [sys.executable, "-m", "bean_ai", "serve", "--data-dir", str(service_data),
                           "--model-dir", str(models), "--connection-file", str(connection)]
        service = None
        rows = []
        try:
            def inspect(phase):
                result = subprocess.run(command, cwd=ROOT, env=dict(env, M523_OFFLINE_PHASE=phase),
                                        capture_output=True, text=True, timeout=90)
                if result.returncode or "M523 OFFLINE ROW: " not in result.stdout:
                    raise RuntimeError(f"{phase}: sender failed: {result.stdout[-2400:]} {result.stderr[-600:]}")
                row = json.loads(result.stdout.split("M523 OFFLINE ROW: ", 1)[1].splitlines()[0])
                rows.append({"sender_exit": result.returncode, "row": row})
                return row
            before = inspect("offline")
            if connection.exists():
                raise RuntimeError("Offline sender unexpectedly had a receiver connection")
            service = subprocess.Popen(service_command, cwd=ROOT, env=env,
                                       stdout=subprocess.DEVNULL, stderr=subprocess.STDOUT)
            deadline = time.monotonic() + 15
            while time.monotonic() < deadline and service.poll() is None and not connection.exists():
                time.sleep(.02)
            if not connection.is_file() or service.poll() is not None:
                raise RuntimeError("Python receiver failed to start")
            after = inspect("reconnected")
            again = inspect("repeat_reconciliation")
            if any(row[key] != before[key] for row in [after, again] for key in ("creature_id", "operation_id", "event_id")) or after != again:
                raise RuntimeError("Reconnect changed stable identity, revision or final journal state")
            service.terminate()
            service.wait(timeout=10)
            if service.returncode:
                raise RuntimeError("Receiver did not stop cleanly")
            service = None
            with sqlite3.connect(service_data / "bean-ai.sqlite3") as db:
                integrity = db.execute("PRAGMA integrity_check").fetchone()[0]
                events = db.execute("SELECT creature_id,event_id,sequence FROM creature_events").fetchall()
            if integrity != "ok" or len(events) != 1 or events[0][:2] != (after["creature_id"], after["event_id"]):
                raise RuntimeError(f"Receiver side effect duplicated or corrupt: {integrity}, {events}")
            report = {"schema": 1, "rows": rows, "sqlite_integrity": integrity,
                      "events": events, "recovered": True, "sender_processes": 3}
            (evidence / "offline-replay.json").write_text(json.dumps(report, indent=2) + "\n")
            print("M523 OFFLINE: pending event delivered once after separate sender/receiver restart")
            return 0
        except Exception as exc:
            (evidence / "offline-error.json").write_text(json.dumps({"error": str(exc), "rows": rows}, indent=2) + "\n")
            print("M523 OFFLINE ERROR: " + str(exc), file=sys.stderr)
            return 1
        finally:
            if service is not None and service.poll() is None:
                service.terminate()
                service.wait(timeout=10)


if __name__ == "__main__":
    raise SystemExit(main())
