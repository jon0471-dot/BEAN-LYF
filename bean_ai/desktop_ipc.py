"""Private bounded JSONL child protocol for the Tauri desktop (no HTTP server).

Only the owning parent receives stdout. stderr never carries user prompts or tokens.
A missing model is unavailable, never replaced with a simulated response.
"""
from __future__ import annotations

import argparse
import asyncio
import json
import os
import sys
import uuid
from pathlib import Path
from typing import Any, BinaryIO

from .core import AppConfig
from .runtime import InferenceCancelled
from .system import LocalAIPlatform

MAX_LINE = 65536
MAX_EVENTS = 1024
MAX_RESULT = 262144


class DesktopProtocol:
    def __init__(self, platform: LocalAIPlatform):
        self.platform = platform
        self.jobs: dict[str, dict[str, Any]] = {}

    async def dispatch(self, method: str, params: dict[str, Any]) -> dict[str, Any]:
        if method == "status" and not params:
            return self.platform._rpc_riishe_status({})
        if method == "history.list":
            result = self.platform._rpc_conversations_list(params)
            if result.get("status") == "success":
                result["conversations"] = result["conversations"][:50]
            return result
        if method == "history.get":
            return self.platform._rpc_conversation_get(params)
        if method == "history.delete":
            return self.platform._rpc_conversation_delete(params)
        if method == "chat.start":
            if set(params) != {"conversation_id", "prompt", "history_consent"}:
                return {"status": "error", "error": "Unsupported chat request fields"}
            cid, prompt, consent = (params[key] for key in ("conversation_id", "prompt", "history_consent"))
            if (not isinstance(cid, str) or not 1 <= len(cid) <= 96 or not isinstance(prompt, str)
                    or not prompt.strip() or len(prompt.encode("utf-8")) > MAX_LINE - 512
                    or type(consent) is not bool):
                return {"status": "error", "error": "Invalid bounded chat request"}
            status = self.platform._rpc_riishe_status({})
            if not status["available"]:
                return {"status": "unavailable", "error": status["reason"]}
            if len(self.jobs) >= 32:
                return {"status": "busy", "error": "Too many chat requests; close completed sessions"}
            request_id = uuid.uuid4().hex
            job: dict[str, Any] = {"status": "running", "events": [], "cursor": 0,
                                   "cancel": asyncio.Event(), "error": ""}
            self.jobs[request_id] = job
            job["task"] = asyncio.create_task(self._generate(job, cid, prompt, consent))
            return {"status": "accepted", "request_id": request_id}
        if method in {"chat.poll", "chat.cancel", "chat.close"}:
            if set(params) != {"request_id"} or not isinstance(params.get("request_id"), str):
                return {"status": "error", "error": "Invalid request ID"}
            key = params["request_id"]
            job = self.jobs.get(key)
            if job is None:
                return {"status": "error", "error": "Unknown request ID"}
            if method == "chat.poll":
                # A bounded batch is removed after delivery; no unbounded polling history.
                batch = job["events"][:16]
                del job["events"][:len(batch)]
                return {"status": job["status"], "events": batch,
                        "has_more": bool(job["events"]), "error": job["error"]}
            if method == "chat.cancel":
                job["cancel"].set()
                return {"status": "cancelling" if job["status"] == "running" else job["status"]}
            if job["status"] == "running":
                job["cancel"].set()
                try:
                    await asyncio.wait_for(job["task"], timeout=5)
                except TimeoutError:
                    job["task"].cancel()
                    await asyncio.gather(job["task"], return_exceptions=True)
            del self.jobs[key]
            return {"status": "closed"}
        return {"status": "error", "error": "Unknown or unauthorized method"}

    async def _generate(self, job: dict[str, Any], cid: str, prompt: str, consent: bool) -> None:
        output_size = 0
        try:
            async for event in self.platform.stream_chat(
                conversation_id=cid, prompt=prompt, user_approved_history=consent,
                cancel=job["cancel"], max_tokens=512,
            ):
                if job["cancel"].is_set():
                    raise InferenceCancelled("Stopped")
                if event.kind not in {"started", "token", "done"}:
                    continue
                text = event.text if event.kind == "token" else ""
                output_size += len(text.encode("utf-8"))
                if output_size > MAX_RESULT or len(job["events"]) >= MAX_EVENTS:
                    job["cancel"].set()
                    raise ValueError("Chat output exceeds desktop safety limits")
                chunks = [text[offset:offset + 2048] for offset in range(0, len(text), 2048)] if text else [""]
                for chunk in chunks:
                    if len(job["events"]) >= MAX_EVENTS:
                        job["cancel"].set()
                        raise ValueError("Chat event queue exceeds desktop safety limits")
                    job["events"].append({"kind": event.kind, "text": chunk,
                                          "model_id": event.model_id,
                                          "memory_persisted": event.metadata.get("memory_persisted", False)})
                if event.kind == "done":
                    job["status"] = "completed"
            if job["status"] == "running":
                raise RuntimeError("Generation ended without completion")
        except (InferenceCancelled, asyncio.CancelledError):
            job["status"] = "cancelled"
            job["error"] = "Generation stopped"
        except Exception:  # noqa: BLE001 - do not put model paths, prompts or credentials on the wire
            job["status"] = "failed"
            job["error"] = "Local inference failed; check the installed model and runtime"

    async def close(self) -> None:
        for job in self.jobs.values():
            job["cancel"].set()
            if job.get("task") and not job["task"].done():
                job["task"].cancel()
        await asyncio.gather(*(job["task"] for job in self.jobs.values() if job.get("task")),
                             return_exceptions=True)
        await self.platform.close()


