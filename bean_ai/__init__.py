"""Independent, local-first BEAN LYF AI platform core (Python standard library)."""

from .core import AIPlatform, AppConfig, Event, EventBus, LifecycleState
from .models import ModelManifest, ModelRegistry
from .specialists import SPECIALISTS, SpecialistRouter
from .knowledge_store import KnowledgeError, KnowledgeRecord, KnowledgeStore

__all__ = [
    "AIPlatform",
    "AppConfig",
    "Event",
    "EventBus",
    "LifecycleState",
    "ModelManifest",
    "ModelRegistry",
    "SPECIALISTS",
    "SpecialistRouter",
    "KnowledgeError",
    "KnowledgeRecord",
    "KnowledgeStore",
]
__version__ = "0.1.0"
