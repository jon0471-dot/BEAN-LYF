"""Send CTRL+BREAK to a disposable bean-ai chat process after its first streamed token."""
from __future__ import annotations

import argparse
import os
import shutil
import signal
import subprocess
import sys
import threading
import time
from pathlib import Path


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--data-dir", required=True)
    parser.add_argument("--model-dir", required=True)
    parser.add_argument("--llama-server", required=True)
    parser.add_argument("--conversation-id", required=True)
    parser.add_argument("--prompt", default="Write a long answer explaining the alphabet one letter at a time.")
    parser.add_argument("--device-mode", choices=("cpu", "cuda"), default="cuda")
    parser.add_argument("--gpu-layers", required=True, type=int)
    parser.add_argument("--device-index", type=int, default=0)
    parser.add_argument("--context-size", type=int, default=4096)
    parser.add_argument("--timeout", type=float, default=300.0)
    parser.add_argument("--verification-dir", required=True)
    args = parser.parse_args()
    if os.name != "nt" or not hasattr(signal, "CTRL_BREAK_EVENT"):
        parser.error("This cancellation check requires Windows CTRL+BREAK support.")
    if not 0 <= args.gpu_layers <= 10_000 or not 0 <= args.device_index <= 31:
        parser.error("--gpu-layers must be 0..10000 and --device-index must be 0..31.")
    if (args.device_mode == "cpu" and args.gpu_layers != 0) or (args.device_mode == "cuda" and args.gpu_layers < 1):
        parser.error("CPU mode requires --gpu-layers 0; CUDA mode requires a positive layer count.")
    for path in (args.data_dir, args.model_dir, args.llama_server, args.verification_dir):
        if not Path(path).exists():
            parser.error(f"Required path does not exist: {path}")
    cli = shutil.which("bean-ai")
    if not cli:
        parser.error("bean-ai is not installed or is not on PATH.")
    verification = Path(args.verification_dir).resolve()
    verification.mkdir(parents=True, exist_ok=True)
    stamp = time.strftime("%Y%m%dT%H%M%SZ", time.gmtime())
    stdout_path = verification / f"cancel-{stamp}.stdout.txt"
    stderr_path = verification / f"cancel-{stamp}.stderr.txt"
    command = [
        cli, "chat", "--data-dir", str(Path(args.data_dir).resolve()),
        "--model-dir", str(Path(args.model_dir).resolve()),
        "--llama-server", str(Path(args.llama_server).resolve()),
        "--device-mode", args.device_mode, "--gpu-layers", str(args.gpu_layers),
        "--device-index", str(args.device_index), "--context-size", str(args.context_size),
        "--runtime-log-dir", str(verification),
        "--conversation-id", args.conversation_id, "--model-id", "riishe-qwen35-9b-q4km",
        "--prompt", args.prompt, "--max-tokens", "2048", "--timeout", str(args.timeout),
    ]
    if not (Path(args.llama_server).is_file() and Path(args.llama_server).name.lower() == "llama-server.exe"):
        parser.error("--llama-server must identify the verified local llama-server.exe.")
    process = subprocess.Popen(
        command, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
        creationflags=subprocess.CREATE_NEW_PROCESS_GROUP, bufsize=0,
    )
    first_token = threading.Event()
    signal_sent = threading.Event()
    started = time.monotonic()

    def relay_stdout() -> None:
        assert process.stdout is not None
        with stdout_path.open("xb") as log:
            while chunk := process.stdout.read(4096):
                if not first_token.is_set():
                    first_token.set()
                    try:
                        process.send_signal(signal.CTRL_BREAK_EVENT)
                        signal_sent.set()
                    except OSError as exc:
                        sys.stderr.write(f"Could not send CTRL+BREAK: {exc}\n")
                log.write(chunk)
                log.flush()
                sys.stdout.buffer.write(chunk)
                sys.stdout.buffer.flush()

    def save_stderr() -> None:
        assert process.stderr is not None
        with stderr_path.open("xb") as log:
            while chunk := process.stderr.read(4096):
                log.write(chunk)
                log.flush()

    out_thread = threading.Thread(target=relay_stdout, daemon=True)
    err_thread = threading.Thread(target=save_stderr, daemon=True)
    out_thread.start()
    err_thread.start()
    try:
        exit_code = process.wait(timeout=args.timeout + 240)
    except subprocess.TimeoutExpired:
        print("Timed out waiting for graceful CTRL+BREAK cleanup; process was not force-killed.", file=sys.stderr)
        print(f"chat pid={process.pid}; inspect local logs: {stdout_path} {stderr_path}", file=sys.stderr)
        return 4
    out_thread.join(timeout=10)
    err_thread.join(timeout=10)
    if not first_token.is_set() or not signal_sent.is_set():
        print("Cancellation test did not reach a real streamed model token; this is not cancellation evidence.", file=sys.stderr)
        return 3
    elapsed = round(time.monotonic() - started, 3)
    record = verification / f"cancel-{stamp}.result.txt"
    with record.open("x", encoding="utf-8") as stream:
        stream.write(f"chat_pid={process.pid}\nexit_code={exit_code}\nctrl_break_sent=true\n")
        stream.write(f"elapsed_seconds={elapsed}\nstdout_log={stdout_path}\nstderr_log={stderr_path}\n")
    print(f"CTRL+BREAK delivered after a real token; chat process exited {exit_code} in {elapsed}s.")
    print(f"Cancellation logs: {stdout_path}, {stderr_path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