async def serve(reader: BinaryIO, writer: BinaryIO, protocol: DesktopProtocol) -> None:
    try:
        while True:
            line = await asyncio.to_thread(reader.readline, MAX_LINE + 1)
            if not line:
                break
            if len(line) > MAX_LINE or not line.endswith(b"\n"):
                break  # Treat oversized input as a fatal protocol error, never desynchronize.
            try:
                frame = json.loads(line)
                if (not isinstance(frame, dict) or set(frame) != {"id", "method", "params"}
                        or not isinstance(frame["id"], str) or not 1 <= len(frame["id"]) <= 64
                        or not isinstance(frame["method"], str) or not isinstance(frame["params"], dict)):
                    raise ValueError("Invalid envelope")
                result = await protocol.dispatch(frame["method"], frame["params"])
                response = {"id": frame["id"], "result": result}
            except (ValueError, TypeError, UnicodeError, json.JSONDecodeError):
                response = {"id": "", "result": {"status": "error", "error": "Invalid request"}}
            payload = json.dumps(response, ensure_ascii=False, allow_nan=False).encode("utf-8") + b"\n"
            if len(payload) > MAX_LINE:
                payload = (json.dumps({"id": response["id"], "result":
                    {"status": "error", "error": "Response exceeds private pipe limit"}}).encode() + b"\n")
            writer.write(payload)
            writer.flush()
    finally:
        await protocol.close()


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--data-dir", type=Path, required=True)
    parser.add_argument("--model-dir", type=Path, required=True)
    parser.add_argument("--llama-cli", type=Path)
    args = parser.parse_args()
    os.environ["BEAN_RIISHE_PROVIDER"] = "local"
    platform = LocalAIPlatform(AppConfig(args.data_dir, (args.model_dir,)), llama_cli=args.llama_cli)

    async def run() -> None:
        await platform.start()
        await serve(sys.stdin.buffer, sys.stdout.buffer, DesktopProtocol(platform))

    try:
        asyncio.run(run())
    except Exception:  # noqa: BLE001 - child only emits a generic startup failure to stderr
        print("RIISHE desktop worker could not start; check local setup", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
