"""Opt-in, local LAXII image inference, separate from text chat and portrait approval.

No model or executable is bundled. A curator must supply exact immutable locks;
a self-declared manifest alone is not authorization to execute a model.
"""
from __future__ import annotations

import asyncio
import hashlib
import json
import os
import re
import time
import struct
import sys
import tempfile
import zlib
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import AsyncIterator

from .hardware import HardwareSnapshot
from .models import ModelRegistry, RegisteredModel, sha256_file
from .resources import ResourceManager, ResourceRequest
from .runtime import InferenceCancelled, InferenceUnavailable

MAX_IMAGE_BYTES = 16 * 1024 * 1024
MAX_PIXELS = 1024 * 1024
BACKEND_ID = "sd-cli"
# Only a single-file SD1.x checkpoint; other architectures need separately verified
# encoders/VAEs and are intentionally unsupported by this initial adapter.
LICENSES = frozenset({"creativeml-openrail-m"})
PINNED_RUNTIME_REVISION = "6f3aac65c75655a78a07201433b9410a669f3040"
_SHA = re.compile(r"[0-9a-f]{64}\Z")
_REV = re.compile(r"[0-9a-f]{40}\Z")


class ImageError(ValueError):
    pass


@dataclass(frozen=True, slots=True)
class CreatureVisualBrief:
    companion_id: str
    name: str
    appearance: str
    style: str = "friendly illustrated creature portrait"

    def prompt(self) -> str:
        if (not isinstance(self.companion_id, str) or
                not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._-]{0,95}", self.companion_id) or
                not isinstance(self.name, str) or not 1 <= len(self.name.strip()) <= 48 or
                not isinstance(self.appearance, str) or not 1 <= len(self.appearance.strip()) <= 1200 or
                not isinstance(self.style, str) or not 1 <= len(self.style.strip()) <= 120 or
                any("\x00" in text for text in (self.name, self.appearance, self.style))):
            raise ImageError("Creature visual brief is incomplete or oversized")
        text = (f"Portrait of a creature named {self.name.strip()}. "
                f"Appearance: {self.appearance.strip()}. Style: {self.style.strip()}.")
        if len(text.encode("utf-8")) > 4096:
            raise ImageError("Creature visual brief exceeds prompt limit")
        return text


