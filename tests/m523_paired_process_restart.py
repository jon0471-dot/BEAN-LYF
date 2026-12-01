#!/usr/bin/env python3
"""Run the M5.2.3 disposable Godot + Python paired-process restart acceptance.

Requires official Godot 4.7.2 and a real display (the workflow supplies Xvfb).
All BEAN LYF and Python data is isolated under a temporary directory.
"""
from __future__ import annotations

import hashlib
import json
import os
from pathlib import Path
import sqlite3
import subprocess
import sys
import tempfile
import time

ROOT = Path(__file__).resolve().parents[1]
APP = ROOT / "app"


def main() -> int:
    godot = os.environ.get("GODOT_BIN")
    if not godot or not Path(godot).is_file():
        print("ERROR: GODOT_BIN must point to the verified official Godot executable", file=sys.stderr)
        return 2
    if os.name != "posix" or not os.environ.get("DISPLAY"):
        print("ERROR: paired GUI restart requires POSIX and an active display (use Xvfb)", file=sys.stderr)
        return 2
    evidence_raw = os.environ.get("M523_RESTART_EVIDENCE_DIR", "")
    if not evidence_raw:
        print("ERROR: M523_RESTART_EVIDENCE_DIR is required", file=sys.stderr)
        return 2
    evidence = Path(evidence_raw)
    evidence.mkdir(parents=True, exist_ok=True)
    trace: list[dict[str, object]] = []
    with tempfile.TemporaryDirectory(prefix="bean-lyf-m523-paired-restart-") as temporary:
        base = Path(temporary)
        data_home = base / "godot-data"
        data_home.mkdir()
        godot_user = data_home / "BEAN LYF"
        connection_file = godot_user / "ai" / "connection.json"
        manifest = base / "acceptance-manifest.json"
        service_data = base / "python-service-data"
        models = base / "empty-models"
        models.mkdir()
        service_log = (evidence / "python-service.log").open("w", encoding="utf-8")
        godot_log_path = evidence / "godot-process-phases.log"
        common_env = os.environ.copy()
        common_env.update({
            "HOME": str(base / "home"),
            "XDG_DATA_HOME": str(data_home),
            "XDG_CONFIG_HOME": str(base / "godot-config"),
            "XDG_CACHE_HOME": str(base / "godot-cache"),
            "M523_RESTART_MANIFEST": str(manifest),
            "GODOT_SILENCE_ROOT_WARNING": "1",
        })
        Path(common_env["HOME"]).mkdir()
        Path(common_env["XDG_CONFIG_HOME"]).mkdir()
        Path(common_env["XDG_CACHE_HOME"]).mkdir()
        service_command = [
            sys.executable, "-m", "bean_ai", "serve", "--data-dir", str(service_data),
            "--model-dir", str(models), "--connection-file", str(connection_file),
        ]
        server = None
        try:
            def start_service(label: str):
                nonlocal server
                server = subprocess.Popen(
                    service_command, cwd=ROOT, env=common_env, stdout=service_log,
                    stderr=subprocess.STDOUT, text=True,
                )
                trace.append({"boundary": label, "process": "python", "pid": server.pid, "started": True})
                deadline = time.monotonic() + 12
                while time.monotonic() < deadline and server.poll() is None and not connection_file.is_file():
                    time.sleep(0.025)
                if server.poll() is not None or not connection_file.is_file():
                    raise RuntimeError(f"Python service did not publish connection metadata at {label}")
                metadata = json.loads(connection_file.read_text(encoding="utf-8"))
                token_hash = hashlib.sha256(str(metadata.get("token", "")).encode()).hexdigest()
                trace[-1]["connection_token_sha256"] = token_hash
                return token_hash

            def stop_service(label: str):
                nonlocal server
                if server is None:
                    raise RuntimeError("Python service process was not running")
                process = server
                process.terminate()
                try:
                    code = process.wait(timeout=12)
                except subprocess.TimeoutExpired:
                    process.kill()
                    process.wait(timeout=5)
                    raise RuntimeError(f"Python service failed to shut down normally at {label}")
                trace.append({"boundary": label, "process": "python", "pid": process.pid,
                              "exited": process.poll() is not None, "exit_code": code})
                if code != 0 or connection_file.exists():
                    raise RuntimeError(f"Python service shutdown/connection cleanup failed at {label}: {code}")
                server = None

            def run_godot(phase: str):
                env = common_env.copy()
                env["M523_RESTART_PHASE"] = phase
                command = [
                    godot, "--path", str(APP), "--rendering-method", "gl_compatibility",
                    "--script", "res://tests/m523_paired_process_restart.gd",
                ]
                process = subprocess.Popen(
                    command, cwd=ROOT, env=env, stdout=subprocess.PIPE,
                    stderr=subprocess.STDOUT, text=True,
                )
                try:
                    output, _ = process.communicate(timeout=120)
                except subprocess.TimeoutExpired:
                    process.terminate()
                    try:
                        process.wait(timeout=8)
                    except subprocess.TimeoutExpired:
                        process.kill()
                        process.wait(timeout=5)
                    output, _ = process.communicate()
                    godot_log_path.open("a", encoding="utf-8").write(output)
                    raise RuntimeError(f"Godot phase {phase} exceeded 120 seconds")
                with godot_log_path.open("a", encoding="utf-8") as log:
                    log.write(f"\n=== phase={phase} pid={process.pid} exit={process.returncode} ===\n")
                    log.write(output)
                trace.append({"boundary": phase, "process": "godot", "pid": process.pid,
                              "exited": process.poll() is not None, "exit_code": process.returncode})
                if process.returncode != 0:
                    print(f"Godot phase {phase} stdout/stderr follows:", file=sys.stderr)
                    diagnostic_lines = [line for line in output.splitlines()
                                        if "FAIL:" in line or "RESTART LIFE RENDER TRACE:" in line
                                        or "M5.2.3 PAIRED" in line]
                    print("\n".join(diagnostic_lines[-40:]), file=sys.stderr)
                    print("Last process output:\n" + output[-1500:], file=sys.stderr)
                    raise RuntimeError(f"Godot phase {phase} failed; see {godot_log_path}")

            token_1 = start_service("initial-start")
            run_godot("prepare")
            stop_service("shutdown-after-draft")
            if not manifest.is_file():
                raise RuntimeError("Godot did not persist the draft restart manifest")

            token_2 = start_service("restart-before-draft-recovery")
            if token_1 == token_2:
                raise RuntimeError("Python service restart unexpectedly reused its bearer token")
            run_godot("recover-and-approve")
            stop_service("shutdown-after-approval")

            token_3 = start_service("restart-before-approved-creature-recovery")
            if token_2 == token_3:
                raise RuntimeError("second Python restart unexpectedly reused its bearer token")
            run_godot("verify-after-second-restart")
            stop_service("final-shutdown")

            final_manifest = json.loads(manifest.read_text(encoding="utf-8"))
            creature_id = str(final_manifest.get("creature_id", ""))
            if not creature_id or not final_manifest.get("final_verified"):
                raise RuntimeError("Godot final phase did not confirm the approved identity")
            database = service_data / "bean-ai.sqlite3"
            with sqlite3.connect(database) as db:
                brain = db.execute(
                    "SELECT last_sequence FROM creature_brains WHERE creature_id=?", (creature_id,),
                ).fetchone()
                events = db.execute(
                    "SELECT COUNT(*), COUNT(DISTINCT event_id), COUNT(DISTINCT sequence) "
                    "FROM creature_events WHERE creature_id=?", (creature_id,),
                ).fetchone()
            if brain is None or int(brain[0]) != 1 or events != (1, 1, 1):
                raise RuntimeError(f"SQLite restart evidence mismatch: brain={brain}, events={events}")
            trace.append({"boundary": "sqlite-after-final-stop", "database": str(database),
                          "creature_id": creature_id, "last_sequence": int(brain[0]),
                          "event_rows": int(events[0]), "distinct_event_ids": int(events[1]),
                          "distinct_sequences": int(events[2])})
            (evidence / "paired-process-trace.json").write_text(
                json.dumps({"process_boundaries": trace, "manifest": final_manifest}, indent=2),
                encoding="utf-8",
            )
            print(json.dumps({"result": "passed", "creature_id": creature_id,
                              "godot_user_data": str(godot_user), "process_boundaries": len(trace),
                              "sqlite_events": events[0]}, sort_keys=True))
            return 0
        except Exception as exc:
            (evidence / "paired-process-trace.json").write_text(
                json.dumps({"error": str(exc), "process_boundaries": trace}, indent=2),
                encoding="utf-8",
            )
            print(f"ERROR: {exc}", file=sys.stderr)
            return 1
        finally:
            if server is not None and server.poll() is None:
                server.terminate()
                try:
                    server.wait(timeout=8)
                except subprocess.TimeoutExpired:
                    server.kill()
                    server.wait(timeout=5)
            service_log.close()


if __name__ == "__main__":
    raise SystemExit(main())
