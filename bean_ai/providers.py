"""Typed, provider-independent RIISHE inference providers.

The local provider delegates to BEAN LYF's existing verified runtime route. The
optional OVHcloud provider uses one OpenAI-compatible chat-completions request;
it never retries, switches providers, or performs a health request at startup.
"""
from __future__ import annotations

import asyncio
import http.client
import json
import os
import ssl
import threading
import uuid
from collections.abc import AsyncIterator, Callable
from dataclasses import dataclass
from typing import Any, Protocol
from urllib.parse import urlsplit

from .runtime import InferenceCancelled, InferenceRequest, RuntimeEvent

OVH_BASE_URL = "https://oai.endpoints.kepler.ai.cloud.ovh.net/v1"
OVH_MODEL_ID = "Qwen3.5-9B"
MAX_REMOTE_RESPONSE_BYTES = 16 * 1024 * 1024
MAX_REMOTE_EVENT_BYTES = 1024 * 1024
MAX_REMOTE_CONTEXT_BYTES = 64 * 1024
MAX_REMOTE_PROMPT_BYTES = 64 * 1024
MAX_REMOTE_CONTEXT_MESSAGES = 32


@dataclass(frozen=True, slots=True)
class ProviderCapabilities:
    streaming: bool
    cancellation: bool
    usage_reporting: bool
    remote_processing: bool
    model_id: str


@dataclass(frozen=True, slots=True)
class ProviderReadiness:
    provider_id: str
    ready: bool
    reason: str = ""
    credential_configured: bool = False


class InferenceProvider(Protocol):
    """Common server-side interface consumed by RIISHE's conversation service."""

    provider_id: str
    display_name: str
    model_id: str
    remote_processing: bool

    @property
    def capabilities(self) -> ProviderCapabilities: ...

    def readiness(self) -> ProviderReadiness:
        """Local configuration check only; must not perform network I/O."""
        ...

    async def stream(
        self, specialist_id: str, request: InferenceRequest,
        *, cancel: asyncio.Event | None = None, queue_timeout: float | None = None,
    ) -> AsyncIterator[RuntimeEvent]: ...

    async def cancel(self, request_id: str) -> None: ...

    def normalize_error(self, error: BaseException) -> str: ...

    def usage_metadata(self) -> dict[str, int]: ...

    async def close(self) -> None: ...


class LocalRuntimeProvider:
    """Default provider delegating to the existing specialist/runtime route."""

    provider_id = "local"
    display_name = "Local — Local inference"
    model_id = ""
    remote_processing = False

    def __init__(self, stream_callback: Callable[..., AsyncIterator[RuntimeEvent]],
                 readiness_callback: Callable[[], ProviderReadiness]):
        self._stream_callback = stream_callback
        self._readiness_callback = readiness_callback

    @property
    def capabilities(self) -> ProviderCapabilities:
        return ProviderCapabilities(True, True, True, False, self.model_id)

    def readiness(self) -> ProviderReadiness:
        return self._readiness_callback()

    async def stream(self, specialist_id: str, request: InferenceRequest,
                     *, cancel: asyncio.Event | None = None,
                     queue_timeout: float | None = None) -> AsyncIterator[RuntimeEvent]:
        async for event in self._stream_callback(
            specialist_id, request, cancel=cancel, queue_timeout=queue_timeout,
        ):
            yield event

    async def cancel(self, request_id: str) -> None:
        # The shared RPC job's asyncio.Event is the cancellation source for the local runtime.
        return None

    def normalize_error(self, error: BaseException) -> str:
        return "Local generation failed. Check the local runtime status and logs."

    def usage_metadata(self) -> dict[str, int]:
        return {}

    async def close(self) -> None:
        # LocalAIPlatform owns and shuts down the runtime/backends separately.
        return None


class OVHCloudProviderError(RuntimeError):
    """Sanitized public error; never includes HTTP bodies, headers, or credentials."""

    def __init__(self, code: str, message: str, *, status_code: int | None = None):
        self.code = code
        self.status_code = status_code
        super().__init__(message)


