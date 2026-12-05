"""Local inference contracts and a real llama.cpp CLI execution backend."""
from __future__ import annotations

import asyncio
import os
import shutil
from collections.abc import AsyncIterator
from dataclasses import dataclass, field
from pathlib import Path
from typing import Protocol

from .models import ModelError, ModelRegistry, RegisteredModel
from .resources import ResourceManager, ResourceRequest


class InferenceError(RuntimeError):
    pass


class InferenceUnavailable(InferenceError):
    pass


class InferenceCancelled(InferenceError):
    pass


@dataclass(frozen=True, slots=True)
class InferenceRequest:
    model_id: str
    prompt: str
    max_tokens: int = 256
    temperature: float = 0.7
    version: str | None = None
    messages: tuple[dict[str, str], ...] = ()
    stop: tuple[str, ...] = ()
    seed: int | None = None
    top_p: float = 0.95

    def validate(self) -> None:
        if not isinstance(self.model_id, str) or not self.model_id:
            raise ValueError("model_id is required")
        if not isinstance(self.prompt, str):
            raise ValueError("prompt must be a string")
        if len(self.prompt.encode("utf-8")) > 1_048_576:
            raise ValueError("prompt exceeds the 1 MiB limit")
        if not self.prompt.strip() and not self.messages:
            raise ValueError("a non-empty prompt or chat messages are required")
        if not isinstance(self.messages, tuple) or len(self.messages) > 256:
            raise ValueError("messages must be a tuple containing at most 256 chat messages")
        total_bytes = len(self.prompt.encode("utf-8"))
        roles = {"system", "user", "assistant"}
        for message in self.messages:
            if (not isinstance(message, dict) or set(message) != {"role", "content"}
                    or not isinstance(message.get("role"), str) or message["role"] not in roles
                    or not isinstance(message.get("content"), str)):
                raise ValueError("chat messages must contain only a supported role and string content")
            total_bytes += len(message["content"].encode("utf-8"))
        if self.messages and not any(message["role"] == "user" for message in self.messages):
            raise ValueError("chat messages must contain at least one user turn")
        if total_bytes > 1_048_576:
            raise ValueError("prompt and chat history exceed the 1 MiB limit")
        if not isinstance(self.stop, tuple) or len(self.stop) > 16 or any(
            not isinstance(item, str) or not item or len(item) > 256 for item in self.stop
        ):
            raise ValueError("stop must be a tuple of at most 16 non-empty strings")
        if self.seed is not None and (type(self.seed) is not int or self.seed < 0):
            raise ValueError("seed must be a non-negative integer")
        if isinstance(self.top_p, bool) or not isinstance(self.top_p, (int, float)) or not 0 < self.top_p <= 1:
            raise ValueError("top_p must be in (0, 1]")
        if type(self.max_tokens) is not int or not 1 <= self.max_tokens <= 32768:
            raise ValueError("max_tokens must be an integer from 1 to 32768")
        if isinstance(self.temperature, bool) or not isinstance(self.temperature, (float, int)) or not 0 <= self.temperature <= 2:
            raise ValueError("temperature must be between 0 and 2")


@dataclass(frozen=True, slots=True)
class RuntimeEvent:
    kind: str
    request_id: str
    text: str = ""
    error: str = ""
    model_id: str = ""
    metadata: dict[str, str | int | float | bool] = field(default_factory=dict)


class InferenceBackend(Protocol):
    backend_id: str

    async def stream(
        self, registered: RegisteredModel, request: InferenceRequest,
        request_id: str, cancel: asyncio.Event,
    ) -> AsyncIterator[RuntimeEvent]: ...

    async def close(self) -> None: ...


