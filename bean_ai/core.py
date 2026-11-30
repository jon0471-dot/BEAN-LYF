"""Engine-independent application lifecycle, configuration and event services."""
from __future__ import annotations

import json
import os
import tempfile
import threading
import time
from dataclasses import dataclass, field
from enum import Enum
from pathlib import Path
from typing import Any, Callable, Generic, TypeVar


class PlatformError(RuntimeError):
    """Base error for platform lifecycle and configuration failures."""


class ConfigurationError(PlatformError):
    pass


class ServiceError(PlatformError):
    pass


class LifecycleState(str, Enum):
    NEW = "new"
    STARTING = "starting"
    RUNNING = "running"
    STOPPING = "stopping"
    STOPPED = "stopped"
    FAILED = "failed"


@dataclass(frozen=True, slots=True)
class AppConfig:
    data_dir: Path
    model_dirs: tuple[Path, ...] = ()
    local_only: bool = True
    max_request_bytes: int = 1_048_576
    max_concurrent_inference: int = 1
    max_resident_model_bytes: int | None = None
    database_name: str = "bean-ai.sqlite3"

    def __post_init__(self) -> None:
        if not isinstance(self.data_dir, Path):
            raise ConfigurationError("data_dir must be a pathlib.Path.")
        if not isinstance(self.model_dirs, tuple) or any(not isinstance(path, Path) for path in self.model_dirs):
            raise ConfigurationError("model_dirs must be a tuple of pathlib.Path values.")
        if self.local_only is not True:
            raise ConfigurationError("This core build only permits local operation.")
        if type(self.max_request_bytes) is not int or not 1024 <= self.max_request_bytes <= 16 * 1024 * 1024:
            raise ConfigurationError("max_request_bytes must be an integer between 1 KiB and 16 MiB.")
        if type(self.max_concurrent_inference) is not int or not 1 <= self.max_concurrent_inference <= 128:
            raise ConfigurationError("max_concurrent_inference must be an integer from 1 to 128.")
        if self.max_resident_model_bytes is not None and (
            type(self.max_resident_model_bytes) is not int or self.max_resident_model_bytes <= 0
        ):
            raise ConfigurationError("max_resident_model_bytes must be a positive integer when set.")
        if not isinstance(self.database_name, str) or Path(self.database_name).name != self.database_name:
            raise ConfigurationError("database_name must be a filename, not a path.")

    @property
    def database_path(self) -> Path:
        return self.data_dir / self.database_name

    @classmethod
    def from_json(cls, path: Path) -> "AppConfig":
        try:
            raw = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, UnicodeError, json.JSONDecodeError) as exc:
            raise ConfigurationError(f"Could not read config {path}: {exc}") from exc
        allowed = {
            "data_dir", "model_dirs", "local_only", "max_request_bytes",
            "max_concurrent_inference", "max_resident_model_bytes", "database_name",
        }
        if not isinstance(raw, dict) or set(raw) - allowed:
            raise ConfigurationError("Config must be an object containing only supported keys.")
        if not isinstance(raw.get("data_dir"), str) or not raw["data_dir"].strip():
            raise ConfigurationError("Config requires a non-empty data_dir string.")
        model_dirs = raw.get("model_dirs", [])
        if not isinstance(model_dirs, list) or any(not isinstance(item, str) or not item for item in model_dirs):
            raise ConfigurationError("model_dirs must be an array of non-empty path strings.")
        raw["data_dir"] = Path(raw["data_dir"]).expanduser()
        raw["model_dirs"] = tuple(Path(p).expanduser() for p in model_dirs)
        return cls(**raw)

    def write_example(self, path: Path) -> None:
        path.parent.mkdir(parents=True, exist_ok=True)
        document = {
            "data_dir": str(self.data_dir),
            "model_dirs": [str(item) for item in self.model_dirs],
            "local_only": self.local_only,
            "max_request_bytes": self.max_request_bytes,
            "max_concurrent_inference": self.max_concurrent_inference,
            "max_resident_model_bytes": self.max_resident_model_bytes,
            "database_name": self.database_name,
        }
        _atomic_write(path, (json.dumps(document, indent=2) + "\n").encode("utf-8"))


def _atomic_write(path: Path, data: bytes, *, overwrite: bool = True) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    descriptor, temporary_name = tempfile.mkstemp(prefix=f".{path.name}.tmp-", dir=path.parent)
    temporary = Path(temporary_name)
    try:
        with os.fdopen(descriptor, "wb") as handle:
            handle.write(data)
            handle.flush()
            os.fsync(handle.fileno())
        if overwrite:
            os.replace(temporary, path)
        else:
            # Same-directory hard-link creation is atomic and fails if the target exists.
            os.link(temporary, path)
    finally:
        temporary.unlink(missing_ok=True)


@dataclass(frozen=True, slots=True)
class Event:
    topic: str
    payload: dict[str, Any]
    sequence: int
    created_monotonic: float


Listener = Callable[[Event], None]


class EventDispatchError(PlatformError):
    def __init__(self, event: Event, errors: list[Exception]):
        self.event = event
        self.errors = tuple(errors)
        super().__init__(f"{len(errors)} listener(s) failed for event {event.topic!r}.")


