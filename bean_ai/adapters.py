"""Narrow adapters for dependency-free and optional local inference backends."""
from __future__ import annotations

import asyncio
from collections.abc import AsyncIterator
from pathlib import Path

from .modalities import ModalityRequest
from .models import ModelManifest, RegisteredModel, sha256_file
from .ngram_backend import NGramBackend
from .runtime import InferenceRequest, InferenceUnavailable, LlamaCppCliBackend


class AdapterError(RuntimeError):
    pass


class TextAdapter:
    """Dispatch a typed text request to the backend matching its model format."""

    def __init__(self, llama_cli: Path | None = None):
        self.llama_cli = llama_cli
        self._ngram = NGramBackend()
        self._llama = LlamaCppCliBackend(llama_cli) if llama_cli else None

    async def stream(self, request: ModalityRequest, manifest: ModelManifest,
                     model_path: Path, cancel: asyncio.Event | None = None) -> AsyncIterator[str]:
        request.validate()
        if request.modality != "text":
            raise AdapterError("TextAdapter accepts only text modality")
        if "text" not in manifest.modalities:
            raise AdapterError("selected model manifest does not declare text modality")
        root = Path(model_path).resolve().parent
        resolved_path = Path(model_path).resolve(strict=True)
        declared_file = Path(manifest.model_file)
        if declared_file.is_absolute() or not declared_file.parts or ".." in declared_file.parts:
            raise AdapterError("Model manifest path is not safe")
        declared_path = (root / declared_file).resolve(strict=True)
        try:
            declared_path.relative_to(root)
        except ValueError as exc:
            raise AdapterError("Model path escapes its registered root") from exc
        if declared_path != resolved_path or not resolved_path.is_file():
            raise AdapterError("Provided model path does not match the manifest")
        actual_digest = sha256_file(resolved_path)
        if actual_digest != manifest.sha256:
            raise AdapterError("Model integrity check failed before adapter execution")
        registered = RegisteredModel(manifest, root, resolved_path, actual_digest)
        options = request.parameters or {}
        temperature = options.get("temperature", 1.0 if manifest.model_format == "bean-ai-ngram-json" else 0.7)
        if manifest.model_format == "bean-ai-ngram-json" and temperature != 1.0:
            raise AdapterError("The small n-gram baseline does not support temperature control; use 1.0")
        inference_request = InferenceRequest(
            manifest.model_id, request.prompt, options.get("max_tokens", 128),
            temperature, manifest.version,
        )
        cancel_event = cancel or asyncio.Event()
        backend = self._ngram if manifest.runtime == self._ngram.backend_id else self._llama
        if backend is None:
            raise InferenceUnavailable("GGUF selected but llama.cpp CLI is not configured")
        async for event in backend.stream(registered, inference_request, request.request_id, cancel_event):
            if event.kind == "token":
                yield event.text
            elif event.kind == "error":
                raise AdapterError(event.error)



class UnavailableModalityAdapter:
    """Explicit placeholder: validates contract, then declines fabricated output."""

    def __init__(self, modality: str):
        self.modality = modality

    async def run(self, request: ModalityRequest, manifest: ModelManifest | None = None):
        request.validate()
        if request.modality != self.modality:
            raise AdapterError(f"{self.modality} adapter cannot handle {request.modality}")
        if manifest is None:
            raise InferenceUnavailable(f"No local {self.modality} model/adapter is installed")
        if self.modality not in manifest.modalities:
            raise InferenceUnavailable(f"Selected model does not declare {self.modality} modality")
        raise InferenceUnavailable(
            f"Manifest declares {self.modality}, but no installed verified adapter supports this model format"
        )


class MultimodalAdapterRegistry:
    def __init__(self, text: TextAdapter | None = None):
        self.text = text or TextAdapter()
        self._unavailable = {
            modality: UnavailableModalityAdapter(modality)
            for modality in ("image", "audio", "video", "3d")
        }

    async def infer(self, request: ModalityRequest, manifest: ModelManifest,
                    model_path: Path) -> AsyncIterator[str]:
        request.validate()
        if request.modality == "text":
            async for token in self.text.stream(request, manifest, model_path):
                yield token
        else:
            await self._unavailable[request.modality].run(request, manifest)
            if False:  # Keeps this method consistently typed as an async iterator.
                yield ""
