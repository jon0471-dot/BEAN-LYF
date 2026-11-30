"""Concrete wiring for the independent local AI platform."""
from __future__ import annotations

import asyncio
from collections.abc import AsyncIterator
from pathlib import Path
from typing import Any

from .agents import AgentRuntime
from .api import LocalRPCServer
from .conversation import RiiSheConversationService
from .core import AppConfig, EventBus, LifecycleState
from .hardware import HardwareSnapshot, detect_hardware
from .llama_server import LlamaCppServerBackend, LlamaCppServerConfig
from .memory import MemoryStore
from .models import ModelError, ModelRegistry
from .ngram_backend import NGramBackend
from .resources import ResourceManager
from .runtime import (
    InferenceRequest,
    InferenceRuntime,
    LlamaCppCliBackend,
    RuntimeEvent,
)
from .specialists import SPECIALISTS, SpecialistRouter
from .tools import ToolRegistry


class LocalAIPlatform:
    """Independent composition root; no Godot imports or external network access."""

    def __init__(self, config: AppConfig, llama_cli: Path | str | None = None,
                 llama_server: LlamaCppServerConfig | None = None):
        self.config = config
        self.llama_cli = llama_cli
        self.llama_server_config = llama_server
        self.state = LifecycleState.NEW
        self.events = EventBus()
        self.hardware: HardwareSnapshot | None = None
        self.registry: ModelRegistry | None = None
        self.resources: ResourceManager | None = None
        self.memory: MemoryStore | None = None
        self.agents: AgentRuntime | None = None
        self.conversations: RiiSheConversationService | None = None
        self.tools: ToolRegistry | None = None
        self.router: SpecialistRouter | None = None
        self.runtime: InferenceRuntime | None = None
        self.rpc: LocalRPCServer | None = None
        self.registry_errors: list[str] = []

    async def start(self) -> None:
        if self.state is not LifecycleState.NEW:
            raise RuntimeError(f"cannot start platform from state {self.state.value}")
        self.state = LifecycleState.STARTING
        try:
            self.config.data_dir.mkdir(parents=True, exist_ok=True)
            for root in self.config.model_dirs:
                root.mkdir(parents=True, exist_ok=True)
            self.hardware = detect_hardware()
            self.memory = MemoryStore(self.config.database_path)
            self.registry = ModelRegistry(self.config.model_dirs)
            self._discover_manifests()
            ram = self.hardware.available_memory_bytes
            vram = self.hardware.available_vram_bytes
            if self.config.max_resident_model_bytes is not None and ram is not None:
                ram = min(ram, self.config.max_resident_model_bytes)
            self.resources = ResourceManager(ram, vram, self.config.max_concurrent_inference)
            self.agents = AgentRuntime(self.memory)
            self.tools = ToolRegistry(self.memory, self.config.max_request_bytes, self.config.max_request_bytes)
            self.router = SpecialistRouter(self.memory)
            self.runtime = InferenceRuntime(self.registry, self.resources)
            self.runtime.register_backend(NGramBackend())
            if self.llama_cli is not None:
                self.runtime.register_backend(LlamaCppCliBackend(self.llama_cli))
            if self.llama_server_config is not None:
                self.runtime.register_backend(LlamaCppServerBackend(
                    self.llama_server_config, hardware=self.hardware,
                ))
            await self.runtime.start()
            self.conversations = RiiSheConversationService(self.memory, self.stream)
            self.state = LifecycleState.RUNNING
            self.events.publish("platform.started", {
                "registered_models": len(self.registry.list_models()),
                "logical_cpu_count": self.hardware.logical_cpu_count,
            })
        except Exception:
            self.state = LifecycleState.FAILED
            if self.runtime:
                try:
                    await self.runtime.close()
                except Exception:
                    pass
            if self.resources:
                try:
                    await self.resources.close()
                except Exception:
                    pass
            if self.memory:
                self.memory.close()
            raise

    def _discover_manifests(self) -> None:
        assert self.registry is not None
        for root in self.config.model_dirs:
            for path in sorted(root.rglob("*.bean-model.json")):
                try:
                    registered = self.registry.register(path, root)
                    self.events.publish("model.registered", {
                        "model_id": registered.manifest.model_id,
                        "version": registered.manifest.version,
                        "sha256": registered.verified_sha256,
                    })
                except (ModelError, OSError) as exc:
                    message = f"{path}: {exc}"
                    self.registry_errors.append(message)
                    self.events.publish("model.registration_failed", {"manifest_path": str(path), "error": str(exc)[:512]})

    def start_rpc(self, port: int = 0) -> LocalRPCServer:
        self._require_running()
        if self.rpc is not None:
            raise RuntimeError("local RPC server already started")
        methods = {
            "platform.status": self._rpc_status,
            "hardware.get": self._rpc_hardware,
            "models.list": self._rpc_models,
            "specialists.list": self._rpc_specialists,
        }
        self.rpc = LocalRPCServer(methods, port=port)
        self.rpc.start()
        return self.rpc

    def _rpc_status(self, _params: dict[str, Any]) -> dict[str, Any]:
        return {
            "state": self.state.value,
            "local_only": True,
            "registered_backend_ids": sorted(self.runtime._backends) if self.runtime else [],
        }

    def _rpc_hardware(self, _params: dict[str, Any]) -> dict[str, Any]:
        assert self.hardware is not None
        return self.hardware.to_dict()

    def _rpc_models(self, _params: dict[str, Any]) -> list[dict[str, Any]]:
        assert self.registry is not None
        return [{"model_id": item.manifest.model_id, "version": item.manifest.version,
                 "modalities": list(item.manifest.modalities), "capabilities": list(item.manifest.capabilities),
                 "runtime": item.manifest.runtime, "integrity_sha256": item.verified_sha256}
                for item in self.registry.list_models()]

    def _rpc_specialists(self, _params: dict[str, Any]) -> list[dict[str, Any]]:
        assert self.registry is not None and self.runtime is not None and self.router is not None
        return [{"id": specialist.specialist_id, "responsibility": specialist.responsibility,
                 "status": (route := self.router.resolve(specialist.specialist_id, self.registry,
                                                          self.runtime._backends.keys())).status,
                 "reason": route.reason}
                for specialist in SPECIALISTS]

    async def stream(self, specialist_id: str, request: InferenceRequest,
                     cancel: asyncio.Event | None = None,
                     queue_timeout: float | None = None) -> AsyncIterator[RuntimeEvent]:
        self._require_running()
        assert self.runtime is not None and self.router is not None
        async for event in self.runtime.stream_specialist(
            specialist_id, request, self.router, cancel=cancel, queue_timeout=queue_timeout
        ):
            yield event

    async def stream_chat(self, *, conversation_id: str, prompt: str,
                          user_approved_history: bool = False,
                          model_id: str | None = None, max_tokens: int = 512,
                          temperature: float = 0.7, top_p: float = 0.95,
                          stop: tuple[str, ...] = (), seed: int | None = None,
                          system_prompt: str | None = None,
                          cancel: asyncio.Event | None = None,
                          queue_timeout: float | None = None) -> AsyncIterator[RuntimeEvent]:
        """RIISHE chat turn with per-call explicit history consent."""
        self._require_running()
        assert self.registry is not None and self.runtime is not None
        assert self.router is not None and self.conversations is not None
        route = self.router.resolve("RIISHE", self.registry, self.runtime._backends.keys())
        if route.model is None or route.status not in {"configured_unverified", "operational"}:
            raise RuntimeError(f"RIISHE route unavailable: {route.reason}")
        selected_model = model_id or route.model.manifest.model_id
        if selected_model != route.model.manifest.model_id:
            raise RuntimeError("Selected model is not the unique configured RIISHE route")
        async for event in self.conversations.stream_turn(
            model_id=selected_model, conversation_id=conversation_id, prompt=prompt,
            max_tokens=max_tokens, temperature=temperature, top_p=top_p, stop=stop,
            seed=seed, system_prompt=system_prompt,
            user_approved_history=user_approved_history, cancel=cancel,
            queue_timeout=queue_timeout,
        ):
            yield event

    def _require_running(self) -> None:
        if self.state is not LifecycleState.RUNNING:
            raise RuntimeError(f"platform is not running (state={self.state.value})")

    async def close(self) -> None:
        if self.state in {LifecycleState.STOPPED, LifecycleState.NEW}:
            self.state = LifecycleState.STOPPED
            return
        self.state = LifecycleState.STOPPING
        errors: list[str] = []
        try:
            if self.rpc:
                try:
                    self.rpc.stop()
                except Exception as exc:
                    errors.append(f"RPC shutdown: {exc}")
                self.rpc = None
            if self.runtime:
                try:
                    await self.runtime.close()
                except Exception as exc:
                    errors.append(f"Inference runtime shutdown: {exc}")
            if self.resources:
                try:
                    await self.resources.close()
                except Exception as exc:
                    errors.append(f"Resource manager shutdown: {exc}")
            if self.memory:
                self.memory.close()
        finally:
            self.state = LifecycleState.STOPPED
            self.events.publish("platform.stopped", {"errors": len(errors)})
        if errors:
            raise RuntimeError("; ".join(errors))

    async def __aenter__(self) -> "LocalAIPlatform":
        await self.start()
        return self

    async def __aexit__(self, exc_type, exc, tb) -> None:
        await self.close()
