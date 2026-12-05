"""Exercise the frozen worker through its real stdin/stdout contract on Windows."""
from __future__ import annotations

import json
import subprocess
import sys
import tempfile
from pathlib import Path


def main() -> int:
    if len(sys.argv) != 2:
        print("usage: smoke_riishe_worker.py <worker-executable>", file=sys.stderr)
        return 2

    worker = Path(sys.argv[1]).resolve()
    if not worker.is_file():
        print(f"Packaged worker not found: {worker}", file=sys.stderr)
        return 2

    with tempfile.TemporaryDirectory(prefix="bean-lyf-worker-smoke-") as folder:
        root = Path(folder)
        frames = [
            {"id": "status", "method": "status", "params": {}},
            {
                "id": "history",
                "method": "history.list",
                "params": {"history_consent": False},
            },
            {
                "id": "chat",
                "method": "chat.start",
                "params": {
                    "conversation_id": "smoke-test",
                    "prompt": "This must not produce a simulated answer.",
                    "history_consent": False,
                },
            },
        ]
        payload = "".join(json.dumps(frame) + "\\n" for frame in frames)
        process = subprocess.run(
            [
                str(worker),
                "--data-dir",
                str(root / "data"),
                "--model-dir",
                str(root / "models"),
            ],
            input=payload,
            text=True,
            capture_output=True,
            timeout=45,
            check=False,
        )
        if process.returncode != 0:
            print("Packaged worker exited unsuccessfully.", file=sys.stderr)
            print(process.stderr[-4000:], file=sys.stderr)
            return 1

        try:
            responses = [json.loads(line) for line in process.stdout.splitlines()]
        except json.JSONDecodeError as error:
            print(f"Packaged worker returned invalid JSONL: {error}", file=sys.stderr)
            return 1
        if [item.get("id") for item in responses] != ["status", "history", "chat"]:
            print("Packaged worker did not answer every request in order.", file=sys.stderr)
            return 1

        status, history, chat = [item.get("result", {}) for item in responses]
        if status.get("available") is not False:
            print("Smoke environment unexpectedly reports a usable model.", file=sys.stderr)
            return 1
        if history.get("status") != "denied":
            print("Worker did not enforce the history-consent boundary.", file=sys.stderr)
            return 1
        if chat.get("status") != "unavailable" or chat.get("request_id"):
            print("Worker did not report missing model inference honestly.", file=sys.stderr)
            return 1
        print("Packaged worker pipe, status, consent gate and no-model behavior passed.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
