"""Private bounded JSONL child protocol for the Tauri desktop (no HTTP server).

Only the owning parent receives stdout. stderr never carries user prompts or tokens.
A missing model is unavailable, never replaced with a simulated response.
"""
from __future__ import annotations

import argparse
import asyncio
import json
import os
import stat
import sys
import uuid
from collections import OrderedDict
from pathlib import Path
from typing import Any, BinaryIO

from .core import AppConfig
from .creation_draft import parse_model_draft
from .llama_server import LlamaCppServerConfig
from .model_lock import MODEL_FILENAME, MODEL_REVISION, MODEL_SHA256
from .image_runtime import CreatureVisualBrief, ImageModelLock, ImageProgress, ImageResult, ImageRequest
from .runtime import InferenceCancelled
from .specialists import SPECIALISTS
from .system import LocalAIPlatform

MAX_LINE = 65536
MAX_EVENTS = 1024
MAX_RESULT = 262144
MAX_IMAGE_EVENTS = 128
CREATION_SYSTEM = (
    "You are RIISHE, BEAN LYF's local companion creation guide. Discuss the user's idea "
    "and ask one relevant follow-up question at a time when details are missing. "
    "Keep their evolving name, appearance, personality, and purpose in mind. "
    "Do not claim another specialist created artwork or executed tools."
)
PROPOSAL_SYSTEM = (
    "You are RIISHE. Produce ONLY one JSON object with exactly name, appearance, "
    "personality, purpose, and accent. Use one accent from: #c99b52, #7da9a0, "
    "#a58bc7, #d98788. Base it only on the conversation and the user's instructions. "
    "No markdown, scripts, tool claims, extra fields, or unrequested actions."
)