class EventBus:
    """Synchronous in-process event bus with stable order and explicit failures."""

    def __init__(self) -> None:
        self._lock = threading.RLock()
        self._listeners: dict[str, list[Listener]] = {}
        self._sequence = 0

    def subscribe(self, topic: str, listener: Listener) -> Callable[[], None]:
        if not topic or not callable(listener):
            raise ValueError("topic and callable listener are required")
        with self._lock:
            self._listeners.setdefault(topic, []).append(listener)

        def unsubscribe() -> None:
            with self._lock:
                listeners = self._listeners.get(topic, [])
                if listener in listeners:
                    listeners.remove(listener)

        return unsubscribe

    def publish(self, topic: str, payload: dict[str, Any] | None = None) -> Event:
        if not topic:
            raise ValueError("event topic cannot be empty")
        with self._lock:
            self._sequence += 1
            event = Event(topic, dict(payload or {}), self._sequence, time.monotonic())
            listeners = tuple(self._listeners.get(topic, ())) + tuple(self._listeners.get("*", ()))
        errors: list[Exception] = []
        for listener in listeners:
            try:
                listener(event)
            except Exception as exc:  # all listeners run; failures are never hidden
                errors.append(exc)
        if errors:
            raise EventDispatchError(event, errors)
        return event


T = TypeVar("T")


class ServiceContainer:
    """Small lifecycle container; starts in registration order, stops in reverse."""

    def __init__(self) -> None:
        self._factories: dict[str, Callable[[], Any]] = {}
        self._instances: dict[str, Any] = {}
        self._started: list[str] = []

    def register(self, name: str, factory: Callable[[], Any]) -> None:
        if not name or name in self._factories or not callable(factory):
            raise ServiceError(f"Invalid or duplicate service registration: {name!r}.")
        self._factories[name] = factory

    def start_all(self) -> None:
        try:
            for name, factory in self._factories.items():
                service = factory()
                self._instances[name] = service
                self._started.append(name)
                start = getattr(service, "start", None)
                if callable(start):
                    start()
        except Exception as exc:
            try:
                self.stop_all()
            except Exception:
                pass
            raise ServiceError(f"Service startup failed at {name!r}: {exc}") from exc

    def get(self, name: str, expected_type: type[T] | None = None) -> T | Any:
        if name not in self._instances:
            raise ServiceError(f"Service {name!r} is not running.")
        instance = self._instances[name]
        if expected_type is not None and not isinstance(instance, expected_type):
            raise ServiceError(f"Service {name!r} has an unexpected type.")
        return instance

    def stop_all(self) -> None:
        errors: list[str] = []
        for name in reversed(self._started):
            service = self._instances.get(name)
            stop = getattr(service, "stop", None)
            try:
                if callable(stop):
                    stop()
            except Exception as exc:
                errors.append(f"{name}: {exc}")
        self._started.clear()
        self._instances.clear()
        if errors:
            raise ServiceError("Service shutdown errors: " + "; ".join(errors))

    @property
    def names(self) -> tuple[str, ...]:
        return tuple(self._instances)


class AIPlatform:
    """Owns lifecycle and dependency wiring for the independent Python core."""

    def __init__(self, config: AppConfig):
        self.config = config
        self.events = EventBus()
        self.state = LifecycleState.NEW
        self.services = ServiceContainer()
        self._lock = threading.RLock()

    def register_service(self, name: str, factory: Callable[[], Any]) -> None:
        with self._lock:
            if self.state is not LifecycleState.NEW:
                raise ServiceError("Services may only be registered before start.")
            self.services.register(name, factory)

    def start(self) -> None:
        with self._lock:
            if self.state is not LifecycleState.NEW:
                raise ServiceError(f"Cannot start platform in state {self.state.value}.")
            self.state = LifecycleState.STARTING
        try:
            self.config.data_dir.mkdir(parents=True, exist_ok=True)
            if not self.config.data_dir.is_dir():
                raise ConfigurationError("data_dir is not a directory.")
            for model_dir in self.config.model_dirs:
                model_dir.mkdir(parents=True, exist_ok=True)
                if not model_dir.is_dir():
                    raise ConfigurationError(f"Model root is not a directory: {model_dir}")
            self.services.start_all()
            with self._lock:
                self.state = LifecycleState.RUNNING
            self.events.publish("platform.started", {"data_dir": str(self.config.data_dir)})
        except Exception:
            try:
                self.services.stop_all()
            except Exception:
                pass
            with self._lock:
                self.state = LifecycleState.FAILED
            raise

    def stop(self) -> None:
        with self._lock:
            if self.state in (LifecycleState.STOPPED, LifecycleState.NEW):
                self.state = LifecycleState.STOPPED
                return
            if self.state is LifecycleState.STOPPING:
                return
            self.state = LifecycleState.STOPPING
        try:
            self.services.stop_all()
            self.events.publish("platform.stopped", {})
        finally:
            with self._lock:
                self.state = LifecycleState.STOPPED

    def __enter__(self) -> "AIPlatform":
        self.start()
        return self

    def __exit__(self, exc_type: Any, exc: Any, tb: Any) -> None:
        self.stop()
