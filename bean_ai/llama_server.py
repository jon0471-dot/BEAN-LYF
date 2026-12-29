"""Managed, loopback-only llama.cpp server backend for verified local GGUF models.

The HTTP surface is llama.cpp's OpenAI-compatible chat-completions API, not a
hosted inference API. This adapter has no model-download feature. It targets the
upstream build pinned in the M5.1 setup guide and refuses a mismatched build.
"""
from __future__ import annotations

import asyncio
import ctypes
import hashlib
import json
import os
import re
import shutil
import signal
import subprocess
import tempfile
import time
import uuid
from collections import deque
from collections.abc import AsyncIterator
from dataclasses import dataclass
from pathlib import Path
from typing import BinaryIO, TextIO

from .gguf import GGUFError, GGUFIdentity, read_gguf_identity
from .hardware import HardwareSnapshot, detect_hardware
from .models import RegisteredModel, sha256_file
from .resources import ResourceAdmissionError
from .runtime import (
    InferenceCancelled,
    InferenceError,
    InferenceRequest,
    InferenceUnavailable,
    RuntimeEvent,
)

LLAMA_CPP_SOURCE_COMMIT = "9fcc40d3d4c42d8187e567243f840899985929e0"
LLAMA_CPP_BUILD_NUMBER = "b12854"
_LISTEN_RE = re.compile(r"https?://127\.0\.0\.1:(\d+)")
_GPU_LAYERS_RE = re.compile(r"offloaded\s+(\d+)\s*/\s*(\d+)\s+layers to GPU", re.IGNORECASE)
_SUPPORTED_ARCHES = frozenset({"qwen35", "qwen35moe"})


class LlamaServerError(InferenceError):
    pass


class LlamaServerTimeout(LlamaServerError):
    pass


@dataclass(frozen=True, slots=True)
class LlamaCppServerConfig:
    executable: Path | str
    device_mode: str = "cpu"
    context_size: int = 4096
    gpu_layers: int = 0
    device_index: int = 0
    startup_timeout_seconds: float = 180.0
    request_timeout_seconds: float = 180.0
    shutdown_timeout_seconds: float = 5.0
    max_response_bytes: int = 16 * 1024 * 1024
    log_dir: Path | str | None = None

    def __post_init__(self) -> None:
        if not isinstance(self.executable, (str, Path)) or not str(self.executable).strip():
            raise ValueError("llama-server executable path is required")
        if self.device_mode not in {"cpu", "cuda"}:
            raise ValueError("device_mode must explicitly be 'cpu' or 'cuda'")
        if type(self.context_size) is not int or not 512 <= self.context_size <= 262_144:
            raise ValueError("context_size must be explicitly set from 512 to 262144 tokens")
        if type(self.gpu_layers) is not int or not 0 <= self.gpu_layers <= 10_000:
            raise ValueError("gpu_layers must be an integer from 0 to 10000")
        if self.device_mode == "cpu" and self.gpu_layers != 0:
            raise ValueError("CPU mode requires gpu_layers=0; no implicit device fallback is allowed")
        if self.device_mode == "cuda" and self.gpu_layers < 1:
            raise ValueError("CUDA mode requires an explicit positive gpu_layers value")
        if type(self.device_index) is not int or not 0 <= self.device_index <= 31:
            raise ValueError("device_index must be from 0 to 31")
        for name, value in (("startup_timeout_seconds", self.startup_timeout_seconds),
                            ("request_timeout_seconds", self.request_timeout_seconds),
                            ("shutdown_timeout_seconds", self.shutdown_timeout_seconds)):
            if isinstance(value, bool) or not isinstance(value, (float, int)) or not 0.1 <= value <= 1800:
                raise ValueError(f"{name} must be in [0.1, 1800]")
        if type(self.max_response_bytes) is not int or not 1024 <= self.max_response_bytes <= 64 * 1024 * 1024:
            raise ValueError("max_response_bytes must be from 1 KiB to 64 MiB")
        if self.log_dir is not None and (
            not isinstance(self.log_dir, (str, Path)) or not str(self.log_dir).strip()
        ):
            raise ValueError("log_dir must be a non-empty local path when configured")


