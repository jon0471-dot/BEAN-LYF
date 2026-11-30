"""Immutable ownership policy for the six BEAN LYF specialist systems."""
from __future__ import annotations

import hashlib
import time
from dataclasses import asdict, dataclass
from typing import Any, Iterable

from .models import ModelRegistry, RegisteredModel, sha256_file


@dataclass(frozen=True, slots=True)
class Specialist:
    specialist_id: str
    responsibility: str
    modalities: tuple[str, ...]
    tasks: tuple[str, ...]


SPECIALISTS: tuple[Specialist, ...] = (
    Specialist("RIISHE", "conversation, reasoning and instruction understanding", ("text",),
               ("conversation", "reasoning", "instruction_understanding")),
    Specialist("GIFTZ", "programming, coding and technical execution", ("text",),
               ("programming", "coding", "technical_execution")),
    Specialist("LAXII", "image generation, editing and visual creation", ("image",),
               ("image_generation", "image_editing", "visual_creation")),
    Specialist("JAZMII", "video generation, editing and motion graphics", ("video",),
               ("video_generation", "video_editing", "motion_graphics")),
    Specialist("NIIKI", "3D modelling, VFX, rigging and animation", ("3d",),
               ("3d_modeling", "vfx", "rigging", "animation")),
    Specialist("GANGZII", "sound generation, speech, sound design and audio processing", ("audio",),
               ("sound_generation", "speech", "sound_design", "audio_processing")),
)
_BY_ID = {item.specialist_id: item for item in SPECIALISTS}


@dataclass(frozen=True, slots=True)
class SpecialistRoute:
    specialist: Specialist
    status: str
    model: RegisteredModel | None
    reason: str
    operational: bool = False


@dataclass(frozen=True, slots=True)
class InferenceProof:
    specialist_id: str
    model_id: str
    model_version: str
    model_sha256: str
    backend_id: str
    request_digest: str
    output_digest: str
    completed_unix: float


class SpecialistRouter:
    """Routes only exact owner + modality + installed backend matches.

    `configured_unverified` is intentionally distinct from `operational`.
    A successful local backend completion is required before operational status.
    """

    def __init__(self, proof_store: Any | None = None) -> None:
        self._proofs: dict[tuple[str, str, str], InferenceProof] = {}
        self._proof_store = proof_store

    @staticmethod
    def role_for_task(task: str) -> Specialist | None:
        for specialist in SPECIALISTS:
            if task in specialist.tasks:
                return specialist
        return None

    def resolve_request(self, specialist_id: str, request, registry: ModelRegistry,
                        backend_ids: Iterable[str]) -> SpecialistRoute:
        specialist = _BY_ID.get(specialist_id)
        if specialist is None:
            raise ValueError(f"Unknown official specialist: {specialist_id!r}")
        if getattr(request, "modality", None) not in specialist.modalities:
            raise ValueError(
                f"{specialist_id} owns {specialist.modalities}, not {getattr(request, 'modality', None)!r}."
            )
        return self.resolve(specialist_id, registry, backend_ids)

    def resolve(self, specialist_id: str, registry: ModelRegistry,
                backend_ids: Iterable[str]) -> SpecialistRoute:
        specialist = _BY_ID.get(specialist_id)
        if specialist is None:
            raise ValueError(f"Unknown official specialist: {specialist_id!r}")
        backends = set(backend_ids)
        candidates = [registered for registered in registry.list_models()
                      if specialist.specialist_id in registered.manifest.capabilities
                      and set(specialist.modalities).intersection(registered.manifest.modalities)
                      and registered.manifest.runtime in backends]
        if not candidates:
            return SpecialistRoute(specialist, "unavailable", None,
                                   "No verified local model manifest and compatible backend are registered.")
        if len(candidates) > 1:
            return SpecialistRoute(specialist, "ambiguous", None,
                                   "More than one compatible model is registered; explicit selection is required.")
        model = candidates[0]
        key = (specialist_id, model.manifest.model_id, model.manifest.version)
        proof = self._proofs.get(key)
        if proof is None and self._proof_store is not None:
            document = self._proof_store.load_inference_proof(*key)
            if document:
                try:
                    proof = InferenceProof(**document)
                    self._proofs[key] = proof
                except (TypeError, ValueError):
                    proof = None
        if proof and proof.model_sha256 == model.verified_sha256 and proof.backend_id == model.manifest.runtime:
            return SpecialistRoute(specialist, "operational", model,
                                   "A successful local inference was recorded for this exact model/backend.", True)
        return SpecialistRoute(specialist, "configured_unverified", model,
                               "Model and backend are configured, but no successful inference is recorded.")

    def record_success(self, specialist_id: str, registered: RegisteredModel,
                       backend_id: str, request_bytes: bytes, output_bytes: bytes) -> InferenceProof:
        specialist = _BY_ID.get(specialist_id)
        if specialist is None:
            raise ValueError("Unknown official specialist.")
        if specialist_id not in registered.manifest.capabilities:
            raise ValueError("Model manifest does not declare this specialist capability.")
        if not set(specialist.modalities).intersection(registered.manifest.modalities):
            raise ValueError("Model manifest does not support this specialist modality.")
        if registered.manifest.runtime != backend_id:
            raise ValueError("Inference backend does not match the verified model manifest.")
        if not request_bytes or not output_bytes:
            raise ValueError("Successful inference proof requires non-empty request and actual output bytes.")
        actual_model_sha = sha256_file(registered.model_path)
        if actual_model_sha != registered.verified_sha256:
            raise ValueError("Model bytes changed; inference proof cannot be recorded.")
        proof = InferenceProof(
            specialist_id, registered.manifest.model_id, registered.manifest.version,
            registered.verified_sha256, backend_id, hashlib.sha256(request_bytes).hexdigest(),
            hashlib.sha256(output_bytes).hexdigest(), time.time(),
        )
        key = (specialist_id, registered.manifest.model_id, registered.manifest.version)
        self._proofs[key] = proof
        if self._proof_store is not None:
            self._proof_store.save_inference_proof(*key, asdict(proof))
        return proof

    def proofs(self) -> tuple[InferenceProof, ...]:
        return tuple(self._proofs[key] for key in sorted(self._proofs))