class LlamaCppCliBackend:
    """Runs llama.cpp's local `llama-cli` as a bounded child process per request.

    Model loading is the child process lifetime. The executable is invoked with
    argv (never a shell); network endpoints are not used. This is process
    isolation, not an OS security sandbox: only use a trusted runtime binary.
    """

    backend_id = "llama.cpp-cli"

    def __init__(self, executable: Path | str, start_timeout: float = 15.0, stop_timeout: float = 3.0):
        self.executable = str(executable)
        self.start_timeout = start_timeout
        self.stop_timeout = stop_timeout
        self._closed = False
        self._children: set[asyncio.subprocess.Process] = set()

    def _resolve_executable(self) -> str:
        if self._closed:
            raise InferenceUnavailable("llama.cpp backend is shut down")
        found = shutil.which(self.executable) if not Path(self.executable).is_absolute() else self.executable
        if not found or not Path(found).is_file() or not os.access(found, os.X_OK):
            raise InferenceUnavailable(f"llama.cpp CLI executable is unavailable: {self.executable}")
        return str(Path(found).resolve())

    async def stream(
        self, registered: RegisteredModel, request: InferenceRequest,
        request_id: str, cancel: asyncio.Event,
    ) -> AsyncIterator[RuntimeEvent]:
        request.validate()
        manifest = registered.manifest
        if manifest.runtime != self.backend_id:
            raise InferenceUnavailable(f"Manifest runtime {manifest.runtime!r} is not {self.backend_id!r}.")
        if "text" not in manifest.modalities or manifest.model_format.lower() != "gguf":
            raise InferenceUnavailable("llama.cpp CLI backend requires a text-capable GGUF model.")
        if request.model_id != manifest.model_id:
            raise InferenceError("Request model ID does not match its verified manifest.")
        executable = self._resolve_executable()
        # CLI takes one prompt; include the consent-gated conversation assembled
        # by RiiSheConversationService rather than silently dropping its history.
        prompt = ("\n".join(f"{message['role']}: {message['content']}" for message in request.messages)
                  if request.messages else request.prompt)
        argv = [
            executable, "--model", str(registered.model_path), "--prompt", prompt,
            "--n-predict", str(request.max_tokens), "--temp", str(request.temperature),
            "--simple-io", "--no-display-prompt",
        ]
        environment = {"PATH": os.environ.get("PATH", ""), "HOME": os.path.expanduser("~"),
                       "LANG": os.environ.get("LANG", "C.UTF-8"), "LC_ALL": os.environ.get("LC_ALL", "C.UTF-8")}
        try:
            process = await asyncio.wait_for(
                asyncio.create_subprocess_exec(
                    *argv, stdin=asyncio.subprocess.DEVNULL, stdout=asyncio.subprocess.PIPE,
                    stderr=asyncio.subprocess.PIPE, cwd=str(registered.root), env=environment,
                ), timeout=self.start_timeout,
            )
        except (OSError, asyncio.TimeoutError) as exc:
            raise InferenceUnavailable(f"Could not start local llama.cpp process: {exc}") from exc
        self._children.add(process)
        stderr_task = asyncio.create_task(process.stderr.read())
        yield RuntimeEvent("started", request_id, model_id=manifest.model_id)
        try:
            while True:
                if cancel.is_set():
                    await self._terminate(process)
                    await stderr_task
                    raise InferenceCancelled("Inference request was cancelled.")
                read_task = asyncio.create_task(process.stdout.read(4096))
                done, _ = await asyncio.wait({read_task}, timeout=0.05)
                if not done:
                    read_task.cancel()
                    try:
                        await read_task
                    except asyncio.CancelledError:
                        pass
                    if process.returncode is not None:
                        break
                    continue
                chunk = read_task.result()
                if not chunk:
                    break
                text = chunk.decode("utf-8", errors="replace")
                if text:
                    yield RuntimeEvent("token", request_id, text=text, model_id=manifest.model_id)
            return_code = await process.wait()
            stderr = (await stderr_task).decode("utf-8", errors="replace")[-8192:]
            if return_code != 0:
                raise InferenceError(
                    f"llama.cpp exited with status {return_code}: {stderr.strip() or 'no stderr'}"
                )
            yield RuntimeEvent("done", request_id, model_id=manifest.model_id,
                               metadata={"exit_code": return_code})
        finally:
            if process.returncode is None:
                await self._terminate(process)
            if not stderr_task.done():
                stderr_task.cancel()
                try:
                    await stderr_task
                except asyncio.CancelledError:
                    pass
            self._children.discard(process)

    async def _terminate(self, process: asyncio.subprocess.Process) -> None:
        if process.returncode is not None:
            return
        process.terminate()
        try:
            await asyncio.wait_for(process.wait(), timeout=self.stop_timeout)
        except asyncio.TimeoutError:
            process.kill()
            await process.wait()

    async def close(self) -> None:
        self._closed = True
        await asyncio.gather(*(self._terminate(child) for child in tuple(self._children)), return_exceptions=True)