class _ModelProcessLock:
    """Per-user cross-process advisory lock preventing duplicate model loads."""

    def __init__(self, stream: BinaryIO, path: Path) -> None:
        self._stream: BinaryIO | None = stream
        self.path = path

    @classmethod
    def acquire(cls, model_path: Path) -> "_ModelProcessLock":
        canonical = os.path.normcase(str(model_path.resolve(strict=True)))
        key = hashlib.sha256(os.fsencode(canonical)).hexdigest()
        lock_dir = Path(tempfile.gettempdir()) / "bean-ai-runtime-locks"
        lock_dir.mkdir(mode=0o700, parents=True, exist_ok=True)
        path = lock_dir / f"llama-model-{key}.lock"
        stream = path.open("a+b")
        try:
            stream.seek(0, os.SEEK_END)
            if stream.tell() == 0:
                stream.write(b"\0")
                stream.flush()
            stream.seek(0)
            if os.name == "nt":
                import msvcrt
                msvcrt.locking(stream.fileno(), msvcrt.LK_NBLCK, 1)
            else:
                import fcntl
                fcntl.flock(stream.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BaseException:
            stream.close()
            raise
        return cls(stream, path)

    def release(self) -> None:
        stream, self._stream = self._stream, None
        if stream is None:
            return
        try:
            stream.seek(0)
            if os.name == "nt":
                import msvcrt
                msvcrt.locking(stream.fileno(), msvcrt.LK_UNLCK, 1)
            else:
                import fcntl
                fcntl.flock(stream.fileno(), fcntl.LOCK_UN)
        finally:
            stream.close()


class LlamaCppServerBackend:
    """Own a single local llama-server process, loading one model at a time."""

    backend_id = "llama.cpp-server"

    def __init__(self, config: LlamaCppServerConfig, hardware: HardwareSnapshot | None = None):
        self.config = config
        self.hardware = hardware or detect_hardware()
        self._process: asyncio.subprocess.Process | None = None
        self._port: int | None = None
        self._stdout_task: asyncio.Task | None = None
        self._stderr_task: asyncio.Task | None = None
        self._wait_task: asyncio.Task | None = None
        self._sampler_task: asyncio.Task | None = None
        self._port_event = asyncio.Event()
        self._log_lines: deque[str] = deque(maxlen=160)
        self._log_lock = asyncio.Lock()
        self._log_file: TextIO | None = None
        self._log_path: str | None = None
        self._model_process_lock: _ModelProcessLock | None = None
        self._request_lock = asyncio.Lock()
        self._closed = False
        self._loaded_key: tuple[str, str, str] | None = None
        self._model_identity: GGUFIdentity | None = None
        self._resolved_executable: str | None = None
        self._runtime_version: str | None = None
        self._runtime_sha256: str | None = None
        self._gpu_device: str | None = None
        self._gpu_layers_reported: int | None = None
        self._gpu_layers_total: int | None = None
        self._peak_rss_bytes: int | None = None
        self._peak_gpu_used_bytes: int | None = None
        self._launch_started = 0.0

    @property
    def local_address(self) -> str | None:
        return f"http://127.0.0.1:{self._port}" if self._port is not None else None

    def _resolve_executable(self) -> str:
        if self._closed:
            raise InferenceUnavailable("llama.cpp backend is shut down")
        requested = str(self.config.executable)
        found = shutil.which(requested) if not Path(requested).is_absolute() else requested
        if not found or not Path(found).is_file():
            raise InferenceUnavailable(f"llama-server executable is missing: {requested}")
        if os.name != "nt" and not os.access(found, os.X_OK):
            raise InferenceUnavailable(f"llama-server is not executable: {found}")
        self._resolved_executable = str(Path(found).resolve())
        return self._resolved_executable

    @staticmethod
    def _minimal_environment() -> dict[str, str]:
        allowed = {
            # Python uppercases Windows keys. Winsock needs SYSTEMROOT to bind loopback.
            "PATH", "HOME", "USERPROFILE", "SystemRoot", "SYSTEMROOT", "WINDIR", "TEMP", "TMP",
            "LANG", "LC_ALL", "CUDA_PATH", "CUDA_HOME", "CUDA_VISIBLE_DEVICES",
        }
        return {key: value for key, value in os.environ.items() if key in allowed}

    async def _run_probe(self, args: list[str], timeout: float = 15.0) -> subprocess.CompletedProcess[str]:
        executable = self._resolve_executable()
        try:
            return await asyncio.to_thread(
                subprocess.run, [executable, *args], capture_output=True, text=True,
                timeout=timeout, check=False, env=self._minimal_environment(),
            )
        except (OSError, subprocess.SubprocessError) as exc:
            raise InferenceUnavailable(f"Could not query llama-server ({args[0]}): {exc}") from exc

    async def _verify_runtime(self) -> None:
        if self._runtime_version is None:
            version = await self._run_probe(["--version"])
            output = (version.stdout + "\n" + version.stderr).strip()
            pinned_commit_prefix = LLAMA_CPP_SOURCE_COMMIT[:7]
            build_pattern = (
                rf"(?:\b{re.escape(LLAMA_CPP_BUILD_NUMBER)}(?:[^0-9]|$)"
                rf"|\bbuild\s+{LLAMA_CPP_BUILD_NUMBER.removeprefix('b')}(?:[^0-9]|$))"
            )
            if (version.returncode != 0 or not re.search(build_pattern, output)
                    or pinned_commit_prefix not in output.lower()):
                raise InferenceUnavailable(
                    f"llama-server build mismatch: required build {LLAMA_CPP_BUILD_NUMBER} "
                    f"from commit {LLAMA_CPP_SOURCE_COMMIT}, got exit={version.returncode}, "
                    f"output={output[-512:]!r}"
                )
            self._runtime_version = output[:1024]
        executable_path = Path(self._resolve_executable())
        try:
            executable_sha256 = await asyncio.to_thread(sha256_file, executable_path)
        except OSError as exc:
            raise InferenceUnavailable(f"Could not hash pinned llama-server executable: {exc}") from exc
        if self._runtime_sha256 is not None and executable_sha256 != self._runtime_sha256:
            raise InferenceUnavailable("llama-server executable changed after this platform verified it; restart and re-verify setup.")
        self._runtime_sha256 = executable_sha256
        if self.config.device_mode == "cuda" and self._gpu_device is None:
            if not any(gpu.vendor == "nvidia" and gpu.compute_backend == "cuda" for gpu in self.hardware.gpus):
                raise ResourceAdmissionError("CUDA was selected, but no NVIDIA CUDA-capable GPU was detected.")
            devices = [gpu for gpu in self.hardware.gpus if gpu.vendor == "nvidia" and gpu.compute_backend == "cuda"]
            if self.config.device_index >= len(devices):
                raise ResourceAdmissionError(f"Requested CUDA device {self.config.device_index} was not detected.")
            if devices[self.config.device_index].free_memory_bytes is None:
                raise ResourceAdmissionError(
                    f"Available VRAM for CUDA device {self.config.device_index} is unknown."
                )
            listing = await self._run_probe(["--list-devices"])
            if listing.returncode != 0:
                raise InferenceUnavailable(f"llama-server --list-devices failed: {listing.stderr[-1024:]}")
            alias = f"CUDA{self.config.device_index}"
            device_lines = (listing.stdout + listing.stderr).splitlines()
            line = next((item for item in device_lines
                         if re.match(rf"^\s*{re.escape(alias)}\s*:", item)), None)
            if line is None:
                raise InferenceUnavailable(
                    f"llama-server build does not expose detected CUDA device {alias}; no CPU fallback was attempted."
                )
            description = line.split(":", 1)[1].split("(", 1)[0].strip()
            detected_name = devices[self.config.device_index].name

            def normalize(value: str) -> str:
                return re.sub(r"[^a-z0-9]", "", value.lower())

            if not description or normalize(description) != normalize(detected_name):
                raise InferenceUnavailable(
                    f"CUDA device mapping is ambiguous: llama-server reports {alias} as {description!r}, "
                    f"but nvidia-smi device {self.config.device_index} is {detected_name!r}."
                )
            self._gpu_device = alias

    async def _validate_model(self, registered: RegisteredModel) -> GGUFIdentity:
        manifest = registered.manifest
        if manifest.runtime != self.backend_id:
            raise InferenceUnavailable(f"Manifest runtime must be {self.backend_id!r}")
        if manifest.model_format.lower() != "gguf" or "text" not in manifest.modalities:
            raise InferenceUnavailable("llama-server backend requires a text-capable GGUF model")
        if not manifest.model_id or not manifest.version or not manifest.publisher or not manifest.source or not manifest.license_id:
            raise InferenceUnavailable("Model identity, version, publisher, source and license must be declared")
        metadata = manifest.metadata or {}
        for field in ("quantization", "upstream_model_id", "upstream_revision", "conversion_source", "conversion_revision"):
            if not isinstance(metadata.get(field), str) or not metadata[field].strip():
                raise InferenceUnavailable(f"Model manifest metadata must record {field}")
        if not registered.model_path.is_file():
            raise InferenceUnavailable(f"Model file is missing: {registered.model_path}")
        actual_sha = await asyncio.to_thread(sha256_file, registered.model_path)
        if actual_sha != manifest.sha256 or actual_sha != registered.verified_sha256:
            raise InferenceUnavailable("GGUF checksum differs from manifest/registry; refusing to load")
        try:
            identity = await asyncio.to_thread(read_gguf_identity, registered.model_path)
        except GGUFError as exc:
            raise InferenceUnavailable(f"Invalid GGUF model file: {exc}") from exc
        if (not identity.tokenizer_model or not identity.tokenizer_pre or not identity.token_count
                or not identity.chat_template_sha256 or not identity.chat_template_bytes
                or identity.bos_token_id is None or identity.eos_token_id is None):
            raise InferenceUnavailable(
                "GGUF tokenizer model/pre-tokenizer, vocabulary, BOS/EOS IDs, and chat template "
                "must be present and structurally valid before chat inference."
            )
        arch = identity.architecture.lower().replace("_", "").replace("-", "").replace(".", "")
        declared_arch = manifest.architecture.lower().replace("_", "").replace("-", "").replace(".", "")
        if arch not in _SUPPORTED_ARCHES:
            raise InferenceUnavailable(
                f"Unsupported GGUF architecture {identity.architecture!r}; this RIISHE adapter supports "
                f"{', '.join(sorted(_SUPPORTED_ARCHES))} only."
            )
        if declared_arch != arch:
            raise InferenceUnavailable(
                f"Manifest architecture {manifest.architecture!r} does not match GGUF architecture {identity.architecture!r}"
            )
        declared_quant = str(metadata["quantization"]).upper().replace("-", "_").replace(" ", "")
        actual_quant = identity.quantization.upper().replace("-", "_").replace(" ", "")
        if declared_quant != actual_quant:
            raise InferenceUnavailable(
                f"Manifest quantization {metadata['quantization']!r} does not match GGUF file_type {identity.quantization!r}"
            )
        if identity.context_length is None:
            raise InferenceUnavailable("GGUF has no architecture context_length metadata; refusing an unbounded context claim")
        if self.config.context_size > identity.context_length:
            raise InferenceUnavailable(
                f"Configured context {self.config.context_size} exceeds GGUF training context {identity.context_length}; "
                "change context explicitly after reviewing the model card."
            )
        if manifest.minimum_ram_bytes <= 0:
            raise ResourceAdmissionError("Manifest must state a non-zero measured minimum RAM requirement")
        if self.config.device_mode == "cpu":
            if manifest.minimum_vram_bytes > 0:
                raise ResourceAdmissionError("This model manifest requires VRAM, but CPU mode was explicitly selected.")
        else:
            if manifest.minimum_vram_bytes <= 0:
                raise ResourceAdmissionError("CUDA mode requires a non-zero measured minimum_vram_bytes")
            devices = [gpu for gpu in self.hardware.gpus if gpu.vendor == "nvidia" and gpu.compute_backend == "cuda"]
            selected = devices[self.config.device_index] if self.config.device_index < len(devices) else None
            available_vram = selected.free_memory_bytes if selected else None
            if available_vram is None:
                raise ResourceAdmissionError(f"Available VRAM for CUDA device {self.config.device_index} is unknown.")
            if manifest.minimum_vram_bytes > available_vram:
                raise ResourceAdmissionError(
                    f"Model requires {manifest.minimum_vram_bytes} VRAM bytes; detected available VRAM on "
                    f"CUDA device {self.config.device_index} is {available_vram}. "
                    "No lower quantization or CPU fallback will be selected."
                )
        return identity

    def _acquire_model_process_lock(self, registered: RegisteredModel) -> None:
        if self._model_process_lock is not None:
            return
        try:
            self._model_process_lock = _ModelProcessLock.acquire(registered.model_path)
        except (BlockingIOError, OSError) as exc:
            raise InferenceUnavailable(
                "This user already has a BEAN AI llama-server loading the same model, "
                "or the per-user runtime lock could not be acquired. Stop that service before retrying."
            ) from exc

    def _release_model_process_lock(self) -> None:
        lock, self._model_process_lock = self._model_process_lock, None
        if lock is not None:
            lock.release()

    def _command(self, registered: RegisteredModel) -> list[str]:
        argv = [
            self._resolve_executable(), "--model", str(registered.model_path.resolve()),
            "--host", "127.0.0.1", "--port", "0", "--ctx-size", str(self.config.context_size),
            "--parallel", "1", "--alias", registered.manifest.model_id, "--no-webui",
        ]
        if self.config.device_mode == "cpu":
            argv.extend(["--device", "none", "--n-gpu-layers", "0"])
        else:
            argv.extend(["--device", self._gpu_device or "CUDA0", "--n-gpu-layers", str(self.config.gpu_layers)])
        return argv

    async def _pump_logs(self, reader: asyncio.StreamReader, name: str) -> None:
        pending = ""
        while True:
            chunk = await reader.read(4096)
            text = pending + chunk.decode("utf-8", errors="replace")
            parts = text.splitlines(keepends=True)
            pending = ""
            if parts and not parts[-1].endswith(("\n", "\r")) and chunk:
                pending = parts.pop()
            if not chunk and pending:
                parts.append(pending)
                pending = ""
            async with self._log_lock:
                for raw_line in parts:
                    line = raw_line.rstrip("\r\n")[-2048:]
                    self._log_lines.append(f"{name}: {line}")
                    match = _LISTEN_RE.search(line)
                    if match:
                        self._port = int(match.group(1))
                        self._port_event.set()
                    gpu_match = _GPU_LAYERS_RE.search(line)
                    if self._log_file is not None:
                        try:
                            self._log_file.write(line + "\n")
                            self._log_file.flush()
                        except OSError:
                            self._log_lines.append(f"{name}: log file write failed")
                    if gpu_match:
                        self._gpu_layers_reported = int(gpu_match.group(1))
                        self._gpu_layers_total = int(gpu_match.group(2))
            if not chunk:
                return

    def _logs(self) -> str:
        return "\n".join(self._log_lines)[-12_000:]

    def _open_log_file(self) -> None:
        if self.config.log_dir is None:
            self._log_file = None
            self._log_path = None
            return
        directory = Path(self.config.log_dir).expanduser().resolve()
        directory.mkdir(parents=True, exist_ok=True)
        stamp = time.strftime("%Y%m%dT%H%M%SZ", time.gmtime())
        path = directory / f"llama-server-{stamp}-{uuid.uuid4().hex[:12]}.log"
        self._log_file = path.open("x", encoding="utf-8", newline="\n")
        self._log_path = str(path)

    def _close_log_file(self) -> None:
        log_file, self._log_file = self._log_file, None
        if log_file is not None:
            log_file.close()

    async def _ensure_started(self, registered: RegisteredModel, identity: GGUFIdentity) -> None:
        key = (registered.manifest.model_id, registered.manifest.version, registered.verified_sha256)
        if self._process and self._process.returncode is None and self._loaded_key == key and self._port is not None:
            return
        if self._process is not None:
            await self._stop_process()
        if self._closed:
            raise InferenceUnavailable("llama.cpp backend has been shut down")
        await self._verify_runtime()
        self._model_identity = identity
        self._port = None
        self._port_event = asyncio.Event()
        self._log_lines.clear()
        self._gpu_layers_reported = None
        self._gpu_layers_total = None
        self._peak_rss_bytes = None
        self._peak_gpu_used_bytes = None
        self._launch_started = time.monotonic()
        argv = self._command(registered)
        self._acquire_model_process_lock(registered)
        process_options = {
            "stdin": asyncio.subprocess.DEVNULL, "stdout": asyncio.subprocess.PIPE,
            "stderr": asyncio.subprocess.PIPE, "cwd": str(registered.root),
            "env": self._minimal_environment(), "limit": 64 * 1024,
        }
        if os.name == "nt":
            # Keep Ctrl+Break cancellation of the owning BEAN CLI separate from the model server;
            # the CLI then performs an orderly server shutdown in its async finally path.
            process_options["creationflags"] = subprocess.CREATE_NEW_PROCESS_GROUP
        try:
            self._open_log_file()
            self._process = await asyncio.create_subprocess_exec(*argv, **process_options)
        except (OSError, ValueError) as exc:
            self._close_log_file()
            self._release_model_process_lock()
            raise InferenceUnavailable(f"Could not launch local llama-server: {exc}") from exc
        except BaseException:
            self._close_log_file()
            self._release_model_process_lock()
            raise
        assert self._process.stdout is not None and self._process.stderr is not None
        self._stdout_task = asyncio.create_task(self._pump_logs(self._process.stdout, "stdout"))
        self._stderr_task = asyncio.create_task(self._pump_logs(self._process.stderr, "stderr"))
        self._wait_task = asyncio.create_task(self._process.wait())
        deadline = time.monotonic() + self.config.startup_timeout_seconds
        port_wait = asyncio.create_task(self._port_event.wait())
        try:
            done, _ = await asyncio.wait(
                {port_wait, self._wait_task}, timeout=max(0.0, deadline - time.monotonic()),
                return_when=asyncio.FIRST_COMPLETED,
            )
            if self._wait_task in done:
                raise InferenceUnavailable(
                    f"llama-server exited during startup (code {self._process.returncode}): {self._logs()}"
                )
            if port_wait not in done:
                raise LlamaServerTimeout(f"Timed out waiting for llama-server loopback bind: {self._logs()}")
            await self._wait_until_healthy(deadline)
            props = await self._request_json("GET", "/props", None, deadline)
            self._validate_loaded_props(props, registered)
            if self.config.device_mode == "cuda" and (self._gpu_layers_reported is None or self._gpu_layers_reported < 1):
                raise InferenceUnavailable(
                    "CUDA was selected, but llama-server logs did not verify any layers offloaded to the GPU."
                )
            self._loaded_key = key
            self._sampler_task = asyncio.create_task(self._sample_usage())
        except BaseException:
            if not port_wait.done():
                port_wait.cancel()
            await asyncio.gather(port_wait, return_exceptions=True)
            await self._stop_process()
            raise

    async def _wait_until_healthy(self, deadline: float) -> None:
        last_status: int | None = None
        last_body = ""
        while time.monotonic() < deadline:
            if self._process is None or self._process.returncode is not None:
                code = self._process.returncode if self._process else None
                raise InferenceUnavailable(f"llama-server exited before readiness (code {code}): {self._logs()}")
            try:
                status, body = await self._request_bytes("GET", "/health", None,
                                                         min(2.0, deadline - time.monotonic()))
                last_status, last_body = status, body.decode("utf-8", errors="replace")[:1024]
                if status == 200:
                    document = json.loads(body)
                    if not isinstance(document, dict):
                        raise InferenceUnavailable("llama-server health endpoint returned a non-object JSON response")
                    if document.get("status") == "ok":
                        return
                    raise InferenceUnavailable(f"llama-server health endpoint reported {document.get('status')!r}")
                elif status != 503:
                    raise InferenceUnavailable(f"Unexpected llama-server health status {status}: {last_body}")
            except (TimeoutError, OSError, asyncio.IncompleteReadError, json.JSONDecodeError):
                pass
            await asyncio.sleep(min(0.1, max(0.0, deadline - time.monotonic())))
        raise LlamaServerTimeout(
            f"llama-server did not become healthy within {self.config.startup_timeout_seconds}s "
            f"(last_status={last_status}, response={last_body!r}): {self._logs()}"
        )

    def _validate_loaded_props(self, props: dict, registered: RegisteredModel) -> None:
        build_info = props.get("build_info")
        if (not isinstance(build_info, str)
                or not re.search(rf"(?<![A-Za-z0-9]){re.escape(LLAMA_CPP_BUILD_NUMBER)}(?:[^0-9]|$)", build_info)
                or LLAMA_CPP_SOURCE_COMMIT[:7] not in build_info.lower()):
            raise InferenceUnavailable(
                f"llama-server /props build identity does not match pinned build {LLAMA_CPP_BUILD_NUMBER} "
                f"from commit {LLAMA_CPP_SOURCE_COMMIT}"
            )
        model_path = props.get("model_path")
        alias = props.get("model_alias")
        try:
            actual_path = Path(model_path).resolve(strict=True) if isinstance(model_path, str) else None
        except OSError:
            actual_path = None
        if actual_path != registered.model_path.resolve(strict=True):
            raise InferenceUnavailable(
                f"llama-server loaded unexpected model path {model_path!r}; expected verified registered path"
            )
        if alias != registered.manifest.model_id:
            raise InferenceUnavailable(f"llama-server model alias mismatch: expected {registered.manifest.model_id!r}, got {alias!r}")
        settings = props.get("default_generation_settings", {})
        actual_context = settings.get("n_ctx") if isinstance(settings, dict) else None
        if type(actual_context) is not int or actual_context != self.config.context_size:
            raise InferenceUnavailable(
                f"llama-server context mismatch: configured {self.config.context_size}, reported {actual_context!r}"
            )

    async def _open_http(self, method: str, path: str, payload: dict | None, timeout: float):
        if self._port is None:
            raise InferenceUnavailable("llama-server has no verified loopback port")
        reader, writer = await asyncio.wait_for(asyncio.open_connection("127.0.0.1", self._port), timeout=timeout)
        try:
            body = b"" if payload is None else json.dumps(
                payload, ensure_ascii=False, separators=(",", ":"),
            ).encode("utf-8")
            if len(body) > 1_048_576:
                raise InferenceError("Local llama-server request exceeded 1 MiB")
            headers = [
                f"{method} {path} HTTP/1.1", f"Host: 127.0.0.1:{self._port}",
                "Connection: close", "Accept: application/json, text/event-stream",
                "Content-Length: " + str(len(body)),
            ]
            if payload is not None:
                headers.append("Content-Type: application/json")
            writer.write(("\r\n".join(headers) + "\r\n\r\n").encode("ascii") + body)
            await asyncio.wait_for(writer.drain(), timeout=timeout)
            status_line = await asyncio.wait_for(reader.readline(), timeout=timeout)
            if len(status_line) > 8192 or not status_line:
                raise InferenceError("Invalid HTTP response line from local llama-server")
            try:
                parts = status_line.decode("ascii").strip().split(" ", 2)
                status = int(parts[1])
            except (UnicodeError, IndexError, ValueError) as exc:
                raise InferenceError("Malformed HTTP status from local llama-server") from exc
            response_headers: dict[str, str] = {}
            header_bytes = 0
            while True:
                line = await asyncio.wait_for(reader.readline(), timeout=timeout)
                header_bytes += len(line)
                if not line or header_bytes > 65_536:
                    raise InferenceError("Invalid or oversized HTTP headers from local llama-server")
                if line in {b"\r\n", b"\n"}:
                    break
                if b":" not in line:
                    raise InferenceError("Malformed HTTP header from local llama-server")
                name, value = line.split(b":", 1)
                response_headers[name.decode("ascii", errors="replace").lower()] = value.decode("ascii", errors="replace").strip()
            return reader, writer, status, response_headers
        except BaseException:
            writer.close()
            try:
                await writer.wait_closed()
            except OSError:
                pass
            raise

    async def _body_chunks(self, reader: asyncio.StreamReader, headers: dict[str, str]) -> AsyncIterator[bytes]:
        transfer = headers.get("transfer-encoding", "").lower()
        if "chunked" in transfer:
            total = 0
            while True:
                line = await reader.readline()
                if not line or len(line) > 128:
                    raise InferenceError("Malformed chunked response from llama-server")
                size_text = line.split(b";", 1)[0].strip()
                try:
                    size = int(size_text, 16)
                except ValueError as exc:
                    raise InferenceError("Invalid HTTP chunk size from llama-server") from exc
                if size == 0:
                    trailer_bytes = 0
                    while True:
                        trailer = await reader.readline()
                        trailer_bytes += len(trailer)
                        if not trailer or len(trailer) > 8192 or trailer_bytes > 65_536:
                            raise InferenceError("Malformed or oversized HTTP chunk trailers")
                        if trailer in {b"\r\n", b"\n"}:
                            return
                total += size
                if total > self.config.max_response_bytes:
                    raise InferenceError("llama-server response exceeded configured response-size limit")
                chunk = await reader.readexactly(size)
                if await reader.readexactly(2) != b"\r\n":
                    raise InferenceError("Malformed HTTP chunk terminator")
                yield chunk
            return
        content_length = headers.get("content-length")
        if content_length is not None:
            try:
                remaining = int(content_length)
            except ValueError as exc:
                raise InferenceError("Invalid Content-Length from llama-server") from exc
            if remaining < 0 or remaining > self.config.max_response_bytes:
                raise InferenceError("llama-server response exceeded configured response-size limit")
            while remaining:
                chunk = await reader.read(min(16_384, remaining))
                if not chunk:
                    raise InferenceError("Truncated response body from llama-server")
                remaining -= len(chunk)
                yield chunk
            return
        total = 0
        while chunk := await reader.read(16_384):
            total += len(chunk)
            if total > self.config.max_response_bytes:
                raise InferenceError("llama-server response exceeded configured response-size limit")
            yield chunk

    async def _request_bytes(self, method: str, path: str, payload: dict | None, timeout: float) -> tuple[int, bytes]:
        async with asyncio.timeout(timeout):
            reader, writer, status, headers = await self._open_http(method, path, payload, timeout)
            try:
                chunks = bytearray()
                async for chunk in self._body_chunks(reader, headers):
                    chunks.extend(chunk)
                return status, bytes(chunks)
            finally:
                writer.close()
                try:
                    await writer.wait_closed()
                except OSError:
                    pass

    async def _request_json(self, method: str, path: str, payload: dict | None, deadline: float) -> dict:
        try:
            status, body = await self._request_bytes(
                method, path, payload, max(0.01, min(5.0, deadline - time.monotonic())),
            )
        except TimeoutError as exc:
            raise LlamaServerTimeout(f"llama-server request timed out at {path}") from exc
        if status != 200:
            raise InferenceUnavailable(
                f"Local llama-server returned HTTP {status} for {path}: {body[:1024].decode('utf-8', errors='replace')}"
            )
        try:
            result = json.loads(body)
        except (UnicodeError, json.JSONDecodeError) as exc:
            raise InferenceError(f"Invalid JSON from llama-server {path}") from exc
        if not isinstance(result, dict):
            raise InferenceError(f"Invalid response type from llama-server {path}")
        return result

    async def _count_prompt_tokens(self, messages: tuple[dict[str, str], ...], model_id: str,
                                   deadline: float) -> int:
        result = await self._request_json("POST", "/v1/chat/completions/input_tokens",
                                          {"model": model_id, "messages": list(messages)}, deadline)
        count = result.get("input_tokens")
        if type(count) is not int or count < 0:
            raise InferenceError("llama-server token-count endpoint returned an invalid input_tokens value")
        return count

    async def _sample_usage(self) -> None:
        while self._process is not None and self._process.returncode is None:
            pid = self._process.pid
            rss = await asyncio.to_thread(_process_rss_bytes, pid)
            if rss is not None:
                self._peak_rss_bytes = max(self._peak_rss_bytes or 0, rss)
            if self.config.device_mode == "cuda":
                gpu_used = await asyncio.to_thread(_nvidia_memory_used_bytes, self.config.device_index)
                if gpu_used is not None:
                    self._peak_gpu_used_bytes = max(self._peak_gpu_used_bytes or 0, gpu_used)
            await asyncio.sleep(0.5)

    def _runtime_metadata(self, registered: RegisteredModel, input_tokens: int,
                          elapsed: float, first_token: float | None, chunks: int,
                          completion_id: str, server_timings: dict | None) -> dict[str, str | int | float | bool]:
        result: dict[str, str | int | float | bool] = {
            "backend_id": self.backend_id,
            "backend_version": self._runtime_version or "unknown",
            "backend_source_commit": LLAMA_CPP_SOURCE_COMMIT,
            "backend_binary_sha256": self._runtime_sha256 or "unknown",
            "model_id": registered.manifest.model_id,
            "model_version": registered.manifest.version,
            "model_sha256": registered.verified_sha256,
            "gguf_architecture": self._model_identity.architecture if self._model_identity else "unknown",
            "quantization": self._model_identity.quantization if self._model_identity else "unknown",
            "context_size": self.config.context_size,
            "device_mode": self.config.device_mode,
            "input_tokens": input_tokens,
            "generation_seconds": round(elapsed, 4),
            "stream_chunks": chunks,
            "server_completion_id": completion_id or "",
            "local_address": self.local_address or "",
        }
        if first_token is not None:
            result["time_to_first_token_seconds"] = round(first_token, 4)
        if self.config.device_mode == "cuda":
            result["cuda_device"] = self._gpu_device or "unknown"
            result["gpu_layers_requested"] = self.config.gpu_layers
        if self._gpu_layers_reported is not None:
            result["gpu_layers_reported"] = self._gpu_layers_reported
        if self._gpu_layers_total is not None:
            result["gpu_layers_total"] = self._gpu_layers_total
        if self._log_path is not None:
            result["runtime_log_path"] = self._log_path
        if self._peak_rss_bytes is not None:
            result["peak_process_rss_bytes"] = self._peak_rss_bytes
        if self._peak_gpu_used_bytes is not None:
            result["peak_device_memory_used_bytes"] = self._peak_gpu_used_bytes
        if server_timings:
            for source, target in (("prompt_n", "server_prompt_tokens"),
                                   ("prompt_ms", "server_prompt_ms"),
                                   ("predicted_n", "server_generated_tokens"),
                                   ("predicted_ms", "server_generation_ms")):
                value = server_timings.get(source)
                if isinstance(value, (int, float)) and not isinstance(value, bool):
                    result[target] = value
        result["measured_input_tokens"] = input_tokens
        return result

    async def stream(self, registered: RegisteredModel, request: InferenceRequest,
                     request_id: str, cancel: asyncio.Event) -> AsyncIterator[RuntimeEvent]:
        request.validate()
        if self._closed:
            raise InferenceUnavailable("llama.cpp backend is shut down")
        if request.model_id != registered.manifest.model_id:
            raise InferenceError("Request model ID does not match the verified GGUF manifest")
        if request.version is not None and request.version != registered.manifest.version:
            raise InferenceError("Request model version does not match the verified GGUF manifest")
        if cancel.is_set():
            raise InferenceCancelled("Inference was cancelled before model startup")
        async with self._request_lock:
            identity = await self._validate_model(registered)
            await self._ensure_started(registered, identity)
            messages = request.messages or ({"role": "user", "content": request.prompt},)
            deadline = time.monotonic() + self.config.request_timeout_seconds
            input_tokens = await self._count_prompt_tokens(messages, registered.manifest.model_id, deadline)
            if input_tokens + request.max_tokens > self.config.context_size:
                raise InferenceError(
                    f"Request needs {input_tokens} prompt + {request.max_tokens} output tokens, exceeding "
                    f"configured context {self.config.context_size}. No truncation was performed."
                )
            if cancel.is_set():
                await self._stop_process()
                raise InferenceCancelled("Inference was cancelled before chat generation")
            payload: dict[str, object] = {
                "model": registered.manifest.model_id,
                "messages": list(messages), "stream": True,
                "max_tokens": request.max_tokens, "temperature": request.temperature,
                "top_p": request.top_p,
            }
            if request.stop:
                payload["stop"] = list(request.stop)
            if request.seed is not None:
                payload["seed"] = request.seed
            try:
                reader, writer, status, headers = await self._open_http(
                    "POST", "/v1/chat/completions", payload,
                    max(0.01, min(10.0, deadline - time.monotonic())),
                )
            except (TimeoutError, OSError) as exc:
                await self._stop_process()
                raise InferenceUnavailable(f"Could not reach the loopback llama-server: {exc}; {self._logs()}") from exc
            if status != 200:
                try:
                    error_body = bytearray()
                    async for part in self._body_chunks(reader, headers):
                        error_body.extend(part)
                        if len(error_body) > 4096:
                            break
                finally:
                    writer.close()
                    await self._stop_process()
                raise InferenceUnavailable(
                    f"llama-server rejected chat request (HTTP {status}): "
                    f"{error_body[:2048].decode('utf-8', errors='replace')}"
                )

            started_at = time.monotonic()
            first_token_at: float | None = None
            output_bytes = 0
            chunks = 0
            completion_id = ""
            server_timings: dict | None = None
            completed = False
            body_iter = self._body_chunks(reader, headers)
            event_iter = _sse_events(body_iter, self.config.max_response_bytes)
            next_event = asyncio.create_task(event_iter.__anext__())
            cancel_wait = asyncio.create_task(cancel.wait())
            yield RuntimeEvent("started", request_id, model_id=registered.manifest.model_id,
                               metadata={"backend_id": self.backend_id,
                                         "backend_version": self._runtime_version or "unknown",
                                         "model_sha256": registered.verified_sha256,
                                         "device_mode": self.config.device_mode,
                                         "context_size": self.config.context_size,
                                         "runtime_log_path": self._log_path or "",
                                         "local_only": True})
            try:
                while True:
                    remaining = deadline - time.monotonic()
                    if remaining <= 0:
                        raise LlamaServerTimeout("llama-server chat request timed out")
                    done, _ = await asyncio.wait(
                        {next_event, cancel_wait, self._wait_task}, timeout=remaining,
                        return_when=asyncio.FIRST_COMPLETED,
                    )
                    if cancel_wait in done and cancel.is_set():
                        raise InferenceCancelled("llama-server chat request cancelled")
                    if self._wait_task and self._wait_task in done:
                        raise InferenceUnavailable(
                            f"llama-server crashed during inference (exit={self._process.returncode if self._process else None}): "
                            f"{self._logs()}"
                        )
                    if not done:
                        raise LlamaServerTimeout("llama-server chat request timed out")
                    try:
                        event_data = next_event.result()
                    except StopAsyncIteration:
                        raise InferenceError("llama-server SSE ended without the [DONE] terminator")
                    if event_data == "[DONE]":
                        completed = True
                        metadata = self._runtime_metadata(
                            registered, input_tokens, time.monotonic() - started_at,
                            first_token_at - started_at if first_token_at else None,
                            chunks, completion_id, server_timings,
                        )
                        yield RuntimeEvent("done", request_id, model_id=registered.manifest.model_id,
                                           metadata=metadata)
                        break
                    try:
                        packet = json.loads(event_data)
                    except json.JSONDecodeError as exc:
                        raise InferenceError("llama-server streamed invalid JSON") from exc
                    if not isinstance(packet, dict):
                        raise InferenceError("llama-server stream packet was not an object")
                    if packet.get("error"):
                        raise InferenceError(f"llama-server generation error: {str(packet['error'])[:1024]}")
                    completion_id = str(packet.get("id", completion_id))[:256]
                    usage = packet.get("timings") or packet.get("usage")
                    if isinstance(usage, dict):
                        server_timings = usage
                    choices = packet.get("choices", [])
                    if not isinstance(choices, list):
                        raise InferenceError("llama-server chat choices must be an array")
                    for choice in choices:
                        if not isinstance(choice, dict):
                            continue
                        delta = choice.get("delta", {})
                        if not isinstance(delta, dict):
                            continue
                        content = delta.get("content")
                        if content is None:
                            continue  # reasoning_content is intentionally not surfaced as assistant text
                        if not isinstance(content, str):
                            raise InferenceError("llama-server emitted a non-text chat delta")
                        if not content:
                            continue
                        output_bytes += len(content.encode("utf-8"))
                        if output_bytes > self.config.max_response_bytes:
                            raise InferenceError("Generated response exceeded configured output-size limit")
                        chunks += 1
                        if first_token_at is None:
                            first_token_at = time.monotonic()
                        yield RuntimeEvent("token", request_id, text=content,
                                           model_id=registered.manifest.model_id,
                                           metadata={"content_kind": "model_generated_text"})
                    next_event = asyncio.create_task(event_iter.__anext__())
                if output_bytes == 0:
                    raise InferenceError("llama-server completed without any assistant content")
            except (InferenceCancelled, LlamaServerTimeout):
                await self._stop_process()
                raise
            except asyncio.CancelledError:
                await self._stop_process()
                raise
            except (OSError, asyncio.IncompleteReadError, InferenceError):
                if self._process is None or self._process.returncode is not None:
                    await self._stop_process()
                raise
            finally:
                cancel_wait.cancel()
                if not next_event.done():
                    next_event.cancel()
                await asyncio.gather(cancel_wait, next_event, return_exceptions=True)
                writer.close()
                try:
                    await writer.wait_closed()
                except OSError:
                    pass
                if not completed and self._process is not None and self._process.returncode is None:
                    # Closing a client stream is not assumed to cancel generation: stop the server.
                    await self._stop_process()

    async def _stop_process(self) -> None:
        process = self._process
        self._process = None
        self._port = None
        self._loaded_key = None
        sampler, self._sampler_task = self._sampler_task, None
        if sampler and sampler is not asyncio.current_task():
            sampler.cancel()
            await asyncio.gather(sampler, return_exceptions=True)
        if process is not None and process.returncode is None:
            try:
                if os.name == "nt" and hasattr(signal, "CTRL_BREAK_EVENT"):
                    # The server has its own process group. Ask its console-control handler
                    # to stop first; only force termination if it ignores the bounded grace period.
                    process.send_signal(signal.CTRL_BREAK_EVENT)
                else:
                    process.terminate()
            except (ProcessLookupError, OSError):
                pass
            try:
                await asyncio.wait_for(process.wait(), timeout=self.config.shutdown_timeout_seconds)
            except TimeoutError:
                try:
                    process.kill()
                except ProcessLookupError:
                    pass
                await process.wait()
        for task in (self._stdout_task, self._stderr_task, self._wait_task):
            if task and task is not asyncio.current_task() and not task.done():
                try:
                    await asyncio.wait_for(task, timeout=1.0)
                except TimeoutError:
                    task.cancel()
                    await asyncio.gather(task, return_exceptions=True)
        self._stdout_task = self._stderr_task = self._wait_task = None
        self._close_log_file()
        self._release_model_process_lock()

    async def close(self) -> None:
        self._closed = True
        # _stop_process is idempotent, so a failed first shutdown can be retried.
        await self._stop_process()


async def _sse_events(chunks: AsyncIterator[bytes], max_bytes: int) -> AsyncIterator[str]:
    buffer = bytearray()
    data_lines: list[bytes] = []
    event_bytes = 0
    consumed = 0
    async for chunk in chunks:
        consumed += len(chunk)
        if consumed > max_bytes:
            raise InferenceError("SSE response exceeded configured response-size limit")
        buffer.extend(chunk)
        if len(buffer) > 1_048_576:
            raise InferenceError("SSE line exceeded 1 MiB safety limit")
        while b"\n" in buffer:
            line, _, rest = buffer.partition(b"\n")
            buffer = bytearray(rest)
            if line.endswith(b"\r"):
                line = line[:-1]
            if not line:
                if data_lines:
                    try:
                        yield b"\n".join(data_lines).decode("utf-8")
                    except UnicodeDecodeError as exc:
                        raise InferenceError("SSE data was not valid UTF-8") from exc
                    data_lines.clear()
                    event_bytes = 0
                continue
            if line.startswith(b":"):
                continue
            field, sep, value = line.partition(b":")
            if field == b"data":
                if sep.startswith(b":") and value.startswith(b" "):
                    value = value[1:]
                data_lines.append(value)
                event_bytes += len(value)
                if event_bytes > 1_048_576:
                    raise InferenceError("SSE event exceeded 1 MiB safety limit")
    if buffer:
        line = bytes(buffer).rstrip(b"\r")
        if line.startswith(b"data:"):
            data_lines.append(line[5:].lstrip(b" "))
    if data_lines:
        try:
            yield b"\n".join(data_lines).decode("utf-8")
        except UnicodeDecodeError as exc:
            raise InferenceError("SSE data was not valid UTF-8") from exc


def _process_rss_bytes(pid: int) -> int | None:
    if os.name == "nt":
        class PROCESS_MEMORY_COUNTERS_EX(ctypes.Structure):
            _fields_ = [("cb", ctypes.c_ulong), ("PageFaultCount", ctypes.c_ulong),
                        ("PeakWorkingSetSize", ctypes.c_size_t), ("WorkingSetSize", ctypes.c_size_t),
                        ("QuotaPeakPagedPoolUsage", ctypes.c_size_t), ("QuotaPagedPoolUsage", ctypes.c_size_t),
                        ("QuotaPeakNonPagedPoolUsage", ctypes.c_size_t), ("QuotaNonPagedPoolUsage", ctypes.c_size_t),
                        ("PagefileUsage", ctypes.c_size_t), ("PeakPagefileUsage", ctypes.c_size_t),
                        ("PrivateUsage", ctypes.c_size_t)]
        try:
            handle = ctypes.windll.kernel32.OpenProcess(0x1000, False, pid)
            if not handle:
                return None
            counters = PROCESS_MEMORY_COUNTERS_EX()
            counters.cb = ctypes.sizeof(counters)
            ok = ctypes.windll.psapi.GetProcessMemoryInfo(handle, ctypes.byref(counters), counters.cb)
            ctypes.windll.kernel32.CloseHandle(handle)
            return int(counters.WorkingSetSize) if ok else None
        except (AttributeError, OSError):
            return None
    status = Path(f"/proc/{pid}/status")
    try:
        for line in status.read_text().splitlines():
            if line.startswith("VmRSS:"):
                pieces = line.split()
                return int(pieces[1]) * 1024 if len(pieces) >= 2 else None
    except (OSError, ValueError):
        pass
    if shutil.which("ps"):
        try:
            result = subprocess.run(["ps", "-o", "rss=", "-p", str(pid)], capture_output=True,
                                    text=True, timeout=1.0, check=True)
            return int(result.stdout.strip()) * 1024
        except (OSError, ValueError, subprocess.SubprocessError):
            pass
    return None


def _nvidia_memory_used_bytes(device_index: int) -> int | None:
    executable = shutil.which("nvidia-smi")
    if not executable:
        return None
    try:
        result = subprocess.run([
            executable, f"--id={device_index}", "--query-gpu=memory.used",
            "--format=csv,noheader,nounits",
        ], capture_output=True, text=True, timeout=2.0, check=True)
        values = [int(line.strip()) for line in result.stdout.splitlines() if line.strip()]
        return values[0] * 1024 * 1024 if len(values) == 1 else None
    except (OSError, ValueError, subprocess.SubprocessError):
        return None
