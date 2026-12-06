"""Fair async memory/concurrency admission and cancellation-safe leases."""
from __future__ import annotations

import asyncio
import uuid
from dataclasses import dataclass
from typing import AsyncIterator
from contextlib import asynccontextmanager


class ResourceError(RuntimeError):
    pass


class ResourceAdmissionError(ResourceError):
    pass


@dataclass(frozen=True, slots=True)
class ResourceRequest:
    model_id: str
    ram_bytes: int
    vram_bytes: int = 0

    def __post_init__(self) -> None:
        if not self.model_id or type(self.ram_bytes) is not int or type(self.vram_bytes) is not int:
            raise ValueError("model_id and integer RAM/VRAM requirements are required")
        if self.ram_bytes < 0 or self.vram_bytes < 0:
            raise ValueError("resource requirements cannot be negative")


@dataclass(frozen=True, slots=True)
class ResourceSnapshot:
    available_ram_bytes: int | None
    available_vram_bytes: int | None
    reserved_ram_bytes: int
    reserved_vram_bytes: int
    active_requests: int
    queued_requests: int
    max_concurrent: int


class ResourceLease:
    def __init__(self, manager: "ResourceManager", ticket: str, request: ResourceRequest):
        self._manager = manager
        self.ticket = ticket
        self.request = request
        self._released = False

    async def release(self) -> None:
        if not self._released:
            self._released = True
            await self._manager._release(self)

    async def __aenter__(self) -> "ResourceLease":
        return self

    async def __aexit__(self, exc_type, exc, tb) -> None:
        await self.release()


class ResourceManager:
    """Admission uses measured free resources; unknown capacities fail closed."""

    def __init__(self, available_ram_bytes: int | None, available_vram_bytes: int | None, max_concurrent: int = 1):
        if available_ram_bytes is not None and available_ram_bytes < 0:
            raise ValueError("available_ram_bytes cannot be negative")
        if available_vram_bytes is not None and available_vram_bytes < 0:
            raise ValueError("available_vram_bytes cannot be negative")
        if max_concurrent < 1:
            raise ValueError("max_concurrent must be positive")
        self.available_ram_bytes = available_ram_bytes
        self.available_vram_bytes = available_vram_bytes
        self.max_concurrent = max_concurrent
        self._reserved_ram = 0
        self._reserved_vram = 0
        self._active: dict[str, ResourceLease] = {}
        self._waiters: list[str] = []
        self._condition = asyncio.Condition()
        self._closed = False

    def snapshot(self) -> ResourceSnapshot:
        return ResourceSnapshot(
            self.available_ram_bytes, self.available_vram_bytes, self._reserved_ram,
            self._reserved_vram, len(self._active), len(self._waiters), self.max_concurrent,
        )

    def _permanently_admissible(self, request: ResourceRequest) -> None:
        if self.available_ram_bytes is None:
            if request.ram_bytes:
                raise ResourceAdmissionError("Available RAM is unknown; refusing model admission.")
        elif request.ram_bytes > self.available_ram_bytes:
            raise ResourceAdmissionError(
                f"Model requires {request.ram_bytes} RAM bytes; measured available capacity is {self.available_ram_bytes}."
            )
        if self.available_vram_bytes is None:
            if request.vram_bytes:
                raise ResourceAdmissionError("GPU VRAM is unknown; refusing a GPU-required model.")
        elif request.vram_bytes > self.available_vram_bytes:
            raise ResourceAdmissionError(
                f"Model requires {request.vram_bytes} VRAM bytes; measured available capacity is {self.available_vram_bytes}."
            )

    async def acquire(self, request: ResourceRequest, timeout: float | None = None) -> ResourceLease:
        self._permanently_admissible(request)
        ticket = uuid.uuid4().hex
        async with self._condition:
            if self._closed:
                raise ResourceError("Resource manager is closed.")
            self._waiters.append(ticket)
            try:
                async def wait_for_turn() -> None:
                    while True:
                        if self._closed:
                            raise ResourceError("Resource manager is closed.")
                        first = self._waiters and self._waiters[0] == ticket
                        has_slot = len(self._active) < self.max_concurrent
                        fits_ram = self.available_ram_bytes is None or (
                            self._reserved_ram + request.ram_bytes <= self.available_ram_bytes
                        )
                        fits_vram = self.available_vram_bytes is None or (
                            self._reserved_vram + request.vram_bytes <= self.available_vram_bytes
                        )
                        if first and has_slot and fits_ram and fits_vram:
                            self._waiters.pop(0)
                            lease = ResourceLease(self, ticket, request)
                            self._active[ticket] = lease
                            self._reserved_ram += request.ram_bytes
                            self._reserved_vram += request.vram_bytes
                            self._condition.notify_all()
                            return
                        await self._condition.wait()
                if timeout is None:
                    await wait_for_turn()
                else:
                    if timeout <= 0:
                        raise ValueError("timeout must be positive")
                    await asyncio.wait_for(wait_for_turn(), timeout)
                return self._active[ticket]
            except BaseException:
                if ticket in self._waiters:
                    self._waiters.remove(ticket)
                    self._condition.notify_all()
                raise

    async def _release(self, lease: ResourceLease) -> None:
        async with self._condition:
            current = self._active.pop(lease.ticket, None)
            if current is None:
                return
            self._reserved_ram -= lease.request.ram_bytes
            self._reserved_vram -= lease.request.vram_bytes
            self._condition.notify_all()

    @asynccontextmanager
    async def reserve(self, request: ResourceRequest, timeout: float | None = None) -> AsyncIterator[ResourceLease]:
        lease = await self.acquire(request, timeout)
        try:
            yield lease
        finally:
            await lease.release()

    async def close(self) -> None:
        async with self._condition:
            self._closed = True
            self._condition.notify_all()
            if self._active:
                raise ResourceError(f"Cannot close resource manager with {len(self._active)} active lease(s).")
