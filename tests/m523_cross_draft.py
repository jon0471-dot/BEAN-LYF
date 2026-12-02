#!/usr/bin/env python3
"""Independent-process race across distinct drafts of one canonical creature."""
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
    output = os.environ.get("M523_CROSS_EVIDENCE_DIR", "")
    if not Path(godot).is_file() or not os.environ.get("DISPLAY") or not output:
        return 2
    evidence = Path(output)
    evidence.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="bean-m523-cross-") as temp:
        base = Path(temp)
        data = base / "data"
        data.mkdir()
        models = base / "models"
        models.mkdir()
        connection = data / "BEAN LYF" / "ai" / "connection.json"
        service_data = base / "service"
        env = dict(os.environ, HOME=str(base), XDG_DATA_HOME=str(data), XDG_CONFIG_HOME=str(data),
                   XDG_CACHE_HOME=str(data), GODOT_SILENCE_ROOT_WARNING="1")
        command = [godot, "--path", str(ROOT / "app"), "--rendering-method", "gl_compatibility",
                   "--script", "res://tests/m523_cross_draft.gd"]
        service_command = [sys.executable, "-m", "bean_ai", "serve", "--data-dir", str(service_data),
                           "--model-dir", str(models), "--connection-file", str(connection)]
        service = None
        owners = []
        trace = []
        try:
            service = subprocess.Popen(service_command, cwd=ROOT, env=env,
                                       stdout=subprocess.DEVNULL, stderr=subprocess.STDOUT)
            deadline = time.monotonic() + 15
            while time.monotonic() < deadline and service.poll() is None and not connection.exists():
                time.sleep(.02)
            if not connection.is_file() or service.poll() is not None:
                raise RuntimeError("Python service unavailable")
            seeded = subprocess.run(command, cwd=ROOT, env=dict(env, M523_CROSS_PHASE="seed"),
                                    capture_output=True, text=True, timeout=60)
            if seeded.returncode:
                raise RuntimeError("Draft seed failed: " + seeded.stdout[-1500:])
            barrier = base / "go"
            drafts = ["d8c2c482-2684-45a3-ac24-72191f4a87a1", "d8c2c482-2684-45a3-ac24-72191f4a87a2"]
            for index in range(2):
                ready = base / f"ready-{index}"
                owner = subprocess.Popen(command, cwd=ROOT, env=dict(env, M523_CROSS_PHASE="race",
                    M523_CROSS_READY=str(ready), M523_CROSS_BARRIER=str(barrier), M523_CROSS_DRAFT=drafts[index]),
                    stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
                owners.append(owner)
            deadline = time.monotonic() + 20
            while time.monotonic() < deadline and not all((base / f"ready-{i}").exists() for i in range(2)):
                if any(p.poll() is not None for p in owners):
                    raise RuntimeError("Contender exited before release")
                time.sleep(.02)
            if not all((base / f"ready-{i}").exists() for i in range(2)):
                raise RuntimeError("Independent processes never reached barrier")
            barrier.write_text("go")
            attempts = []
            for owner in owners:
                stdout, _ = owner.communicate(timeout=90)
                if owner.returncode or "CROSS DRAFT ATTEMPT: " not in stdout:
                    raise RuntimeError(f"Contender {owner.pid} failed: {stdout[-2500:]}")
                attempts.append(json.loads(stdout.split("CROSS DRAFT ATTEMPT: ", 1)[1].splitlines()[0]))
            result = subprocess.run(command, cwd=ROOT, env=dict(env, M523_CROSS_PHASE="inspect"),
                                    capture_output=True, text=True, timeout=90)
            if result.returncode or "CROSS DRAFT RESULT: " not in result.stdout:
                raise RuntimeError("Reconciliation failed: " + result.stdout[-2500:])
            state = json.loads(result.stdout.split("CROSS DRAFT RESULT: ", 1)[1].splitlines()[0])
            if len(attempts) != 2 or len({attempt["draft_id"] for attempt in attempts}) != 2:
                raise RuntimeError("Two distinct drafts were not submitted")
            if state["states"].count("COMPLETED") != 1 or state["states"].count("REPAIR_REQUIRED") != 1:
                raise RuntimeError("Expected one approved operation and one repair-required conflict: " + json.dumps({"attempts": attempts, "state": state}))
            resolution = subprocess.run(command, cwd=ROOT, env=dict(env, M523_CROSS_PHASE="resolve"),
                                        capture_output=True, text=True, timeout=90)
            if resolution.returncode or "CROSS DRAFT RESOLVED: " not in resolution.stdout:
                raise RuntimeError(f"Explicit resolution failed (exit={resolution.returncode}): stdout={resolution.stdout[-4500:]} stderr={resolution.stderr[-2000:]}")
            resolved = json.loads(resolution.stdout.split("CROSS DRAFT RESOLVED: ", 1)[1].splitlines()[0])
            if resolved["revision"] != 3 or resolved["creature_id"] != state["creature_id"]:
                raise RuntimeError("Resolved draft lost canonical identity or next revision")
            service.terminate()
            service.wait(timeout=10)
            if service.returncode:
                raise RuntimeError("Service did not stop cleanly")
            service = None
            with sqlite3.connect(service_data / "bean-ai.sqlite3") as db:
                integrity = db.execute("PRAGMA integrity_check").fetchone()[0]
                events = db.execute("SELECT creature_id,event_id FROM creature_events").fetchall()
            if integrity != "ok" or len(events) != 3 or {event[0] for event in events} != {state["creature_id"]} or len({event[1] for event in events}) != 3:
                raise RuntimeError(f"Expected original and one approved update event: {integrity}, {events}")
            trace = {"schema": 1, "process_pids": [x["pid"] for x in attempts], "attempts": attempts,
                     "reconciled": state, "explicit_resolution": resolved, "sqlite_integrity": integrity, "events": events,
                     "one_next_revision": True}
            if len(set(trace["process_pids"])) != 2:
                raise RuntimeError("Contenders were not independent processes")
            (evidence / "cross-draft.json").write_text(json.dumps(trace, indent=2) + "\n")
            print("M523 CROSS DRAFT: one winner and one preserved conflicting draft")
            return 0
        except Exception as exc:
            (evidence / "cross-draft-error.json").write_text(json.dumps({"error": str(exc), "trace": trace}, indent=2) + "\n")
            print("CROSS DRAFT ERROR: " + str(exc), file=sys.stderr)
            return 1
        finally:
            for owner in owners:
                if owner.poll() is None:
                    owner.kill()
                    owner.wait(timeout=10)
            if service is not None and service.poll() is None:
                service.terminate()
                service.wait(timeout=10)


if __name__ == "__main__":
    raise SystemExit(main())