@dataclass(frozen=True, slots=True)
class ImageRequest:
    model_id: str
    prompt: str
    width: int = 512
    height: int = 512
    steps: int = 20
    seed: int = 42
    version: str | None = None
    brief_companion_id: str | None = None

    @classmethod
    def from_brief(cls, model_id: str, brief: CreatureVisualBrief, **parameters) -> "ImageRequest":
        if not isinstance(brief, CreatureVisualBrief):
            raise ImageError("A validated creature visual brief is required")
        request = cls(model_id, brief.prompt(), brief_companion_id=brief.companion_id, **parameters)
        request.validate()
        return request

    def validate(self) -> None:
        if (self.brief_companion_id is not None and
                (not isinstance(self.brief_companion_id, str) or
                 not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._-]{0,95}", self.brief_companion_id))):
            raise ImageError("Image request has an invalid companion reference")
        if not isinstance(self.model_id, str) or not self.model_id or (self.version is not None and
                (not isinstance(self.version, str) or not self.version)):
            raise ImageError("A model ID and optional exact version are required")
        if (not isinstance(self.prompt, str) or not self.prompt.strip() or
                len(self.prompt.encode("utf-8")) > 4096 or "\x00" in self.prompt):
            raise ImageError("Image prompt must be non-empty and at most 4 KiB")
        if (type(self.width) is not int or type(self.height) is not int or
                not 64 <= self.width <= 1024 or not 64 <= self.height <= 1024 or
                self.width % 64 or self.height % 64 or self.width * self.height > MAX_PIXELS):
            raise ImageError("Image dimensions must be multiples of 64 within 64..1024 and one megapixel")
        if type(self.steps) is not int or not 1 <= self.steps <= 50:
            raise ImageError("Image steps must be within 1..50")
        if type(self.seed) is not int or not 0 <= self.seed <= 2**31 - 1:
            raise ImageError("Image seed must be a non-negative signed 32-bit integer")


@dataclass(frozen=True, slots=True)
class ImageModelLock:
    """Curator-approved immutable identity; NOT inferred from an untrusted manifest."""
    model_id: str
    version: str
    sha256: str
    publisher: str
    source: str
    license_id: str
    architecture: str = "sd1"
    model_format: str = "safetensors"
    runtime: str = BACKEND_ID
    minimum_ram_bytes: int = 0
    minimum_vram_bytes: int = 0
    cpu_fallback_ram_bytes: int = 0

    def matches(self, model: RegisteredModel) -> bool:
        m = model.manifest
        return (m.model_id, m.version, m.sha256, m.publisher, m.source, m.license_id,
                m.architecture, m.model_format, m.runtime, m.minimum_ram_bytes,
                m.minimum_vram_bytes, (m.metadata or {}).get("cpu_fallback_ram_bytes", 0)) == (
                    self.model_id, self.version, self.sha256, self.publisher, self.source,
                    self.license_id, self.architecture, self.model_format, self.runtime,
                    self.minimum_ram_bytes, self.minimum_vram_bytes, self.cpu_fallback_ram_bytes)

    def validate(self) -> None:
        if (not _SHA.fullmatch(self.sha256) or not self.model_id or not self.version or
                not self.publisher or not self.source or self.license_id not in LICENSES or
                self.architecture != "sd1" or self.model_format != "safetensors" or
                self.runtime != BACKEND_ID or not self.source.startswith("hf://") or
                not _REV.fullmatch(self.source.rsplit("@", 1)[-1]) or
                type(self.minimum_ram_bytes) is not int or self.minimum_ram_bytes < 1 or
                type(self.minimum_vram_bytes) is not int or self.minimum_vram_bytes < 0 or
                type(self.cpu_fallback_ram_bytes) is not int or self.cpu_fallback_ram_bytes < 0):
            raise ImageError("Image model lock requires an exact approved artifact, immutable source and license")


def verify_model(model: RegisteredModel, lock: ImageModelLock) -> None:
    lock.validate()
    m = model.manifest
    if (not lock.matches(model) or m.modalities != ("image",) or "LAXII" not in m.capabilities or
            "RIISHE" in m.capabilities or model.verified_sha256 != lock.sha256 or
            not model.model_path.name.lower().endswith(".safetensors") or
            m.minimum_ram_bytes < 1):
        raise InferenceUnavailable("LAXII model metadata, modality, format or immutable lock is incompatible")


def decode_png(data: bytes, expected_width: int, expected_height: int) -> tuple[int, int]:
    """Strict PNG CRC/IDAT/scanline decode with bounded allocation; RGB/RGBA 8-bit only."""
    if not isinstance(data, bytes) or not 45 <= len(data) <= MAX_IMAGE_BYTES or not data.startswith(b"\x89PNG\r\n\x1a\n"):
        raise ImageError("Invalid or oversized PNG signature")
    offset = 8
    width = height = channels = 0
    compressed = bytearray()
    seen_ihdr = seen_idat = seen_iend = False
    while offset < len(data):
        if offset + 12 > len(data):
            raise ImageError("Truncated PNG chunk")
        size = struct.unpack_from(">I", data, offset)[0]
        end = offset + 12 + size
        if size > MAX_IMAGE_BYTES or end > len(data):
            raise ImageError("Invalid PNG chunk size")
        tag = data[offset + 4:offset + 8]
        value = data[offset + 8:offset + 8 + size]
        crc = struct.unpack_from(">I", data, offset + 8 + size)[0]
        if zlib.crc32(tag + value) & 0xffffffff != crc:
            raise ImageError("PNG checksum mismatch")
        if not seen_ihdr and tag != b"IHDR":
            raise ImageError("PNG must start with IHDR")
        if tag == b"IHDR":
            if seen_ihdr or size != 13:
                raise ImageError("Invalid PNG header")
            width, height, depth, color, compression, filtering, interlace = struct.unpack(">IIBBBBB", value)
            channels = {2: 3, 6: 4}.get(color, 0)
            if (width != expected_width or height != expected_height or width * height > MAX_PIXELS or
                    depth != 8 or not channels or compression or filtering or interlace):
                raise ImageError("Unsupported or mismatched PNG dimensions/pixels")
            seen_ihdr = True
        elif tag == b"IDAT":
            if seen_iend or len(compressed) + size > MAX_IMAGE_BYTES:
                raise ImageError("Excessive PNG payload")
            compressed.extend(value)
            seen_idat = True
        elif tag == b"IEND":
            if not seen_idat or size or end != len(data):
                raise ImageError("Invalid PNG end")
            seen_iend = True
        elif tag[0] & 32 == 0 or seen_iend:
            raise ImageError("Unsupported critical PNG chunk")
        offset = end
    if not seen_iend:
        raise ImageError("PNG stream is incomplete")
    row_bytes = width * channels
    expected = height * (row_bytes + 1)
    try:
        decoder = zlib.decompressobj()
        raw = decoder.decompress(compressed, expected + 1)
        if len(raw) > expected:
            raise ImageError("PNG pixels exceed their dimensions")
        raw += decoder.flush(expected + 1 - len(raw))
    except (zlib.error, ValueError) as exc:
        raise ImageError("PNG pixels cannot be decoded") from exc
    if len(raw) != expected or not decoder.eof or decoder.unused_data or decoder.unconsumed_tail:
        raise ImageError("Incomplete, oversized or trailing PNG pixel data")
    # Reverse every PNG filter; a successful zlib decode alone is not a pixel decode.
    previous = bytearray(row_bytes)
    for y in range(height):
        pos = y * (row_bytes + 1)
        filter_type = raw[pos]
        if filter_type > 4:
            raise ImageError("Invalid PNG scanline filter")
        row = bytearray(raw[pos + 1:pos + 1 + row_bytes])
        for x in range(row_bytes):
            left = row[x - channels] if x >= channels else 0
            up = previous[x]
            upper_left = previous[x - channels] if x >= channels else 0
            if filter_type == 1:
                predictor = left
            elif filter_type == 2:
                predictor = up
            elif filter_type == 3:
                predictor = (left + up) // 2
            elif filter_type == 4:
                p = left + up - upper_left
                distances = (abs(p - left), abs(p - up), abs(p - upper_left))
                predictor = (left, up, upper_left)[distances.index(min(distances))]
            else:
                predictor = 0
            row[x] = (row[x] + predictor) & 255
        previous = row
    return width, height


@dataclass(frozen=True, slots=True)
class ImageProvenance:
    prompt: str
    model_id: str
    model_version: str
    model_sha256: str
    runtime_revision: str
    seed: int
    steps: int
    generated_unix: float
    brief_companion_id: str | None = None

    def validate(self) -> None:
        ImageRequest(self.model_id, self.prompt, seed=self.seed, steps=self.steps,
                     version=self.model_version, brief_companion_id=self.brief_companion_id).validate()
        if (not isinstance(self.model_sha256, str) or not _SHA.fullmatch(self.model_sha256) or
                self.runtime_revision != PINNED_RUNTIME_REVISION or
                type(self.generated_unix) not in (int, float) or
                not 0 < self.generated_unix < 10**11):
            raise ImageError("Generated image provenance is invalid")


@dataclass(frozen=True, slots=True)
class ImageResult:
    asset_id: str
    relative_path: str
    sha256: str
    width: int
    height: int
    size_bytes: int
    origin: str = "generated-unapproved"
    provenance: dict | None = None


@dataclass(frozen=True, slots=True)
class ImageProgress:
    stage: str  # running only; not a fabricated sample-step percentage
    elapsed_seconds: float


class GeneratedImageStore:
    """Content-addressed staging area; never writes a companion portrait field."""
    def __init__(self, root: Path):
        self.root = Path(root)

    def _folder(self) -> Path:
        if (self.root.is_symlink() or (self.root / "generated").is_symlink() or
                (self.root / "generated" / "laxii").is_symlink()):
            raise ImageError("Generated asset storage cannot be redirected by a symlink")
        folder = self.root / "generated" / "laxii"
        folder.mkdir(parents=True, exist_ok=True)
        return folder

    def accept(self, data: bytes, width: int, height: int,
               provenance: ImageProvenance | None = None) -> ImageResult:
        decode_png(data, width, height)
        if provenance is not None:
            if not isinstance(provenance, ImageProvenance):
                raise ImageError("Generated image provenance must be typed")
            provenance.validate()
        digest = hashlib.sha256(data).hexdigest()
        folder = self._folder()
        destination = folder / f"{digest}.png"
        if destination.is_symlink() or (destination.exists() and
                (destination.stat().st_size > MAX_IMAGE_BYTES or destination.read_bytes() != data)):
            raise ImageError("Generated asset path conflicts with existing data")
        if not destination.exists():
            # Private random staging, bounded to one validated image per request.
            fd, temporary = tempfile.mkstemp(prefix=".laxii-", suffix=".tmp", dir=folder)
            try:
                with os.fdopen(fd, "wb") as stream:
                    stream.write(data)
                    stream.flush()
                    os.fsync(stream.fileno())
                if destination.is_symlink() or destination.exists():
                    raise ImageError("Generated asset destination changed during staging")
                os.replace(temporary, destination)
            finally:
                if os.path.exists(temporary):
                    os.unlink(temporary)
        result = ImageResult(digest, destination.relative_to(self.root).as_posix(), digest,
                             width, height, len(data), provenance=asdict(provenance) if provenance else None)
        metadata = folder / f"{digest}.json"
        if metadata.is_symlink():
            raise ImageError("Generated asset metadata is not safe")
        if not metadata.exists():
            fd, temporary = tempfile.mkstemp(prefix=".laxii-", suffix=".tmp", dir=folder)
            try:
                with os.fdopen(fd, "w", encoding="utf-8") as stream:
                    json.dump(asdict(result), stream, sort_keys=True)
                    stream.flush()
                    os.fsync(stream.fileno())
                if metadata.is_symlink() or metadata.exists():
                    raise ImageError("Generated asset metadata changed during staging")
                os.replace(temporary, metadata)
            finally:
                if os.path.exists(temporary):
                    os.unlink(temporary)
        stored = self.load(digest)
        if stored == result:
            return result
        if stored.provenance and result.provenance:
            # Identical deterministic output from the same request may reuse the
            # original asset; never attribute identical pixels to a different prompt.
            old = {k: v for k, v in stored.provenance.items() if k != "generated_unix"}
            new = {k: v for k, v in result.provenance.items() if k != "generated_unix"}
            if old == new:
                return stored
        raise ImageError("Generated asset metadata conflicts with stored pixels")

    def load(self, digest: str) -> ImageResult:
        if not isinstance(digest, str) or not _SHA.fullmatch(digest):
            raise ImageError("Invalid generated asset ID")
        path = self._folder() / f"{digest}.json"
        if path.is_symlink() or not path.is_file() or path.stat().st_size > 8192:
            raise ImageError("Generated asset metadata is missing or invalid")
        try:
            document = json.loads(path.read_text(encoding="utf-8"))
            required = set(ImageResult.__dataclass_fields__) - {"provenance"}
            if not isinstance(document, dict) or not required <= set(document) or \
                    set(document) - set(ImageResult.__dataclass_fields__):
                raise ImageError("Generated asset metadata fields changed")
            result = ImageResult(**document)
            if result.provenance is not None:
                if not isinstance(result.provenance, dict):
                    raise ImageError("Generated asset provenance is invalid")
                ImageProvenance(**result.provenance).validate()
            self.verify(result)
            return result
        except (OSError, TypeError, ValueError, UnicodeError) as exc:
            raise ImageError("Generated asset metadata is invalid") from exc

    def verify(self, result: ImageResult) -> Path:
        if not isinstance(result, ImageResult) or result.origin != "generated-unapproved" or not _SHA.fullmatch(result.sha256):
            raise ImageError("Not an unapproved generated asset")
        path = self._folder() / f"{result.sha256}.png"
        if result.relative_path != path.relative_to(self.root).as_posix() or path.is_symlink() or not path.is_file():
            raise ImageError("Generated asset path is not valid")
        if path.stat().st_size != result.size_bytes or sha256_file(path) != result.sha256:
            raise ImageError("Generated asset integrity changed")
        decode_png(path.read_bytes(), result.width, result.height)
        return path


class StableDiffusionCliBackend:
    """Pinned sd-cli subprocess adapter; no shell, HTTP server or implicit downloads."""
    backend_id = BACKEND_ID

    def __init__(self, executable: Path, sha256: str, revision: str = PINNED_RUNTIME_REVISION,
                 mode: str = "cpu"):
        if not _SHA.fullmatch(sha256) or revision != PINNED_RUNTIME_REVISION or mode not in {"cpu", "cuda"}:
            raise ImageError("Executable needs an approved SHA-256 and pinned CLI revision")
        self.executable = Path(executable)
        self.sha256 = sha256
        self.revision = revision
        self.mode = mode
        self._children: set[asyncio.subprocess.Process] = set()

    @property
    def proof_eligible(self) -> bool:
        """Only a hash-matching native executable may establish operational inference proof."""
        if self.revision != PINNED_RUNTIME_REVISION:
            return False
        try:
            with self.executable.open("rb") as stream:
                magic = stream.read(4)
            native_binary = (
                magic[:2] == b"MZ"
                or magic == b"\\x7fELF"
                or magic in {
                    b"\\xfe\\xed\\xfa\\xce", b"\\xce\\xfa\\xed\\xfe",
                    b"\\xfe\\xed\\xfa\\xcf", b"\\xcf\\xfa\\xed\\xfe",
                    b"\\xca\\xfe\\xba\\xbe", b"\\xbe\\xba\\xfe\\xca",
                }
            )
            return native_binary and self.executable.is_file() and sha256_file(self.executable) == self.sha256
        except OSError:
            return False

    async def generate(self, model: RegisteredModel, request: ImageRequest, output: Path,
                       cancel: asyncio.Event, mode: str = "cpu") -> AsyncIterator[ImageProgress]:
        if mode not in {"cpu", "cuda"} or (mode == "cuda" and self.mode != "cuda"):
            raise InferenceUnavailable("Unsupported image execution mode")
        if (not self.executable.is_file() or sha256_file(self.executable) != self.sha256):
            raise InferenceUnavailable("Pinned local image executable is missing or changed")
        if cancel.is_set():
            raise InferenceCancelled("Image generation cancelled")
        # Explicit CPU only. A future GPU option must verify the particular device's
        # free VRAM before enabling it; never infer VRAM from total GPU capacity.
        executable = self.executable.resolve()
        argv = [str(executable), "--model", str(model.model_path),
                "--prompt", request.prompt, "--width", str(request.width),
                "--height", str(request.height), "--steps", str(request.steps),
                "--seed", str(request.seed), "--backend", "cpu" if mode == "cpu" else "cuda0",
                "--output", str(output),
                "--preview", "off", "--log-level", "error"]
        # A pinned Python entrypoint is useful for portable integration tests and
        # explicitly configured local runtimes on Windows, where .py files cannot
        # be launched as native executables via CreateProcess.
        if os.name == "nt" and executable.suffix.lower() == ".py":
            argv = [sys.executable, str(executable), *argv[1:]]
        env = {"PATH": os.environ.get("PATH", ""), "HOME": os.path.expanduser("~")}
        try:
            process = await asyncio.create_subprocess_exec(*argv, stdin=asyncio.subprocess.DEVNULL,
                    stdout=asyncio.subprocess.DEVNULL, stderr=asyncio.subprocess.DEVNULL,
                    cwd=str(output.parent), env=env)
        except OSError as exc:
            raise InferenceUnavailable("Local image runtime could not start") from exc
        self._children.add(process)
        try:
            yield ImageProgress("running", 0.0)
            # Bounded progress is a heartbeat, never invented sampling-step progress.
            elapsed = 0.0
            while process.returncode is None:
                if cancel.is_set():
                    raise InferenceCancelled("Image generation cancelled")
                if elapsed >= 300:
                    raise ImageError("Image generation exceeded its time limit")
                try:
                    await asyncio.wait_for(process.wait(), timeout=0.2)
                except asyncio.TimeoutError:
                    elapsed += 0.2
                    if output.exists() and output.stat().st_size > MAX_IMAGE_BYTES:
                        raise ImageError("Image output exceeded temporary disk limit")
                    yield ImageProgress("running", round(elapsed, 1))
            if cancel.is_set():
                raise InferenceCancelled("Image generation cancelled")
            if process.returncode:
                raise ImageError("Local image runtime failed")
        finally:
            if process.returncode is None:
                process.terminate()
                try:
                    await asyncio.wait_for(process.wait(), 2)
                except asyncio.TimeoutError:
                    process.kill()
                    await process.wait()
            self._children.discard(process)

    async def close(self) -> None:
        for child in tuple(self._children):
            if child.returncode is None:
                child.kill()
                await child.wait()


class LocalImageRuntime:
    """Strict LAXII-only coordinator. Test doubles cannot establish real operational proof."""
    def __init__(self, registry: ModelRegistry, resources: ResourceManager,
                 backend: StableDiffusionCliBackend, locks: tuple[ImageModelLock, ...],
                 store: GeneratedImageStore, hardware: HardwareSnapshot | None = None):
        self.registry, self.resources, self.backend, self.store = registry, resources, backend, store
        self.hardware = hardware
        self.locks = locks
        self._busy = asyncio.Lock()
        self._active: set[asyncio.Event] = set()

    async def generate(self, request: ImageRequest, cancel: asyncio.Event | None = None) -> AsyncIterator[ImageProgress | ImageResult]:
        request.validate()
        if not isinstance(self.backend, StableDiffusionCliBackend):
            raise InferenceUnavailable("Only the pinned local image backend is supported")
        if self._busy.locked():
            raise InferenceUnavailable("One image generation is already running")
        async with self._busy:
            model = self.registry.get(request.model_id, request.version)
            candidates = [m for m in self.registry.list_models() if "LAXII" in m.manifest.capabilities]
            if len(candidates) != 1 or model != candidates[0]:
                raise InferenceUnavailable("LAXII route is ambiguous or unavailable")
            locks = [lock for lock in self.locks if lock.model_id == model.manifest.model_id and
                     lock.version == model.manifest.version]
            if len(locks) != 1:
                raise InferenceUnavailable("LAXII requires one curator-approved immutable model lock")
            verify_model(model, locks[0])
            mode = self.backend.mode
            ram_needed = model.manifest.minimum_ram_bytes
            vram_needed = model.manifest.minimum_vram_bytes
            if mode == "cuda":
                gpu_fit = (vram_needed > 0 and self.hardware is not None and self.hardware.gpus and
                           self.hardware.gpus[0].compute_backend == "cuda" and
                           self.hardware.gpus[0].free_memory_bytes is not None and
                           self.hardware.gpus[0].free_memory_bytes >= vram_needed)
                if not gpu_fit:
                    mode = "cpu"
            if mode == "cpu":
                fallback_ram = (model.manifest.metadata or {}).get("cpu_fallback_ram_bytes")
                if vram_needed:
                    if type(fallback_ram) is not int or fallback_ram < ram_needed:
                        raise InferenceUnavailable("CPU fallback requires an explicit verified RAM requirement")
                    ram_needed = fallback_ram
                vram_needed = 0
            if self.registry.registered_integrity(model) != model.verified_sha256:
                raise InferenceUnavailable("LAXII model integrity changed")
            cancellation = cancel if cancel is not None else asyncio.Event()
            self._active.add(cancellation)
            try:
                # CPU path only: VRAM is never assumed when free VRAM is unmeasured.
                reserve = ResourceRequest(model.manifest.model_id, ram_needed, vram_needed)
                async with self.resources.reserve(reserve, timeout=5):
                    with tempfile.TemporaryDirectory(prefix="bean-laxii-") as scratch:
                        output = Path(scratch) / "image.png"
                        async for progress in self.backend.generate(model, request, output, cancellation, mode):
                            yield progress
                        if cancellation.is_set():
                            raise InferenceCancelled("Image generation cancelled")
                        if not output.is_file() or output.is_symlink() or output.stat().st_size > MAX_IMAGE_BYTES:
                            raise ImageError("No bounded image output was produced")
                        data = output.read_bytes()
                        result = self.store.accept(data, request.width, request.height,
                            ImageProvenance(request.prompt, model.manifest.model_id,
                                            model.manifest.version, model.verified_sha256,
                                            PINNED_RUNTIME_REVISION, request.seed, request.steps,
                                            time.time(), request.brief_companion_id))
                        yield result
            finally:
                self._active.discard(cancellation)

    async def close(self) -> None:
        for event in tuple(self._active):
            event.set()
        await self.backend.close()
