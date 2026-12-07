"""RIISHE chat orchestration over the shared runtime and consent-gated memory."""
from __future__ import annotations

import asyncio
from collections.abc import AsyncIterator, Callable

from .memory import MemoryStore
from .runtime import InferenceRequest, RuntimeEvent
from .specialists import SPECIALISTS
from .providers import MAX_REMOTE_CONTEXT_BYTES, MAX_REMOTE_CONTEXT_MESSAGES


class ConversationError(ValueError):
    pass


StreamCallback = Callable[..., AsyncIterator[RuntimeEvent]]


class RiiSheConversationService:
    """Construct chat turns, optionally loading/saving history with per-call consent."""

    DEFAULT_SYSTEM_PROMPT = (
        "You are RIISHE, BEAN LYF's conversation and reasoning specialist. "
        "Answer the user's request clearly. Do not claim to have run tools or changed files; "
        "this chat path does not execute tools."
    )
    MAX_CONVERSATION_BYTES = 1_048_576
    MAX_OUTPUT_BYTES = 16 * 1024 * 1024

    def __init__(self, memory: MemoryStore, stream_callback: StreamCallback):
        self.memory = memory
        self.stream_callback = stream_callback

    async def stream_turn(
        self,
        *,
        model_id: str,
        conversation_id: str,
        specialist_id: str = "RIISHE",
        prompt: str,
        max_tokens: int = 512,
        temperature: float = 0.7,
        top_p: float = 0.95,
        stop: tuple[str, ...] = (),
        seed: int | None = None,
        system_prompt: str | None = None,
        user_approved_history: bool = False,
        cancel: asyncio.Event | None = None,
        queue_timeout: float | None = None,
        context_messages: tuple[dict[str, str], ...] | None = None,
        stream_callback: StreamCallback | None = None,
    ) -> AsyncIterator[RuntimeEvent]:
        if not isinstance(conversation_id, str) or not conversation_id or len(conversation_id) > 96:
            raise ConversationError("conversation_id must be a non-empty string of at most 96 characters")
        if type(user_approved_history) is not bool:
            raise ConversationError("history consent must be an explicit boolean")
        if not isinstance(prompt, str) or not prompt.strip():
            raise ConversationError("prompt must be non-empty text")
        specialist = next((item for item in SPECIALISTS if item.specialist_id == specialist_id), None)
        if specialist is None or "text" not in specialist.modalities:
            raise ConversationError("This specialist does not accept text chat requests")
        if system_prompt is None:
            if specialist_id == "RIISHE":
                system = self.DEFAULT_SYSTEM_PROMPT
            elif specialist_id == "GIFTZ":
                system = (
                    "You are GIFTZ, BEAN LYF's programming, coding and technical execution specialist. "
                    "Help the user design, write, debug and review code. Explain assumptions and risks. "
                    "Do not claim you ran code, changed files or executed tools unless the system reports it."
                )
            else:
                system = (
                    f"You are {specialist_id}, BEAN LYF's {specialist.responsibility} specialist. "
                    "Help with the user's request. Do not claim that tools ran or files changed unless the system reports it."
                )
        else:
            system = system_prompt
        if not isinstance(system, str) or not system.strip() or len(system.encode("utf-8")) > 16_384:
            raise ConversationError("system_prompt must be non-empty and at most 16 KiB")

        messages: list[dict[str, str]] = [{"role": "system", "content": system}]
        if context_messages is not None:
            # Remote requests receive only the explicitly supplied active-thread
            # context. It is never looked up across the local database here.
            if not isinstance(context_messages, tuple) or len(context_messages) > MAX_REMOTE_CONTEXT_MESSAGES:
                raise ConversationError("remote active-thread context exceeds its message limit")
            context_bytes = 0
            for item in context_messages:
                if (not isinstance(item, dict) or set(item) != {"role", "content"}
                        or item.get("role") not in {"user", "assistant"}
                        or not isinstance(item.get("content"), str)):
                    raise ConversationError("remote active-thread context contains an unsupported message")
                context_bytes += len(item["content"].encode("utf-8"))
                messages.append({"role": item["role"], "content": item["content"]})
            if context_bytes > MAX_REMOTE_CONTEXT_BYTES:
                raise ConversationError("remote active-thread context exceeds the 64-KiB limit")
        elif user_approved_history:
            saved = self.memory.conversation(conversation_id, limit=200, latest=True)
            for item in saved:
                if item["role"] in {"user", "assistant"}:
                    messages.append({"role": item["role"], "content": item["content"]})
        messages.append({"role": "user", "content": prompt})
        total_bytes = sum(len(item["content"].encode("utf-8")) for item in messages)
        if len(messages) > 256 or total_bytes > self.MAX_CONVERSATION_BYTES:
            raise ConversationError("conversation history exceeds message or 1 MiB request limits")

        request = InferenceRequest(
            model_id=model_id, prompt=prompt, max_tokens=max_tokens, temperature=temperature,
            messages=tuple(messages), stop=stop, seed=seed, top_p=top_p,
        )
        request.validate()
        output = bytearray()
        completed = False
        callback = stream_callback or self.stream_callback
        async for event in callback(
            specialist_id, request, cancel=cancel, queue_timeout=queue_timeout,
        ):
            if event.kind == "token":
                output.extend(event.text.encode("utf-8"))
                if len(output) > self.MAX_OUTPUT_BYTES:
                    raise ConversationError("generated output exceeded the 16 MiB safety bound")
                yield RuntimeEvent(
                    event.kind, event.request_id, text=event.text, error=event.error,
                    model_id=event.model_id,
                    metadata={**event.metadata, "content_kind": "model_generated_text"},
                )
                continue
            if event.kind == "done":
                if not output:
                    raise ConversationError("Specialist completed without generated text")
                persisted = False
                # MemoryStore caps individual records at 64 KiB; do not truncate silently.
                if user_approved_history and len(prompt.encode("utf-8")) <= 65_536 and len(output) <= 65_536:
                    self.memory.save_conversation_message(conversation_id, "user", prompt, approved=True)
                    self.memory.save_conversation_message(
                        conversation_id, "assistant", output.decode("utf-8"), approved=True,
                    )
                    persisted = True
                completed = True
                yield RuntimeEvent(
                    event.kind, event.request_id, text=event.text, error=event.error,
                    model_id=event.model_id,
                    metadata={**event.metadata, "memory_persisted": persisted,
                              "content_kind": "model_generated_text"},
                )
                continue
            yield event
        if not completed:
            raise ConversationError("RIISHE stream ended without a successful completion")