class _ConnectionHolder:
    """Allows the event-loop cancellation path to close a blocking HTTP socket."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._connection: http.client.HTTPConnection | None = None

    def set(self, connection: http.client.HTTPConnection) -> None:
        with self._lock:
            self._connection = connection

    def close(self) -> None:
        with self._lock:
            connection = self._connection
        if connection is not None:
            try:
                connection.close()
            except OSError:
                pass


class OVHCloudQwenProvider:
    """Optional OVHcloud OpenAI-compatible Qwen3.5-9B chat-completions provider.

    The production URL/model are constants, not environment-overridable. A
    loopback HTTP URL may only be injected directly by tests using a fake server.
    No provider call is made by construction, readiness checks, or startup.
    """

    provider_id = "ovhcloud"
    display_name = "Remote — OVHcloud Qwen3.5-9B"
    model_id = OVH_MODEL_ID
    remote_processing = True

    def __init__(self, access_token: str | None, *, max_output_tokens: int = 512,
                 timeout_seconds: float = 120.0, base_url: str = OVH_BASE_URL,
                 _allow_test_loopback_http: bool = False):
        if type(max_output_tokens) is not int or not 1 <= max_output_tokens <= 4096:
            raise ValueError("BEAN_RIISHE_REMOTE_MAX_TOKENS must be an integer from 1 to 4096")
        if isinstance(timeout_seconds, bool) or not isinstance(timeout_seconds, (int, float)) or not 1 <= timeout_seconds <= 300:
            raise ValueError("BEAN_RIISHE_REMOTE_TIMEOUT_SECONDS must be from 1 to 300")
        if not isinstance(base_url, str):
            raise ValueError("OVHcloud base URL must be a string")
        parsed = urlsplit(base_url)
        valid_path = parsed.path in {"/v1", "/v1/"}
        fixed_production_endpoint = (
            parsed.scheme == "https"
            and parsed.hostname == "oai.endpoints.kepler.ai.cloud.ovh.net"
            and parsed.port in {None, 443}
            and valid_path
        )
        loopback_http = (
            _allow_test_loopback_http and parsed.scheme == "http"
            and parsed.hostname in {"127.0.0.1", "localhost"}
            and valid_path
        )
        if not (fixed_production_endpoint or loopback_http):
            raise ValueError("OVHcloud provider base URL must be the fixed HTTPS endpoint")
        if parsed.username or parsed.password or parsed.query or parsed.fragment:
            raise ValueError("OVHcloud provider base URL cannot contain credentials or query/fragment data")
        token = access_token.strip() if isinstance(access_token, str) else ""
        if token and (len(token) > 4096 or any(ord(ch) < 33 or ord(ch) == 127 for ch in token)):
            raise ValueError("OVH_AI_ENDPOINTS_ACCESS_TOKEN contains invalid characters or exceeds its size limit")
        self._access_token = token or None
        self.max_output_tokens = max_output_tokens
        self.timeout_seconds = float(timeout_seconds)
        self._base_url = base_url.rstrip("/")
        self._active: dict[str, tuple[threading.Event, _ConnectionHolder]] = {}
        self._active_lock = threading.Lock()
        self._usage_lock = threading.Lock()
        self._usage_totals = {"prompt_tokens": 0, "completion_tokens": 0, "total_tokens": 0}
        self._has_successful_generation = False
        self._closed = False

    def __repr__(self) -> str:
        return ("OVHCloudQwenProvider(provider_id='ovhcloud', "
                f"credential_configured={self._access_token is not None})")

    @classmethod
    def from_environment(cls) -> "OVHCloudQwenProvider":
        max_tokens = _strict_int_env("BEAN_RIISHE_REMOTE_MAX_TOKENS", 512, minimum=1, maximum=4096)
        timeout = _strict_float_env("BEAN_RIISHE_REMOTE_TIMEOUT_SECONDS", 120.0, minimum=1.0, maximum=300.0)
        return cls(os.environ.get("OVH_AI_ENDPOINTS_ACCESS_TOKEN"),
                   max_output_tokens=max_tokens, timeout_seconds=timeout)

    @property
    def capabilities(self) -> ProviderCapabilities:
        return ProviderCapabilities(True, True, True, True, self.model_id)

    def readiness(self) -> ProviderReadiness:
        # Deliberately no HEAD/health call: status/startup must never incur remote traffic.
        if self._closed:
            return ProviderReadiness(self.provider_id, False, "OVHcloud provider is shut down.", False)
        if not self._access_token:
            return ProviderReadiness(
                self.provider_id, False,
                "OVHcloud provider selected, but OVH_AI_ENDPOINTS_ACCESS_TOKEN is not set.", False,
            )
        return ProviderReadiness(
            self.provider_id, True,
            "OVHcloud credentials configured; endpoint health is checked only on an explicitly consented generation.",
            True,
        )

    @property
    def has_successful_generation(self) -> bool:
        return self._has_successful_generation

    def usage_metadata(self) -> dict[str, int]:
        with self._usage_lock:
            return dict(self._usage_totals)

    def normalize_error(self, error: BaseException) -> str:
        if isinstance(error, OVHCloudProviderError):
            return str(error)
        return "OVHcloud generation failed due to a network or provider error. No automatic retry was made."

    async def cancel(self, request_id: str) -> None:
        with self._active_lock:
            active = self._active.get(request_id)
        if active is None:
            return
        stop, holder = active
        stop.set()
        holder.close()

    async def stream(self, specialist_id: str, request: InferenceRequest,
                     *, cancel: asyncio.Event | None = None,
                     queue_timeout: float | None = None) -> AsyncIterator[RuntimeEvent]:
        if specialist_id != "RIISHE":
            raise OVHCloudProviderError("unsupported_specialist", "OVHcloud provider only supports RIISHE text chat.")
        if self._closed:
            raise OVHCloudProviderError("provider_closed", "OVHcloud provider has been shut down.")
        if not self._access_token:
            raise OVHCloudProviderError(
                "missing_credentials", "OVHcloud is selected but OVH_AI_ENDPOINTS_ACCESS_TOKEN is not set.",
            )
        if cancel is not None and cancel.is_set():
            raise InferenceCancelled("OVHcloud request cancelled before transmission.")
        request.validate()
        if request.model_id != self.model_id:
            raise OVHCloudProviderError("model_mismatch", "Remote request model identifier does not match Qwen3.5-9B.")
        if len(request.prompt.encode("utf-8")) > MAX_REMOTE_PROMPT_BYTES:
            raise OVHCloudProviderError("prompt_limit", "Remote prompt exceeds the 64-KiB safety limit.")
        messages = request.messages
        if (len(messages) < 2 or len(messages) > MAX_REMOTE_CONTEXT_MESSAGES + 2
                or messages[0]["role"] != "system" or messages[-1]["role"] != "user"
                or any(item["role"] == "system" for item in messages[1:])):
            raise OVHCloudProviderError(
                "context_limit", "Remote request must contain one system message, at most 32 active-thread messages, and the current user prompt.",
            )
        active_context = messages[1:-1]
        context_bytes = sum(len(item["content"].encode("utf-8")) for item in active_context)
        if context_bytes > MAX_REMOTE_CONTEXT_BYTES:
            raise OVHCloudProviderError(
                "context_limit", "Active conversation context exceeds the remote provider's 64-KiB limit.",
            )
        effective_max_tokens = min(request.max_tokens, self.max_output_tokens)
        if effective_max_tokens < 1:
            raise OVHCloudProviderError("invalid_token_limit", "Remote output token limit must be positive.")
        request_id = uuid.uuid4().hex
        stop = threading.Event()
        holder = _ConnectionHolder()
        loop = asyncio.get_running_loop()
        deadline = loop.time() + self.timeout_seconds
        queue: asyncio.Queue[tuple[str, Any]] = asyncio.Queue()
        with self._active_lock:
            self._active[request_id] = (stop, holder)
        worker = asyncio.create_task(asyncio.to_thread(
            self._read_sse, loop, queue, holder, stop, request_id, request, effective_max_tokens,
        ))
        output_seen = False
        usage: dict[str, int] = {}
        completed = False
        try:
            yield RuntimeEvent("started", request_id, model_id=self.model_id,
                               metadata={"provider_id": self.provider_id, "remote_processing": True})
            while True:
                if cancel is not None and cancel.is_set():
                    await self.cancel(request_id)
                    try:
                        await asyncio.wait_for(asyncio.shield(worker), timeout=2.0)
                    except (asyncio.TimeoutError, Exception):
                        pass
                    raise InferenceCancelled("OVHcloud request cancelled by the user.")
                remaining = deadline - loop.time()
                if remaining <= 0:
                    await self.cancel(request_id)
                    try:
                        await asyncio.wait_for(asyncio.shield(worker), timeout=2.0)
                    except (asyncio.TimeoutError, Exception):
                        pass
                    raise OVHCloudProviderError(
                        "timeout", "OVHcloud request exceeded its configured total timeout; no automatic retry was made.",
                    )
                try:
                    kind, item = await asyncio.wait_for(queue.get(), timeout=min(0.1, remaining))
                except asyncio.TimeoutError:
                    if loop.time() >= deadline:
                        continue
                    if worker.done():
                        try:
                            await worker
                        except InferenceCancelled:
                            raise
                        except Exception as exc:
                            raise self._safe_worker_error(exc) from None
                        if not completed:
                            raise OVHCloudProviderError("incomplete_stream", "OVHcloud stream ended without a completion marker.")
                        break
                    continue
                if kind == "error":
                    raise item
                if kind == "token":
                    output_seen = True
                    yield RuntimeEvent("token", request_id, text=item, model_id=self.model_id,
                                       metadata={"provider_id": self.provider_id, "remote_processing": True})
                elif kind == "usage":
                    usage = item
                elif kind == "done":
                    if not output_seen:
                        raise OVHCloudProviderError("empty_completion", "OVHcloud completed without generated text.")
                    completed = True
                    metadata: dict[str, str | int | float | bool] = {
                        "provider_id": self.provider_id,
                        "remote_processing": True,
                        "usage_reported": bool(usage),
                    }
                    for key, value in usage.items():
                        metadata[f"usage_{key}"] = value
                    with self._usage_lock:
                        for key, value in usage.items():
                            if key in self._usage_totals:
                                self._usage_totals[key] += value
                        self._has_successful_generation = True
                    yield RuntimeEvent("done", request_id, model_id=self.model_id, metadata=metadata)
                    break
            if not output_seen:
                raise OVHCloudProviderError("empty_completion", "OVHcloud completed without generated text.")
        except asyncio.CancelledError:
            await self.cancel(request_id)
            try:
                await asyncio.wait_for(asyncio.shield(worker), timeout=2.0)
            except Exception:
                pass
            raise
        finally:
            with self._active_lock:
                self._active.pop(request_id, None)
            if not worker.done():
                stop.set()
                holder.close()
                worker.cancel()
                await asyncio.gather(worker, return_exceptions=True)

    def _safe_worker_error(self, error: BaseException) -> OVHCloudProviderError:
        if isinstance(error, OVHCloudProviderError):
            return error
        if isinstance(error, (TimeoutError, socket_timeout_error())):
            return OVHCloudProviderError("timeout", "OVHcloud request timed out; no automatic retry was made.")
        return OVHCloudProviderError("network_error", "Could not complete the OVHcloud request; no automatic retry was made.")

    def _read_sse(self, loop: asyncio.AbstractEventLoop, queue: asyncio.Queue,
                  holder: _ConnectionHolder, stop: threading.Event, request_id: str,
                  request: InferenceRequest, max_tokens: int) -> None:
        connection: http.client.HTTPConnection | None = None
        timeout_event = threading.Event()
        deadline_timer: threading.Timer | None = None
        try:
            if stop.is_set():
                raise InferenceCancelled("OVHcloud request cancelled before transmission.")
            parsed = urlsplit(self._base_url)
            host = parsed.hostname
            if not host:
                raise OVHCloudProviderError("invalid_endpoint", "OVHcloud endpoint URL is invalid.")
            path = parsed.path.rstrip("/") + "/chat/completions"
            context = ssl.create_default_context() if parsed.scheme == "https" else None
            if parsed.scheme == "https":
                connection = http.client.HTTPSConnection(
                    host, parsed.port or 443, timeout=self.timeout_seconds, context=context,
                )
            else:
                connection = http.client.HTTPConnection(host, parsed.port, timeout=self.timeout_seconds)
            holder.set(connection)
            if stop.is_set():
                raise InferenceCancelled("OVHcloud request cancelled before transmission.")
            payload = json.dumps({
                "model": self.model_id,
                "messages": list(request.messages),
                "stream": True,
                "max_tokens": max_tokens,
                "temperature": request.temperature,
                "top_p": request.top_p,
                "stream_options": {"include_usage": True},
            }, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
            def expire_request() -> None:
                timeout_event.set()
                holder.close()

            deadline_timer = threading.Timer(self.timeout_seconds, expire_request)
            deadline_timer.daemon = True
            deadline_timer.start()
            connection.request("POST", path, body=payload, headers={
                "Authorization": "Bearer " + str(self._access_token),
                "Content-Type": "application/json",
                "Accept": "text/event-stream",
                "User-Agent": "BEAN-LYF-RIISHE/1.0",
            })
            response = connection.getresponse()
            if response.status == 401 or response.status == 403:
                raise OVHCloudProviderError("authentication", "OVHcloud rejected the access token; check OVH_AI_ENDPOINTS_ACCESS_TOKEN.", status_code=response.status)
            if response.status == 429:
                raise OVHCloudProviderError("rate_limit", "OVHcloud rate limit or quota was reached; check account limits and current terms.", status_code=429)
            if response.status in {402, 423}:
                raise OVHCloudProviderError("quota", "OVHcloud rejected the request due to account quota or billing status.", status_code=response.status)
            if not 200 <= response.status < 300:
                raise OVHCloudProviderError("provider_http_error", f"OVHcloud returned HTTP {response.status}; no automatic retry was made.", status_code=response.status)
            content_type = response.getheader("Content-Type", "").lower()
            if "text/event-stream" not in content_type:
                raise OVHCloudProviderError("invalid_content_type", "OVHcloud response was not a server-sent event stream.")
            total_bytes = 0
            data_lines: list[bytes] = []
            saw_done = False
            while not stop.is_set():
                line = response.readline(MAX_REMOTE_EVENT_BYTES + 1)
                if not line:
                    if data_lines:
                        self._consume_sse_data(data_lines, loop, queue)
                        data_lines.clear()
                    break
                total_bytes += len(line)
                if total_bytes > MAX_REMOTE_RESPONSE_BYTES:
                    raise OVHCloudProviderError("response_limit", "OVHcloud response exceeded the 16-MiB safety limit.")
                if len(line) > MAX_REMOTE_EVENT_BYTES:
                    raise OVHCloudProviderError("event_limit", "OVHcloud sent an oversized stream event.")
                if line in {b"\n", b"\r\n"}:
                    if data_lines:
                        if self._consume_sse_data(data_lines, loop, queue):
                            saw_done = True
                            break
                        data_lines.clear()
                    continue
                if line.startswith(b":"):
                    continue
                if line.startswith(b"data:"):
                    data = line[5:].strip()
                    data_lines.append(data)
                    if sum(len(value) for value in data_lines) > MAX_REMOTE_EVENT_BYTES:
                        raise OVHCloudProviderError("event_limit", "OVHcloud sent an oversized stream event.")
            if stop.is_set():
                raise InferenceCancelled("OVHcloud request cancelled.")
            if not saw_done:
                raise OVHCloudProviderError("incomplete_stream", "OVHcloud stream ended without its [DONE] marker.")
            self._emit(loop, queue, ("done", None))
        except BaseException as exc:
            if not stop.is_set():
                if timeout_event.is_set():
                    error = OVHCloudProviderError("timeout", "OVHcloud request exceeded its configured total timeout; no automatic retry was made.")
                else:
                    error = exc if isinstance(exc, OVHCloudProviderError) else self._safe_worker_error(exc)
                self._emit(loop, queue, ("error", error))
        finally:
            if deadline_timer is not None:
                deadline_timer.cancel()
            if connection is not None:
                try:
                    connection.close()
                except OSError:
                    pass

    def _consume_sse_data(self, data_lines: list[bytes], loop: asyncio.AbstractEventLoop,
                          queue: asyncio.Queue) -> bool:
        raw = b"\n".join(data_lines)
        if raw == b"[DONE]":
            return True
        try:
            chunk = json.loads(raw.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError):
            raise OVHCloudProviderError("malformed_stream", "OVHcloud returned a malformed streaming event.") from None
        if not isinstance(chunk, dict):
            raise OVHCloudProviderError("malformed_stream", "OVHcloud returned an invalid streaming event.")
        if "error" in chunk:
            raise OVHCloudProviderError("provider_stream_error", "OVHcloud reported an error during generation.")
        usage = chunk.get("usage")
        if usage is not None:
            if not isinstance(usage, dict):
                raise OVHCloudProviderError("malformed_usage", "OVHcloud returned malformed usage metadata.")
            normalized: dict[str, int] = {}
            for key in ("prompt_tokens", "completion_tokens", "total_tokens"):
                value = usage.get(key)
                if value is not None:
                    if type(value) is not int or value < 0:
                        raise OVHCloudProviderError("malformed_usage", "OVHcloud returned invalid usage counts.")
                    normalized[key] = value
            self._emit(loop, queue, ("usage", normalized))
        choices = chunk.get("choices", [])
        if not isinstance(choices, list):
            raise OVHCloudProviderError("malformed_stream", "OVHcloud returned invalid chat choices.")
        for choice in choices:
            if not isinstance(choice, dict):
                raise OVHCloudProviderError("malformed_stream", "OVHcloud returned an invalid chat choice.")
            delta = choice.get("delta", {})
            if not isinstance(delta, dict):
                raise OVHCloudProviderError("malformed_stream", "OVHcloud returned an invalid delta.")
            content = delta.get("content")
            if content is not None:
                if not isinstance(content, str):
                    raise OVHCloudProviderError("malformed_stream", "OVHcloud returned non-text chat content.")
                if content:
                    self._emit(loop, queue, ("token", content))
        return False

    @staticmethod
    def _emit(loop: asyncio.AbstractEventLoop, queue: asyncio.Queue, item: tuple[str, Any]) -> None:
        try:
            loop.call_soon_threadsafe(queue.put_nowait, item)
        except RuntimeError:
            # Event loop is already shutting down; its owner will close the socket.
            return

    async def close(self) -> None:
        self._closed = True
        with self._active_lock:
            active = list(self._active.items())
        for request_id, (stop, holder) in active:
            stop.set()
            holder.close()


def select_provider_from_environment() -> str:
    """Parse strict provider selection; a key alone never selects the remote route."""
    selected = os.environ.get("BEAN_RIISHE_PROVIDER", "local").strip().lower()
    if selected not in {"local", "ovhcloud"}:
        raise ValueError("BEAN_RIISHE_PROVIDER must be exactly 'local' or 'ovhcloud'.")
    return selected


def _strict_int_env(name: str, default: int, *, minimum: int, maximum: int) -> int:
    raw = os.environ.get(name)
    if raw is None or not raw.strip():
        return default
    try:
        value = int(raw, 10)
    except ValueError as exc:
        raise ValueError(f"{name} must be an integer from {minimum} to {maximum}.") from exc
    if not minimum <= value <= maximum:
        raise ValueError(f"{name} must be an integer from {minimum} to {maximum}.")
    return value


def _strict_float_env(name: str, default: float, *, minimum: float, maximum: float) -> float:
    raw = os.environ.get(name)
    if raw is None or not raw.strip():
        return default
    try:
        value = float(raw)
    except ValueError as exc:
        raise ValueError(f"{name} must be a number from {minimum:g} to {maximum:g}.") from exc
    if not minimum <= value <= maximum:
        raise ValueError(f"{name} must be a number from {minimum:g} to {maximum:g}.")
    return value


def socket_timeout_error():
    # Kept behind a function to avoid importing socket on the local-only route's fast path.
    import socket
    return socket.timeout
