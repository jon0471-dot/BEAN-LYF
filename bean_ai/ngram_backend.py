"""Actual inference adapter for the locally trained small statistical baseline."""
from __future__ import annotations

import asyncio
from typing import AsyncIterator

from .models import RegisteredModel
from .runtime import InferenceCancelled, InferenceError, InferenceRequest, RuntimeEvent
from .training import NGramModel, TrainingError


class NGramBackend:
    backend_id = "bean-ai-ngram"

    def __init__(self, seed: int = 0):
        self.seed = seed
        self._closed = False

    async def stream(self, registered: RegisteredModel, request: InferenceRequest,
                     request_id: str, cancel: asyncio.Event) -> AsyncIterator[RuntimeEvent]:
        manifest = registered.manifest
        if self._closed:
            raise InferenceError("n-gram backend is shut down")
        if manifest.runtime != self.backend_id or manifest.model_format != "bean-ai-ngram-json":
            raise InferenceError("Model manifest is not a BEAN LYF n-gram checkpoint")
        if "text" not in manifest.modalities:
            raise InferenceError("n-gram checkpoint supports text only")
        if request.temperature != 1.0:
            raise InferenceError("This baseline uses fixed empirical sampling; temperature control is unsupported")
        if cancel.is_set():
            raise InferenceCancelled("Inference request was cancelled before model load")
        try:
            model = await asyncio.to_thread(NGramModel.load, registered.model_path)
        except TrainingError as exc:
            raise InferenceError(f"Cannot load n-gram checkpoint: {exc}") from exc
        yield RuntimeEvent("started", request_id, model_id=manifest.model_id,
                           metadata={"model_type": "small_statistical_ngram"})
        if cancel.is_set():
            raise InferenceCancelled("Inference request was cancelled")
        text = await asyncio.to_thread(model.generate, request.prompt, request.max_tokens, self.seed)
        if cancel.is_set():
            raise InferenceCancelled("Inference request was cancelled")
        if text:
            yield RuntimeEvent("token", request_id, text=text, model_id=manifest.model_id)
        yield RuntimeEvent("done", request_id, model_id=manifest.model_id,
                           metadata={"model_type": "small_statistical_ngram"})

    async def close(self) -> None:
        self._closed = True