class DesktopProtocol:
    def __init__(self, platform: LocalAIPlatform):
        self.platform = platform
        self.jobs: dict[str, dict[str, Any]] = {}
        self.image_jobs: dict[str, dict[str, Any]] = {}
        # RAM only: no-consent messages never reach SQLite or the filesystem.
        self.active_contexts: OrderedDict[str, list[dict[str, str]]] = OrderedDict()

    def _remember(self, cid: str, messages: Any) -> None:
        self.active_contexts.pop(cid, None)
        self.active_contexts[cid] = self._bounded_context(messages)
        if len(self.active_contexts) > 32:
            self.active_contexts.popitem(last=False)

    def _desktop_status(self) -> dict[str, Any]:
        status = dict(self.platform._rpc_riishe_status({}))
        if isinstance(self.platform, LocalAIPlatform):
            roots = self.platform.config.model_dirs
            # The desktop never routes a different model merely because its manifest
            # advertises RIISHE. Full GGUF/runtime verification remains in the backend.
            candidates = [item for item in self.platform.registry.list_models()
                          if "RIISHE" in item.manifest.capabilities]
            if candidates and (len(candidates) != 1 or
                    candidates[0].manifest.model_id != "riishe-qwen35-9b-q4km" or
                    candidates[0].manifest.version != MODEL_REVISION or
                    candidates[0].manifest.model_file != MODEL_FILENAME or
                    candidates[0].manifest.sha256 != MODEL_SHA256 or
                    candidates[0].manifest.runtime != "llama.cpp-server"):
                status.update(available=False, operational=False, model_install_state="invalid",
                              reason="The installed RIISHE model does not match the approved model lock.")
            status["model_setup"] = {
                "model_id": "riishe-qwen35-9b-q4km",
                "model_file": MODEL_FILENAME,
                "model_sha256": MODEL_SHA256,
                "model_directories": [str(root / "riishe-qwen35-9b-q4km") for root in roots],
                "runtime_file": str(self.platform.config.data_dir.parent / "runtime" / "llama-server.exe"),
                "runtime_configured": self.platform.llama_server_config is not None,
            }
        return status

    def _laxii_model_id(self) -> str | None:
        selector = getattr(self.platform, "laxii_model_id", None)
        model_id = selector() if callable(selector) else None
        return model_id if isinstance(model_id, str) and 1 <= len(model_id) <= 96 else None

    def _desktop_specialists(self) -> list[dict[str, Any]]:
        try:
            routes = self.platform._rpc_specialists({})
        except Exception:  # noqa: BLE001 - an unavailable route must not expose model internals
            routes = []
        routes_by_id = {
            item.get("id"): item for item in routes
            if isinstance(item, dict) and isinstance(item.get("id"), str)
        }
        provider_remote = getattr(self.platform, "provider_id", "local") != "local"
        results: list[dict[str, Any]] = []
        for specialist in SPECIALISTS:
            route = routes_by_id.get(specialist.specialist_id, {})
            route_status = route.get("status", "unavailable")
            route_available = route_status in {"configured_unverified", "operational"}
            reason = str(route.get("reason", "No verified local model route is registered."))
            chat_supported = "text" in specialist.modalities
            chat_available = route_available and chat_supported and not provider_remote
            if specialist.specialist_id == "RIISHE":
                readiness = self._desktop_status()
                if not route_available and readiness.get("available") is True:
                    route_status = "configured_unverified"
                    route_available = True
                chat_available = readiness.get("available") is True and not readiness.get("provider_remote", False)
                if not chat_available:
                    reason = readiness.get("reason") or (
                        "The desktop text assistant requires its approved local RIISHE model and runtime."
                    )
            elif not chat_supported:
                reason = "This specialist owns a non-text modality and does not accept chat requests."
            elif provider_remote:
                reason = "This desktop specialist requires local inference."
            results.append({
                "id": specialist.specialist_id,
                "responsibility": specialist.responsibility,
                "modalities": list(specialist.modalities),
                "tasks": list(specialist.tasks),
                "status": route_status,
                "operational": route_status == "operational",
                "route_available": route_available,
                "chat_supported": chat_supported,
                "chat_available": chat_available,
                "reason": reason,
            })
        return results

    async def dispatch(self, method: str, params: dict[str, Any]) -> dict[str, Any]:
        if method == "status" and not params:
            return self._desktop_status()
        if method == "specialists.list" and not params:
            return {"status": "success", "specialists": self._desktop_specialists()}
        if method == "image.generate.start":
            required = {"companion_id", "name", "appearance"}
            allowed = required | {"style", "width", "height", "steps", "seed"}
            if not required <= set(params) or set(params) - allowed:
                return {"status": "error", "error": "Unsupported local image request fields"}
            model_id = self._laxii_model_id()
            if model_id is None:
                return {"status": "unavailable", "error": "Local artwork creation is not configured"}
            if any(job["status"] == "running" for job in self.image_jobs.values()):
                return {"status": "busy", "error": "An artwork generation is already running"}
            if len(self.image_jobs) >= 8:
                return {"status": "busy", "error": "Close a completed artwork request first"}
            try:
                brief = CreatureVisualBrief(
                    params["companion_id"], params["name"], params["appearance"],
                    params.get("style", "friendly illustrated creature portrait"),
                )
                request = ImageRequest.from_brief(
                    model_id, brief,
                    width=params.get("width", 512), height=params.get("height", 512),
                    steps=params.get("steps", 20), seed=params.get("seed", 42),
                )
            except (TypeError, ValueError, UnicodeError) as exc:
                return {"status": "error", "error": str(exc)}
            request_id = uuid.uuid4().hex
            job: dict[str, Any] = {
                "status": "running", "events": [], "cancel": asyncio.Event(), "error": "",
            }
            self.image_jobs[request_id] = job
            job["task"] = asyncio.create_task(self._generate_image(job, model_id, brief, request))
            return {"status": "accepted", "request_id": request_id}
        if method in {"image.poll", "image.cancel", "image.close"}:
            if set(params) != {"request_id"} or not isinstance(params.get("request_id"), str):
                return {"status": "error", "error": "Invalid image request ID"}
            request_id = params["request_id"]
            job = self.image_jobs.get(request_id)
            if job is None:
                return {"status": "error", "error": "Unknown image request ID"}
            if method == "image.poll":
                batch = job["events"][:8]
                del job["events"][:len(batch)]
                return {"status": job["status"], "events": batch,
                        "has_more": bool(job["events"]), "error": job["error"]}
            if method == "image.cancel":
                job["cancel"].set()
                return {"status": "cancelling" if job["status"] == "running" else job["status"]}
            if job["status"] == "running":
                job["cancel"].set()
                try:
                    await asyncio.wait_for(job["task"], timeout=5)
                except TimeoutError:
                    job["task"].cancel()
                    await asyncio.gather(job["task"], return_exceptions=True)
            del self.image_jobs[request_id]
            return {"status": "closed"}
        if method == "history.list":
            result = self.platform._rpc_conversations_list(params)
            if result.get("status") == "success":
                result["conversations"] = result["conversations"][:50]
            return result
        if method == "history.get":
            result = self.platform._rpc_conversation_get(params)
            if result.get("status") == "success":
                self._remember(result["conversation_id"], result["messages"])
            return result
        if method == "history.delete":
            result = self.platform._rpc_conversation_delete(params)
            if result.get("status") == "success":
                self.active_contexts.pop(params["conversation_id"], None)
            return result
        if method == "context.clear":
            if set(params) != {"conversation_id"} or not isinstance(params.get("conversation_id"), str):
                return {"status": "error", "error": "Invalid conversation ID"}
            cid = params["conversation_id"]
            if any(job["status"] == "running" and job["conversation_id"] == cid
                   for job in self.jobs.values()):
                return {"status": "busy", "error": "Stop the generation first"}
            self.active_contexts.pop(cid, None)
            return {"status": "cleared"}
        if method == "creation.propose":
            if set(params) != {"request_id"} or not isinstance(params.get("request_id"), str):
                return {"status": "error", "error": "Select one completed RIISHE request"}
            job = self.jobs.get(params["request_id"])
            if (job is None or job["status"] != "completed" or not job.get("proposal_mode")
                    or not job.get("generated_text")):
                return {"status": "error", "error": "No completed model-generated identity output"}
            try:
                draft = parse_model_draft(job["generated_text"])
            except ValueError as exc:
                return {"status": "invalid", "error": str(exc)}
            return {"status": "review_required", "draft": draft, "request_id": params["request_id"]}
        if method in {"chat.start", "specialist.chat.start"}:
            if method == "chat.start":
                base_fields = {"conversation_id", "prompt", "history_consent"}
                if set(params) not in (base_fields, base_fields | {"creation_mode", "proposal_mode"}):
                    return {"status": "error", "error": "Unsupported chat request fields"}
                specialist_id = "RIISHE"
            else:
                base_fields = {"specialist_id", "conversation_id", "prompt", "history_consent"}
                if set(params) not in (base_fields, base_fields | {"creation_mode", "proposal_mode"}):
                    return {"status": "error", "error": "Unsupported specialist chat request fields"}
                specialist_id = params.get("specialist_id")
            cid, prompt, consent = (params[key] for key in ("conversation_id", "prompt", "history_consent"))
            creation_mode, proposal_mode = params.get("creation_mode", False), params.get("proposal_mode", False)
            if (not isinstance(cid, str) or not 1 <= len(cid) <= 96 or not isinstance(prompt, str)
                    or not prompt.strip() or len(prompt.encode("utf-8")) > MAX_LINE - 512
                    or type(consent) is not bool or type(creation_mode) is not bool
                    or type(proposal_mode) is not bool or (proposal_mode and not creation_mode)):
                return {"status": "error", "error": "Invalid bounded specialist chat request"}
            specialist = next((item for item in SPECIALISTS if item.specialist_id == specialist_id), None)
            if specialist is None:
                return {"status": "error", "error": "Unknown official specialist"}
            if "text" not in specialist.modalities:
                return {"status": "unsupported", "error": "This specialist uses a non-text modality and cannot receive chat requests"}
            if (creation_mode or proposal_mode) and specialist_id != "RIISHE":
                return {"status": "error", "error": "Companion identity creation is reserved for RIISHE"}
            routes = {item["id"]: item for item in self._desktop_specialists()}
            route = routes.get(specialist_id, {})
            if getattr(self.platform, "provider_id", "local") != "local":
                return {"status": "unavailable", "error": "Desktop specialist chat requires local inference"}
            if not route.get("chat_available", False):
                return {"status": "unavailable", "error": route.get("reason") or "No verified local text route is available for this specialist"}
            if any(job["status"] == "running" and job["conversation_id"] == cid
                   for job in self.jobs.values()):
                return {"status": "busy", "error": "Wait for the current conversation turn to finish"}
            if consent and cid not in self.active_contexts:
                assert self.platform.memory is not None
                saved = self.platform.memory.conversation(cid, limit=32, latest=True)
                self._remember(cid, saved)
            if not consent and cid not in self.active_contexts:
                # Never implicitly load previously persisted turns after consent is withdrawn.
                self._remember(cid, [])
            if len(self.jobs) >= 32:
                return {"status": "busy", "error": "Too many chat requests; close completed sessions"}
            request_id = uuid.uuid4().hex
            job: dict[str, Any] = {"status": "running", "events": [],
                                   "conversation_id": cid, "specialist_id": specialist_id,
                                   "proposal_mode": proposal_mode,
                                   "cancel": asyncio.Event(), "error": ""}
            self.jobs[request_id] = job
            job["task"] = asyncio.create_task(self._generate(
                job, specialist_id, cid, prompt, consent, creation_mode, proposal_mode
            ))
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

    @staticmethod
    def _bounded_context(messages: Any) -> list[dict[str, str]]:
        if not isinstance(messages, (list, tuple)):
            return []
        selected: list[dict[str, str]] = []
        total = 0
        for item in reversed(messages):
            if (not isinstance(item, dict) or item.get("role") not in {"user", "assistant"}
                    or not isinstance(item.get("content"), str)):
                continue
            size = len(item["content"].encode("utf-8"))
            if size > 65536:
                continue
            if total + size > 65536 or len(selected) >= 32:
                break
            selected.append({"role": item["role"], "content": item["content"]})
            total += size
        return list(reversed(selected))

    async def _generate(self, job: dict[str, Any], specialist_id: str, cid: str, prompt: str, consent: bool,
                        creation_mode: bool, proposal_mode: bool) -> None:
        output_size = 0
        generated: list[str] = []
        context = self._bounded_context(self.active_contexts.get(cid, []))
        try:
            async for event in self.platform.stream_chat(
                specialist_id=specialist_id, conversation_id=cid, prompt=prompt, user_approved_history=consent,
                active_context_messages=tuple(context), cancel=job["cancel"], max_tokens=512,
                system_prompt=PROPOSAL_SYSTEM if proposal_mode else CREATION_SYSTEM if creation_mode else None,
            ):
                if job["cancel"].is_set():
                    raise InferenceCancelled("Stopped")
                if event.kind not in {"started", "token", "done"}:
                    continue
                text = event.text if event.kind == "token" else ""
                output_size += len(text.encode("utf-8"))
                if text:
                    generated.append(text)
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
                    if not generated:
                        raise ValueError("Model completed without generated text")
                    job["status"] = "completed"
                    job["generated_text"] = "".join(generated)
                    self._remember(cid, [*context, {"role": "user", "content": prompt},
                                         {"role": "assistant", "content": job["generated_text"]}])
            if job["status"] == "running":
                raise RuntimeError("Generation ended without completion")
        except (InferenceCancelled, asyncio.CancelledError):
            job["status"] = "cancelled"
            job["error"] = "Generation stopped"
        except Exception:  # noqa: BLE001 - do not put model paths, prompts or credentials on the wire
            job["status"] = "failed"
            job["error"] = "Local inference failed; check the installed model and runtime"

    async def _generate_image(self, job: dict[str, Any], model_id: str,
                              brief: CreatureVisualBrief, request: ImageRequest) -> None:
        saw_result = False
        last_progress = -1.0
        try:
            async for event in self.platform.generate_creature_artwork(
                model_id, brief, width=request.width, height=request.height,
                steps=request.steps, seed=request.seed, cancel=job["cancel"],
            ):
                if job["cancel"].is_set():
                    raise InferenceCancelled("Image generation stopped")
                if isinstance(event, ImageProgress):
                    elapsed = max(0.0, min(float(event.elapsed_seconds), 300.0))
                    if last_progress < 0.0 or elapsed - last_progress >= 1.0:
                        progress = {"kind": "progress", "stage": "running", "elapsed_seconds": elapsed}
                        if job["events"] and job["events"][-1]["kind"] == "progress":
                            job["events"][-1] = progress
                        elif len(job["events"]) < MAX_IMAGE_EVENTS:
                            job["events"].append(progress)
                        last_progress = elapsed
                elif isinstance(event, ImageResult):
                    if event.origin != "generated-unapproved" or len(event.asset_id) != 64:
                        raise ValueError("Image runtime returned an invalid stored proposal")
                    job["events"].append({
                        "kind": "result", "asset_id": event.asset_id, "sha256": event.sha256,
                        "width": event.width, "height": event.height, "size_bytes": event.size_bytes,
                    })
                    saw_result = True
                else:
                    raise ValueError("Image runtime returned an unsupported event")
            if job["cancel"].is_set():
                raise InferenceCancelled("Image generation stopped")
            if not saw_result:
                raise RuntimeError("Image runtime ended without a stored proposal")
            job["status"] = "completed"
        except (InferenceCancelled, asyncio.CancelledError):
            job["status"] = "cancelled"
            job["error"] = "Artwork generation stopped"
        except Exception:  # noqa: BLE001 - never expose local paths, model files or raw prompts
            job["status"] = "failed"
            job["error"] = "Local artwork generation failed; check the local LAXII setup"

    async def close(self) -> None:
        self.active_contexts.clear()
        for job in self.image_jobs.values():
            job["cancel"].set()
            if job.get("task") and not job["task"].done():
                job["task"].cancel()
        await asyncio.gather(*(job["task"] for job in self.image_jobs.values() if job.get("task")),
                             return_exceptions=True)
        self.image_jobs.clear()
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