class InferenceRuntime:
    """Verifies manifests, admits resources, streams and releases on every path."""

    def __init__(self, registry: ModelRegistry, resources: ResourceManager):
        self.registry = registry
        self.resources = resources
        self._backends: dict[str, InferenceBackend] = {}
        self._active: dict[str, asyncio.Event] = {}
        self._started = False
        self._drained = asyncio.Event()
        self._drained.set()

    def register_backend(self, backend: InferenceBackend) -> None:
        if self._started:
            raise InferenceError("Backends must be registered before runtime start.")
        if not backend.backend_id or backend.backend_id in self._backends:
            raise InferenceError(f"Invalid or duplicate backend ID: {backend.backend_id!r}.")
        self._backends[backend.backend_id] = backend

    async def start(self) -> None:
        if self._started:
            raise InferenceError("Inference runtime is already running.")
        self._started = True

    async def stream(self, request: InferenceRequest, cancel: asyncio.Event | None = None,
                     queue_timeout: float | None = None) -> AsyncIterator[RuntimeEvent]:
        if not self._started:
            raise InferenceError("Inference runtime is not started.")
        request.validate()
        registered = self.registry.get(request.model_id, request.version)
        backend = self._backends.get(registered.manifest.runtime)
        if backend is None:
            raise InferenceUnavailable(f"No local backend registered for {registered.manifest.runtime!r}.")
        # Re-hash immediately before execution to catch post-registration changes.
        try:
            current = self.registry.registered_integrity(registered)
        except (ModelError, OSError) as exc:
            raise InferenceError(f"Model integrity could not be verified: {exc}") from exc
        if current != registered.verified_sha256:
            raise InferenceError("Model integrity changed after registry registration; refusing to load.")
        cancellation = cancel or asyncio.Event()
        request_id = __import__("uuid").uuid4().hex
        self._active[request_id] = cancellation
        self._drained.clear()
        resource_request = ResourceRequest(
            registered.manifest.model_id, registered.manifest.minimum_ram_bytes,
            registered.manifest.minimum_vram_bytes,
        )
        try:
            async with self.resources.reserve(resource_request, timeout=queue_timeout):
                async for event in backend.stream(registered, request, request_id, cancellation):
                    yield event
        finally:
            self._active.pop(request_id, None)
            if not self._active:
                self._drained.set()

    async def stream_specialist(self, specialist_id: str, request: InferenceRequest,
                                router, cancel: asyncio.Event | None = None,
                                queue_timeout: float | None = None) -> AsyncIterator[RuntimeEvent]:
        route = router.resolve(specialist_id, self.registry, self._backends.keys())
        if route.status not in {"configured_unverified", "operational"} or route.model is None:
            raise InferenceUnavailable(f"{specialist_id} route unavailable: {route.reason}")
        if request.model_id != route.model.manifest.model_id:
            raise InferenceError("Request selected a different model than its specialist route.")
        import json
        request_bytes = json.dumps({
            "model_id": request.model_id, "prompt": request.prompt,
            "messages": request.messages, "max_tokens": request.max_tokens,
            "temperature": request.temperature, "top_p": request.top_p,
            "stop": request.stop, "seed": request.seed,
        }, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode("utf-8")
        output = bytearray()
        completed = False
        async for event in self.stream(request, cancel, queue_timeout):
            if event.kind == "token":
                output.extend(event.text.encode("utf-8"))
                if len(output) > 16 * 1024 * 1024:
                    raise InferenceError("Inference output exceeded the 16 MiB safety bound.")
            elif event.kind == "done":
                if not output:
                    raise InferenceError("Backend completed without actual output; specialist is not verified.")
                router.record_success(specialist_id, route.model, route.model.manifest.runtime,
                                      request_bytes, bytes(output))
                completed = True
            yield event
        if not completed:
            raise InferenceError("Backend stream ended without successful completion; no specialist proof recorded.")

    async def close(self) -> None:
        for cancellation in self._active.values():
            cancellation.set()
        if self._active:
            try:
                await asyncio.wait_for(self._drained.wait(), timeout=10.0)
            except asyncio.TimeoutError as exc:
                await asyncio.gather(
                    *(backend.close() for backend in self._backends.values()), return_exceptions=True
                )
                raise InferenceError("Runtime shutdown timed out while draining active requests.") from exc
        await asyncio.gather(*(backend.close() for backend in self._backends.values()), return_exceptions=True)
        self._started = False