def load_image_model_lock(path: Path) -> ImageModelLock:
    """Read one bounded, explicitly supplied LAXII curator lock; never follow symlinks."""
    metadata = path.lstat()
    if path.is_symlink() or not stat.S_ISREG(metadata.st_mode) or metadata.st_size > 8192:
        raise ValueError("LAXII model lock must be a small regular local file")
    raw = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(raw, dict):
        raise ValueError("LAXII model lock must be one JSON object")
    lock = ImageModelLock(**raw)
    lock.validate()
    return lock


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--data-dir", type=Path, required=True)
    parser.add_argument("--model-dir", type=Path, action="append", required=True)
    parser.add_argument("--llama-cli", type=Path)
    parser.add_argument("--llama-server", type=Path)
    parser.add_argument("--image-cli", type=Path)
    parser.add_argument("--image-cli-sha256")
    parser.add_argument("--image-lock", type=Path)
    parser.add_argument("--image-mode", choices=("cpu", "cuda"), default="cpu")
    args = parser.parse_args()
    os.environ["BEAN_RIISHE_PROVIDER"] = "local"
    image_cli = None
    image_cli_sha256 = None
    image_locks: tuple[ImageModelLock, ...] = ()
    digest = args.image_cli_sha256
    digest_valid = (isinstance(digest, str) and len(digest) == 64
                    and all(char in "0123456789abcdef" for char in digest))
    if (args.image_cli is not None and args.image_lock is not None and digest_valid
            and args.image_cli.is_file() and not args.image_cli.is_symlink()):
        try:
            image_lock = load_image_model_lock(args.image_lock)
        except (OSError, UnicodeError, json.JSONDecodeError, TypeError, ValueError):
            image_lock = None
        if image_lock is not None:
            image_cli, image_cli_sha256, image_locks = args.image_cli, digest, (image_lock,)
    platform = LocalAIPlatform(
        AppConfig(args.data_dir, tuple(args.model_dir)), llama_cli=args.llama_cli,
        llama_server=LlamaCppServerConfig(args.llama_server) if args.llama_server else None,
        image_cli=image_cli, image_cli_sha256=image_cli_sha256,
        image_locks=image_locks, image_mode=args.image_mode,
    )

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
