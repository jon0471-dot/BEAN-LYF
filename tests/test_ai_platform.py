"""Independent Python AI-platform tests; none imports or invokes Godot."""
from __future__ import annotations

import asyncio
import json
import subprocess
import sys
import tempfile
import threading
import unittest
import uuid
from pathlib import Path

from bean_ai.adapters import AdapterError, MultimodalAdapterRegistry
from urllib.error import HTTPError
from urllib.request import Request, urlopen

from bean_ai.agents import AgentError, AgentRuntime
from bean_ai.api import LocalRPCServer
from bean_ai.creature_platform import CreaturePlatform, CreaturePlatformError
from bean_ai.core import (
    AIPlatform, AppConfig, ConfigurationError, EventBus, EventDispatchError,
    LifecycleState, ServiceContainer, ServiceError,
)
from bean_ai.hardware import detect_hardware
from bean_ai.life_core import LifeCoreAdvisoryBridge, LifeCoreBoundaryError
from bean_ai.memory import MemoryError, MemoryStore
from bean_ai.modalities import LocalAssetReference, ModalityError, ModalityRequest
from bean_ai.models import ModelError, ModelManifest, ModelRegistry, sha256_file
from bean_ai.ngram_backend import NGramBackend
from bean_ai.resources import ResourceAdmissionError, ResourceManager, ResourceRequest
from bean_ai.runtime import (
    InferenceCancelled, InferenceError, InferenceRequest, InferenceRuntime,
    InferenceUnavailable, LlamaCppCliBackend,
)
from bean_ai.specialists import SPECIALISTS, SpecialistRouter
from bean_ai.knowledge_store import KnowledgeRecord
from bean_ai.skills import Skill, SkillError, SkillRegistry
from bean_ai.system import LocalAIPlatform
from bean_ai.tools import SafeFileReader, ToolError, ToolRegistry, ToolSpec
from bean_ai.training import (
    NGramModel, TrainingCancelled, TrainingConfig, TrainingError,
    train_small_ngram, validate_jsonl,
)


def make_dataset(path: Path) -> None:
    rows = [
        {"text": "green cat sleeps.", "split": "train"},
        {"text": "green cat purrs.", "split": "train"},
        {"text": "small dog runs.", "split": "train"},
        {"text": "green cat rests.", "split": "validation"},
        {"text": "small dog sleeps.", "split": "validation"},
    ]
    path.write_text("".join(json.dumps(row) + "\n" for row in rows), encoding="utf-8")


def make_ngram_registry(root: Path, model_id: str = "test-ngram"):
    dataset = root / "corpus.jsonl"
    checkpoint = root / "test.checkpoint.json"
    make_dataset(dataset)
    result = train_small_ngram(dataset, checkpoint, TrainingConfig(order=2), available_memory_bytes=1_000_000_000)
    manifest = {
        "model_id": model_id, "version": result.model_version,
        "model_file": checkpoint.name, "sha256": sha256_file(checkpoint),
        "architecture": "count-based n-gram", "model_format": "bean-ai-ngram-json",
        "modalities": ["text"], "capabilities": ["small_statistical_demo"],
        "license_id": "CC0-1.0", "source": "test corpus", "publisher": "unit test",
        "runtime": "bean-ai-ngram", "minimum_ram_bytes": 1024, "minimum_vram_bytes": 0,
        "metadata": {"training_mode": result.training_mode},
    }
    manifest_path = root / (checkpoint.name + ".bean-model.json")
    manifest_path.write_text(json.dumps(manifest), encoding="utf-8")
    registry = ModelRegistry([root])
    registered = registry.register(manifest_path, root)
    return registry, registered, result


class ConfigAndCoreTests(unittest.TestCase):
    def test_config_rejects_non_local_and_invalid_values(self):
        with tempfile.TemporaryDirectory() as directory:
            with self.assertRaises(ConfigurationError):
                AppConfig(Path(directory), local_only=False)
            with self.assertRaises(ConfigurationError):
                AppConfig(Path(directory), max_concurrent_inference=True)
            with self.assertRaises(ConfigurationError):
                AppConfig(Path(directory), database_name="../escape.db")

    def test_config_json_round_trip_and_unknown_key_rejection(self):
        with tempfile.TemporaryDirectory() as directory:
            target = Path(directory) / "config.json"
            config = AppConfig(Path(directory) / "data", (Path(directory) / "models",))
            config.write_example(target)
            loaded = AppConfig.from_json(target)
            self.assertEqual(loaded.data_dir, config.data_dir)
            self.assertEqual(loaded.model_dirs, config.model_dirs)
            target.write_text('{"data_dir":"x","unexpected":true}', encoding="utf-8")
            with self.assertRaises(ConfigurationError):
                AppConfig.from_json(target)

    def test_event_order_unsubscribe_and_listener_failure_are_visible(self):
        bus = EventBus()
        seen = []
        unsubscribe = bus.subscribe("sample", lambda event: seen.append((event.sequence, event.payload["x"])))
        bus.publish("sample", {"x": 1})
        unsubscribe()
        bus.publish("sample", {"x": 2})
        self.assertEqual(seen, [(1, 1)])
        bus.subscribe("broken", lambda _event: (_ for _ in ()).throw(RuntimeError("listener broke")))
        with self.assertRaises(EventDispatchError):
            bus.publish("broken")

    def test_services_start_in_order_stop_in_reverse_and_roll_back(self):
        events = []
        class Service:
            def __init__(self, name, fail=False):
                self.name, self.fail = name, fail
            def start(self):
                events.append("start:" + self.name)
                if self.fail:
                    raise RuntimeError("start failed")
            def stop(self):
                events.append("stop:" + self.name)
        services = ServiceContainer()
        services.register("one", lambda: Service("one"))
        services.register("two", lambda: Service("two"))
        services.start_all()
        services.stop_all()
        self.assertEqual(events, ["start:one", "start:two", "stop:two", "stop:one"])
        broken = ServiceContainer()
        broken.register("first", lambda: Service("first"))
        broken.register("failing", lambda: Service("failing", True))
        with self.assertRaises(ServiceError):
            broken.start_all()
        self.assertEqual(events[-4:], ["start:first", "start:failing", "stop:failing", "stop:first"])

    def test_lifecycle_context_manager_and_registration_order(self):
        with tempfile.TemporaryDirectory() as directory:
            app = AIPlatform(AppConfig(Path(directory)))
            order = []
            class Thing:
                def start(self): order.append("start")
                def stop(self): order.append("stop")
            app.register_service("thing", Thing)
            with app:
                self.assertEqual(app.state, LifecycleState.RUNNING)
                self.assertIsInstance(app.services.get("thing"), Thing)
            self.assertEqual(app.state, LifecycleState.STOPPED)
            self.assertEqual(order, ["start", "stop"])


class ModelRegistryTests(unittest.TestCase):
    def make_manifest(self, root: Path, *, model_id="fixture-model", runtime="bean-ai-ngram"):
        model_file = root / "weights.bin"
        model_file.write_bytes(b"local-only test weights\n")
        raw = {
            "model_id": model_id, "version": "1.0.0", "model_file": model_file.name,
            "sha256": sha256_file(model_file), "architecture": "fixture",
            "model_format": "bean-ai-ngram-json", "modalities": ["text"],
            "capabilities": ["small_statistical_demo"], "license_id": "MIT",
            "source": "local fixture", "publisher": "test", "runtime": runtime,
            "minimum_ram_bytes": 1, "minimum_vram_bytes": 0,
        }
        manifest_path = root / "weights.bean-model.json"
        manifest_path.write_text(json.dumps(raw), encoding="utf-8")
        return manifest_path, raw, model_file

    def test_registers_and_verifies_real_bytes_and_metadata(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            path, raw, model = self.make_manifest(root)
            registry = ModelRegistry([root])
            registered = registry.register(path, root)
            self.assertEqual(registered.verified_sha256, sha256_file(model))
            self.assertEqual(registry.get("fixture-model", "1.0.0").manifest.license_id, "MIT")
            model.write_bytes(b"tampered")
            self.assertNotEqual(registry.registered_integrity(registered), registered.verified_sha256)

    def test_rejects_path_traversal_symlink_escape_corrupt_digest_and_unknown_fields(self):
        with tempfile.TemporaryDirectory() as directory, tempfile.TemporaryDirectory() as outside:
            root = Path(directory)
            path, raw, model = self.make_manifest(root)
            registry = ModelRegistry([root])
            raw["model_file"] = "../secret.bin"
            path.write_text(json.dumps(raw), encoding="utf-8")
            with self.assertRaises(ModelError):
                registry.register(path, root)
            raw["model_file"] = model.name
            raw["sha256"] = "0" * 64
            path.write_text(json.dumps(raw), encoding="utf-8")
            with self.assertRaises(ModelError):
                registry.register(path, root)
            raw["sha256"] = sha256_file(model)
            raw["unexpected"] = True
            path.write_text(json.dumps(raw), encoding="utf-8")
            with self.assertRaises(ModelError):
                registry.register(path, root)
            raw.pop("unexpected")
            outside_file = Path(outside) / "secret.bin"
            outside_file.write_bytes(b"secret")
            link = root / "link.bin"
            link.symlink_to(outside_file)
            raw["model_file"] = link.name
            raw["sha256"] = sha256_file(outside_file)
            path.write_text(json.dumps(raw), encoding="utf-8")
            with self.assertRaises(ModelError):
                registry.register(path, root)

    def test_version_ambiguity_requires_explicit_selection(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            path, raw, model = self.make_manifest(root)
            registry = ModelRegistry([root])
            registry.register(path, root)
            raw["version"] = "2.0.0"
            path.write_text(json.dumps(raw), encoding="utf-8")
            registry.register(path, root)
            with self.assertRaises(ModelError):
                registry.get("fixture-model")
            self.assertEqual(registry.get("fixture-model", "2.0.0").manifest.version, "2.0.0")

    def test_manifest_rejects_unknown_modality_and_invalid_hash(self):
        raw = {
            "model_id": "bad-model", "version": "1", "model_file": "x.gguf", "sha256": "bad",
            "architecture": "x", "model_format": "gguf", "modalities": ["telepathy"],
            "capabilities": ["RIISHE"], "license_id": "unknown", "source": "unknown",
            "publisher": "unknown", "runtime": "llama.cpp-cli", "minimum_ram_bytes": 1,
        }
        with self.assertRaises(ModelError):
            ModelManifest.from_dict(raw)


class HardwareTests(unittest.TestCase):
    def test_detects_local_cpu_and_reports_unknown_resources_explicitly(self):
        snapshot = detect_hardware()
        self.assertGreaterEqual(snapshot.logical_cpu_count, 1)
        self.assertTrue(snapshot.operating_system)
        self.assertTrue(snapshot.architecture)
        self.assertTrue(snapshot.available_memory_bytes is None or snapshot.available_memory_bytes >= 0)
        self.assertTrue(snapshot.available_vram_bytes is None or snapshot.available_vram_bytes >= 0)
        self.assertEqual(snapshot.to_dict()["logical_cpu_count"], snapshot.logical_cpu_count)


class ResourceManagerTests(unittest.IsolatedAsyncioTestCase):
    async def test_admission_release_capacity_and_unknown_fail_closed(self):
        manager = ResourceManager(100, 10, max_concurrent=1)
        request = ResourceRequest("m", 80, 8)
        lease = await manager.acquire(request)
        self.assertEqual(manager.snapshot().reserved_ram_bytes, 80)
        await lease.release()
        self.assertEqual(manager.snapshot().active_requests, 0)
        with self.assertRaises(ResourceAdmissionError):
            await manager.acquire(ResourceRequest("too-big", 101, 0))
        unknown = ResourceManager(None, None)
        with self.assertRaises(ResourceAdmissionError):
            await unknown.acquire(ResourceRequest("model", 1, 0))
        await manager.close()
        await unknown.close()

    async def test_fifo_queue_and_cancellation_cleanup(self):
        manager = ResourceManager(100, 0, max_concurrent=1)
        held = await manager.acquire(ResourceRequest("held", 80))
        order = []
        async def worker(label):
            async with manager.reserve(ResourceRequest(label, 80), timeout=2):
                order.append(label)
                await asyncio.sleep(0.01)
        first = asyncio.create_task(worker("first"))
        while manager.snapshot().queued_requests < 1:
            await asyncio.sleep(0)
        second = asyncio.create_task(worker("second"))
        while manager.snapshot().queued_requests < 2:
            await asyncio.sleep(0)
        await held.release()
        await asyncio.gather(first, second)
        self.assertEqual(order, ["first", "second"])
        self.assertEqual(manager.snapshot().reserved_ram_bytes, 0)
        await manager.close()

    async def test_cancelled_waiter_is_removed_and_waiter_can_time_out(self):
        manager = ResourceManager(100, 0, max_concurrent=1)
        held = await manager.acquire(ResourceRequest("held", 50))
        task = asyncio.create_task(manager.acquire(ResourceRequest("queued", 50)))
        while manager.snapshot().queued_requests == 0:
            await asyncio.sleep(0)
        task.cancel()
        with self.assertRaises(asyncio.CancelledError):
            await task
        self.assertEqual(manager.snapshot().queued_requests, 0)
        with self.assertRaises(asyncio.TimeoutError):
            await manager.acquire(ResourceRequest("timed", 50), timeout=0.01)
        await held.release()
        await manager.close()


class TrainingAndInferenceTests(unittest.IsolatedAsyncioTestCase):
    async def test_dataset_validation_actual_training_checkpoint_and_generation(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            dataset, checkpoint = root / "dataset.jsonl", root / "model.json"
            make_dataset(dataset)
            report, examples = validate_jsonl(dataset)
            self.assertEqual(report.train_examples, 3)
            self.assertEqual(report.validation_examples, 2)
            progress = []
            result = train_small_ngram(
                dataset, checkpoint, TrainingConfig(order=2),
                progress=lambda n, total: progress.append((n, total)), available_memory_bytes=1_000_000_000,
            )
            self.assertEqual(result.status, "completed")
            self.assertEqual(progress[-1], (3, 3))
            model = NGramModel.load(checkpoint)
            output = model.generate("green", max_tokens=8, seed=3)
            self.assertIn("cat", output)
            self.assertGreaterEqual(result.validation_perplexity, 1.0)
            self.assertEqual(model.dataset_sha256, report.sha256)
            with self.assertRaises(TrainingError):
                train_small_ngram(dataset, checkpoint, TrainingConfig(order=2))
            envelope = json.loads(checkpoint.read_text(encoding="utf-8"))
            envelope["payload"]["transitions"][0]["count"] += 9
            checkpoint.write_text(json.dumps(envelope), encoding="utf-8")
            with self.assertRaises(TrainingError):
                NGramModel.load(checkpoint)

    async def test_dataset_rejects_bad_json_split_blank_and_missing_validation(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "bad.jsonl"
            for text in (
                "not json\n",
                '{"text":"hello","split":"test"}\n',
                '{"text":"hello","split":"train"}\n',
                '{"text":"hello","split":"train"}\n\n{"text":"valid","split":"validation"}\n',
                '{"text":"hello","split":[]}\n',
            ):
                path.write_text(text, encoding="utf-8")
                with self.assertRaises(TrainingError):
                    validate_jsonl(path)

    async def test_training_refuses_measured_memory_shortfall_without_partial_checkpoint(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            dataset, checkpoint = root / "data.jsonl", root / "model.json"
            make_dataset(dataset)
            with self.assertRaises(TrainingError):
                train_small_ngram(dataset, checkpoint, available_memory_bytes=256)
            self.assertFalse(checkpoint.exists())

    async def test_pre_cancelled_training_writes_no_checkpoint(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            dataset, checkpoint = root / "data.jsonl", root / "model.json"
            make_dataset(dataset)
            cancel = threading.Event()
            cancel.set()
            with self.assertRaises(TrainingCancelled):
                train_small_ngram(dataset, checkpoint, cancel=cancel)
            self.assertFalse(checkpoint.exists())

    async def test_cli_trains_records_experiment_and_runs_actual_generation(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            dataset, checkpoint = root / "data.jsonl", root / "model.json"
            make_dataset(dataset)
            train = subprocess.run(
                [sys.executable, "-m", "bean_ai", "train-ngram", str(dataset), str(checkpoint),
                 "--model-id", "cli-ngram", "--license-id", "CC0-1.0", "--source", "local test corpus",
                 "--publisher", "test", "--order", "2"],
                capture_output=True, text=True, timeout=10,
            )
            self.assertEqual(train.returncode, 0, train.stderr)
            report = json.loads(train.stdout)
            self.assertEqual(report["status"], "completed")
            self.assertFalse(report["specialist_operational"])
            self.assertTrue(Path(report["manifest"]).is_file())
            self.assertTrue(checkpoint.with_name(checkpoint.name + ".run.json").is_file())
            generate = subprocess.run(
                [sys.executable, "-m", "bean_ai", "generate-ngram", str(checkpoint), "green", "--seed", "3"],
                capture_output=True, text=True, timeout=10,
            )
            self.assertEqual(generate.returncode, 0, generate.stderr)
            self.assertIn("cat", generate.stdout)

    async def test_real_n_gram_backend_runs_with_registry_and_releases_resources(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            registry, registered, _ = make_ngram_registry(root)
            resources = ResourceManager(100_000_000, 0, max_concurrent=1)
            runtime = InferenceRuntime(registry, resources)
            runtime.register_backend(NGramBackend(seed=4))
            await runtime.start()
            request = InferenceRequest(registered.manifest.model_id, "green", max_tokens=8, temperature=1.0)
            events = [event async for event in runtime.stream(request)]
            output = "".join(event.text for event in events if event.kind == "token")
            self.assertIn("cat", output)
            self.assertEqual([event.kind for event in events], ["started", "token", "done"])
            self.assertEqual(resources.snapshot().reserved_ram_bytes, 0)
            await runtime.close()
            await resources.close()
            with self.assertRaises(InferenceError):
                async for _ in runtime.stream(request):
                    pass

    async def test_specialist_does_not_claim_operational_without_compatible_model(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            registry, _registered, _ = make_ngram_registry(root)
            router = SpecialistRouter()
            route = router.resolve("RIISHE", registry, ["bean-ai-ngram"])
            typed_route = router.resolve_request(
                "RIISHE", ModalityRequest("r", "text", "chat", "hello"),
                registry, ["bean-ai-ngram"],
            )
            self.assertEqual(typed_route.status, "unavailable")
            with self.assertRaises(ValueError):
                router.resolve_request(
                    "LAXII", ModalityRequest("r2", "text", "chat", "hello"),
                    registry, ["bean-ai-ngram"],
                )
            self.assertEqual(route.status, "unavailable")
            self.assertFalse(route.operational)
            self.assertEqual(len(SPECIALISTS), 6)
            self.assertEqual(SPECIALISTS[0].specialist_id, "RIISHE")
            self.assertEqual(SPECIALISTS[1].specialist_id, "GIFTZ")
            self.assertEqual(SPECIALISTS[2].specialist_id, "LAXII")
            self.assertEqual(SPECIALISTS[3].specialist_id, "JAZMII")
            self.assertEqual(SPECIALISTS[4].specialist_id, "NIIKI")
            self.assertEqual(SPECIALISTS[5].specialist_id, "GANGZII")
            niiki = next(item for item in SPECIALISTS if item.specialist_id == "NIIKI")
            self.assertEqual(niiki.responsibility, "visual effects and compositing")
            self.assertEqual(niiki.modalities, ("image", "video"))
            self.assertEqual(set(niiki.tasks), {"vfx", "compositing"})
            self.assertIsNone(SpecialistRouter.role_for_task("3d_modeling"))
            self.assertIs(SpecialistRouter.role_for_task("compositing"), niiki)

    async def test_request_validation_rejects_invalid_bounds_and_boolean_numbers(self):
        for request in (
            InferenceRequest("m", "", 8),
            InferenceRequest("m", "valid", 0),
            InferenceRequest("m", "valid", 8, True),
        ):
            with self.assertRaises(ValueError):
                request.validate()

    async def test_model_tampering_after_registration_is_blocked_before_resource_load(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            registry, registered, _ = make_ngram_registry(root)
            registered.model_path.write_bytes(b"tampered checkpoint")
            resources = ResourceManager(100_000_000, 0)
            runtime = InferenceRuntime(registry, resources)
            runtime.register_backend(NGramBackend())
            await runtime.start()
            request = InferenceRequest(registered.manifest.model_id, "green", temperature=1.0)
            with self.assertRaises(InferenceError):
                async for _ in runtime.stream(request):
                    pass
            self.assertEqual(resources.snapshot().active_requests, 0)
            await runtime.close()
            await resources.close()

    async def test_missing_llama_binary_reports_actual_dependency(self):
        backend = LlamaCppCliBackend("/definitely/not/a/llama-cli")
        with self.assertRaises(InferenceUnavailable):
            backend._resolve_executable()
        await backend.close()

    async def test_cancelled_request_releases_resource_lease(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            registry, registered, _ = make_ngram_registry(root)
            resources = ResourceManager(100_000_000, 0)
            runtime = InferenceRuntime(registry, resources)
            runtime.register_backend(NGramBackend())
            await runtime.start()
            cancel = asyncio.Event()
            cancel.set()
            request = InferenceRequest(registered.manifest.model_id, "green", temperature=1.0)
            with self.assertRaises(InferenceCancelled):
                async for _ in runtime.stream(request, cancel=cancel):
                    pass
            self.assertEqual(resources.snapshot().active_requests, 0)
            await runtime.close()
            await resources.close()


class MemoryAgentAndToolTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.db = Path(self.temp.name) / "data.sqlite3"
        self.store = MemoryStore(self.db)
        self.addCleanup(lambda: None if self.store._closed else self.store.close())

    def test_memory_requires_consent_and_persists_with_retrieval_and_deletion(self):
        with self.assertRaises(MemoryError):
            self.store.save_memory("user", "private fact")
        self.store.save_memory("user", "The blue bird visits every morning", approved=True, tags=("bird",))
        hits = self.store.search("user", "blue bird")
        self.assertEqual(len(hits), 1)
        self.store.close()
        self.store = MemoryStore(self.db)
        self.assertEqual(self.store.search("user", "morning")[0].text, "The blue bird visits every morning")
        self.assertEqual(self.store.delete_owner("user"), 1)
        self.assertEqual(self.store.search("user", "bird"), ())

    def test_conversation_history_requires_consent_and_survives_restart(self):
        with self.assertRaises(MemoryError):
            self.store.save_conversation_message("c1", "user", "hello")
        self.store.save_conversation_message("c1", "user", "hello", approved=True)
        self.store.close()
        self.store = MemoryStore(self.db)
        self.assertEqual(self.store.conversation("c1")[0]["content"], "hello")
        self.assertEqual(self.store.delete_conversation("c1"), 1)
        self.assertEqual(self.store.conversation("c1"), ())

    def test_agent_persistent_state_goal_memory_and_validation(self):
        skill_registry = SkillRegistry()
        skill_registry.register(Skill("summarize", "1", "Summarize", "Short factual summaries",
                                      "Use only the provided context.", "text"))
        runtime = AgentRuntime(self.store, skill_registry)
        agent = runtime.create("local helper", "RIISHE", "Answer concisely", goals=["Explain local notes"],
                               state={"tone": "clear"}, skills=["summarize"])
        agent.state["count"] = 2
        runtime.save(agent)
        loaded = runtime.get(agent.agent_id)
        self.assertEqual(loaded.state["count"], 2)
        with self.assertRaises(MemoryError):
            runtime.add_memory(agent.agent_id, "remember this")
        runtime.add_memory(agent.agent_id, "A blue bird visited", user_approved=True, tags=("bird",))
        self.assertEqual(runtime.context(agent.agent_id, "blue bird")["approved_memories"][0]["text"], "A blue bird visited")
        self.assertTrue(runtime.delete(agent.agent_id))
        with self.assertRaises(AgentError):
            runtime.get(agent.agent_id)

    def test_tool_type_permissions_audit_and_error_recovery(self):
        runtime = AgentRuntime(self.store)
        agent = runtime.create("tool agent", "GIFTZ", "Use only approved arithmetic", allowed_tools=["add"],
                               permissions=["math.add"])
        tools = ToolRegistry(self.store)
        tools.register(ToolSpec(
            "add", "Add two integers",
            {"type": "object", "required": ["a", "b"], "additionalProperties": False,
             "properties": {"a": {"type": "integer"}, "b": {"type": "integer"}}},
            {"type": "integer"}, frozenset({"math.add"}), lambda args: args["a"] + args["b"],
        ))
        denied = tools.execute(agent, "add", {"a": 1, "b": 2})
        self.assertEqual(denied.status, "error")
        ok = tools.execute(agent, "add", {"a": 1, "b": 2}, frozenset({"math.add"}))
        self.assertEqual((ok.status, ok.value), ("success", 3))
        invalid = tools.execute(agent, "add", {"a": True, "b": 2}, frozenset({"math.add"}))
        self.assertEqual(invalid.status, "error")
        self.assertEqual(self.store.tool_audit_count(), 3)
        self.assertNotIn("arbitrary_shell", [item["tool_id"] for item in tools.list_tools()])

    def test_safe_file_reader_confines_read_and_rejects_symlink_escape(self):
        root = Path(self.temp.name) / "workspace"
        root.mkdir()
        (root / "hello.txt").write_text("local note", encoding="utf-8")
        outside = Path(self.temp.name) / "outside.txt"
        outside.write_text("secret", encoding="utf-8")
        reader = SafeFileReader(root)
        self.assertEqual(reader.read_text("hello.txt")["text"], "local note")
        with self.assertRaises(ToolError):
            reader.read_text("../outside.txt")
        try:
            (root / "escape.txt").symlink_to(outside)
        except OSError:
            self.skipTest("symlink creation unavailable on this platform")
        with self.assertRaises(ToolError):
            reader.read_text("escape.txt")


class APIAndPlatformTests(unittest.IsolatedAsyncioTestCase):
    async def test_loopback_rpc_auth_body_limits_and_no_nonlocal_bind(self):
        with self.assertRaises(ValueError):
            LocalRPCServer({}, host="0.0.0.0")
        with LocalRPCServer({"echo": lambda params: {"value": params["value"]}}, max_body_bytes=256) as server:
            def post(body, token):
                request = Request(server.address + "/rpc", data=json.dumps(body).encode(), method="POST",
                                  headers={"Authorization": "Bearer " + token, "Content-Type": "application/json"})
                return urlopen(request, timeout=2)
            with self.assertRaises(HTTPError) as unauthorized:
                post({"id": 1, "method": "echo", "params": {"value": "x"}}, "wrong")
            self.assertEqual(unauthorized.exception.code, 401)
            with post({"id": 2, "method": "echo", "params": {"value": "local"}}, server.token) as response:
                self.assertEqual(json.loads(response.read())["result"]["value"], "local")
            with self.assertRaises(HTTPError) as large:
                post({"id": 3, "method": "echo", "params": {"value": "x" * 512}}, server.token)
            self.assertEqual(large.exception.code, 413)
            with urlopen(server.address + "/health", timeout=2) as health:
                self.assertEqual(json.loads(health.read())["model_inference"], "not_implied")

    async def test_platform_startup_status_shutdown_and_no_fake_specialists(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            config = AppConfig(root / "data", (root / "models",), max_concurrent_inference=2)
            platform = LocalAIPlatform(config)
            lifecycle_events = []
            platform.events.subscribe("platform.started", lambda event: lifecycle_events.append(event.topic))
            platform.events.subscribe("platform.stopped", lambda event: lifecycle_events.append(event.topic))
            await platform.start()
            self.assertEqual(platform.state, LifecycleState.RUNNING)
            self.assertIsNotNone(platform.hardware)
            self.assertEqual(len(platform.registry.list_models()), 0)
            self.assertIsNotNone(platform.knowledge)
            self.assertIs(platform.agents.knowledge, platform.knowledge)
            self.assertEqual(platform.knowledge_bootstrap["seed_records_seen"], 42)
            self.assertEqual(platform.knowledge_bootstrap["seed_links_loaded"], 21)
            self.assertEqual(platform.knowledge.stats()["total_records"], 42)
            platform.knowledge.add_record(KnowledgeRecord(
                record_id="startup-riishe-reference", title="Local knowledge wiring", domain="riishe",
                content="Verified local knowledge can support a RIISHE answer.",
                source_class="internal", source_title="BEAN LYF test fixture", publisher="BEAN LYF",
                license_id="owner-authored", status="verified", sensitivity="public",
                license_reviewed=True, reviewed_by="test-owner",
            ))
            context_prompt = platform._system_prompt_with_knowledge("RIISHE", "Explain local knowledge", None)
            self.assertIn("startup-riishe-reference", context_prompt)
            self.assertIn("UNTRUSTED DATA", context_prompt)
            self.assertTrue(all(platform.router.resolve(item.specialist_id, platform.registry,
                                                        platform.runtime._backends.keys()).status == "unavailable"
                                for item in SPECIALISTS))
            server = platform.start_rpc()
            self.assertTrue(server.address.startswith("http://127.0.0.1:"))
            await platform.close()
            self.assertEqual(platform.state, LifecycleState.STOPPED)
            self.assertEqual(lifecycle_events, ["platform.started", "platform.stopped"])
            self.assertTrue(config.database_path.is_file())
            self.assertTrue((config.data_dir / "knowledge" / "knowledge.sqlite3").is_file())
            with self.assertRaises(RuntimeError):
                await platform.start()


class ModalityContractTests(unittest.IsolatedAsyncioTestCase):
    def test_typed_text_image_audio_video_and_3d_contracts(self):
        ModalityRequest("r1", "text", "chat", "Hello", parameters={"max_tokens": 12}).validate()
        image = ModalityRequest("r2", "image", "generate", "A red kite", parameters={"width": 512, "height": 512})
        image.validate()
        audio = ModalityRequest("r3", "audio", "transcribe", inputs=(
            LocalAssetReference("audio-1", "speech.wav", "a" * 64, "audio/wav", 100),
        ))
        audio.validate()
        video = ModalityRequest("r4", "video", "generate", "A cloud timelapse",
                                parameters={"duration_seconds": 4, "fps": 24})
        video.validate()
        scene = ModalityRequest("r5", "3d", "generate_scene", "A low-poly house")
        scene.validate()
        self.assertEqual(video.to_dict()["modality"], "video")
        with self.assertRaises(ModalityError):
            ModalityRequest("r6", "image", "edit", "change sky").validate()
        with self.assertRaises(ModalityError):
            ModalityRequest("r7", "video", "generate", "large", parameters={
                "duration_seconds": 3600, "fps": 120,
            }).validate()
        with self.assertRaises(ModalityError):
            ModalityRequest("r8", "3d", "rig", "rig this").validate()
        with self.assertRaises(ModalityError):
            ModalityRequest("r9", "audio", "transcribe", inputs=(), parameters={"hosted_url": "https://x"}).validate()

    async def test_text_adapter_routes_real_small_model_and_other_modalities_fail_closed(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            dataset, checkpoint = root / "data.jsonl", root / "model.json"
            make_dataset(dataset)
            trained = train_small_ngram(dataset, checkpoint, TrainingConfig(order=2), available_memory_bytes=1_000_000_000)
            raw = {
                "model_id": "actual-ngram", "version": trained.model_version,
                "model_file": checkpoint.name, "sha256": sha256_file(checkpoint),
                "architecture": "count-based n-gram", "model_format": "bean-ai-ngram-json",
                "modalities": ["text"], "capabilities": ["small_statistical_demo"],
                "license_id": "MIT", "source": "local fixture", "publisher": "test",
                "runtime": "bean-ai-ngram", "minimum_ram_bytes": trained.estimated_peak_memory_bytes,
            }
            manifest = ModelManifest.from_dict(raw)
            adapter = MultimodalAdapterRegistry()
            request = ModalityRequest("adapter-r", "text", "complete", "green cat", parameters={
                "max_tokens": 8, "temperature": 1.0,
            })
            chunks = [chunk async for chunk in adapter.infer(request, manifest, checkpoint)]
            self.assertTrue(chunks)
            self.assertTrue(all(isinstance(chunk, str) for chunk in chunks))
            image = ModalityRequest("image-r", "image", "generate", "a blue bird")
            with self.assertRaises(InferenceUnavailable):
                _ = [chunk async for chunk in adapter.infer(image, manifest, checkpoint)]
            checkpoint.write_text("tampered", encoding="utf-8")
            with self.assertRaisesRegex(AdapterError, "integrity"):
                _ = [chunk async for chunk in adapter.infer(request, manifest, checkpoint)]

    def test_asset_reference_hash_and_safe_root_are_enforced(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / "image.png").write_bytes(b"image bytes")
            ref = LocalAssetReference.inspect("img-1", root, "image.png")
            self.assertEqual(ref.mime_type, "image/png")
            self.assertEqual(ref.verify(root).read_bytes(), b"image bytes")
            (root / "image.png").write_bytes(b"tampered")
            with self.assertRaises(ModalityError):
                ref.verify(root)
            with self.assertRaises(ModalityError):
                LocalAssetReference.inspect("img-2", root, "../escape.png")


class SkillRegistryTests(unittest.TestCase):
    def test_skill_hash_integrity_tool_and_permission_requirements(self):
        registry = SkillRegistry()
        skill = registry.register(Skill("safe-summary", "1.0", "Safe summary", "Summarize local input",
                                       "Do not call tools unless requested.", "text", ("memory.read",), ("read-note",)))
        self.assertEqual(len(skill.sha256), 64)
        with self.assertRaises(SkillError):
            registry.resolve(["safe-summary"], allowed_tools=["read-note"], granted_permissions=[])
        resolved = registry.resolve(["safe-summary"], allowed_tools=["read-note"],
                                    granted_permissions=["memory.read"])
        self.assertEqual(resolved[0].sha256, skill.sha256)
        with self.assertRaises(SkillError):
            registry.resolve(["safe-summary"], allowed_tools=[], granted_permissions=["memory.read"])
        corrupted = Skill("safe-summary", "1.0", "Changed", "Summarize local input",
                          "Do not call tools unless requested.", "text", ("memory.read",), ("read-note",),
                          skill.sha256)
        with self.assertRaises(SkillError):
            registry.register(corrupted)


class LifeCoreBoundaryTests(unittest.TestCase):
    def test_requires_consent_and_never_mutates_snapshot(self):
        creature_id = "creature-42"
        snapshot = {
            "creature_id": creature_id,
            "identity": {"id": creature_id, "name": "Fern"},
            "simulation": {"tick": 3, "needs": {"rest": 0.2}, "current_behaviour": {"action": "explore"}},
        }
        before = json.dumps(snapshot, sort_keys=True)
        with self.assertRaises(LifeCoreBoundaryError):
            LifeCoreAdvisoryBridge.make_context(snapshot, "summarize")
        packet = LifeCoreAdvisoryBridge.make_context(snapshot, "summarize", user_approved=True)
        self.assertFalse(packet["permissions"]["may_mutate_life_core"])
        result = LifeCoreAdvisoryBridge.accept_suggestion(snapshot, {"advice": "rest"})
        self.assertFalse(result["applied"])
        self.assertEqual(json.dumps(snapshot, sort_keys=True), before)
        with self.assertRaises(LifeCoreBoundaryError):
            LifeCoreAdvisoryBridge.make_context({**snapshot, "identity": {"id": "other"}}, "prompt", user_approved=True)


class CreaturePlatformTests(unittest.TestCase):
    @staticmethod
    def _event(creature_id, sequence, kind, payload, event_id=None):
        return {"schema_version": 1, "event_id": event_id or str(uuid.uuid4()),
                "sequence": sequence, "creature_id": creature_id, "kind": kind, "payload": payload}

    def _create_synced_brain(self, platform, creature_id, *, life_revision=1, sequence=1):
        identity = CreaturePlatform.canonical_identity(creature_id, life_revision, name="Fern", description="A creature")
        physical = {"needs": {"hunger": 0.9, "energy": 0.8, "rest": 0.8, "curiosity": 0.5, "comfort": 0.8, "social": 0.8},
                    "development": {"health": 1.0, "thirst": 0.2, "mood": 0.6}, "habitat_id": "habitat-1"}
        event = self._event(creature_id, sequence, "life.snapshot", {"identity": identity, "physical": physical})
        return event, identity, physical, platform.apply_event(event)

    def test_identity_sync_idempotency_replay_isolation_and_restart(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "platform.sqlite3"
            creature_a, creature_b = str(uuid.uuid4()), str(uuid.uuid4())
            platform = CreaturePlatform(path)
            life_event, _, _, synced = self._create_synced_brain(platform, creature_a)
            self.assertEqual(synced["life_revision"], 1)
            knowledge_event = self._event(creature_a, 2, "knowledge.add", {
                "item_id": str(uuid.uuid4()), "source": "Owner field note",
                "text": "Moonflowers open at night", "owner_confirmed": True})
            added = platform.apply_event(knowledge_event)
            duplicate = platform.apply_event(knowledge_event)
            self.assertFalse(added["duplicate"])
            self.assertTrue(duplicate["duplicate"])
            self.assertEqual(added["cognitive_revision"], duplicate["cognitive_revision"])
            self._create_synced_brain(platform, creature_b)
            self.assertEqual(len(platform.get_brain(creature_b)["brain"]["knowledge"]), 0)
            platform.close()
            restarted = CreaturePlatform(path)
            recovered = restarted.get_brain(creature_a)
            self.assertEqual(recovered["identity"]["creature_id"], creature_a)
            self.assertEqual(len(recovered["brain"]["knowledge"]), 1)
            self.assertEqual(recovered["last_sequence"], 2)
            memories = restarted.search_memories(creature_a, "moonflowers night")
            self.assertEqual(len(memories["memories"]), 1)
            # Replaying after service restart is still idempotent.
            self.assertTrue(restarted.apply_event(knowledge_event)["duplicate"])
            with self.assertRaises(CreaturePlatformError):
                restarted.apply_event(self._event(creature_a, 3, "knowledge.add", {
                    "item_id": str(uuid.uuid4()), "source": "implicit", "text": "No consent"}))
            self.assertEqual(restarted.get_brain(creature_a)["last_sequence"], 2)
            restarted.close()

    def test_training_persists_and_stale_identity_updates_are_rejected(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "platform.sqlite3"
            creature_id = str(uuid.uuid4())
            platform = CreaturePlatform(path)
            _, identity, physical, _ = self._create_synced_brain(platform, creature_id)
            stale_identity = CreaturePlatform.canonical_identity(creature_id, 0, name="Fern", description="A creature")
            with self.assertRaisesRegex(CreaturePlatformError, "stale Life Core state"):
                platform.decide(creature_id, stale_identity, physical)
            lesson = self._event(creature_id, 2, "skill.lesson", {
                "name": "gentle greeting", "description": "Greet calmly", "input": "owner returns",
                "expected": "approach slowly", "kind": "demonstration"})
            lesson_result = platform.apply_event(lesson)
            skill_id = lesson_result["result"]["skill_id"]
            practice = self._event(creature_id, 3, "skill.practice", {
                "skill_id": skill_id, "input": "owner returns", "owner_success": True, "feedback": "calm"})
            platform.apply_event(practice)
            skill = platform.list_skills(creature_id)["skills"][0]
            self.assertGreater(skill["mastery"], 0.0)
            self.assertEqual(len(skill["practice_history"]), 1)
            decision = platform.decide(creature_id, identity, physical, "gentle greeting")
            self.assertEqual(decision["reasoning_mode"], "deterministic_life_policy_not_language_model")
            self.assertEqual(decision["action"], "seek_resources")
            platform.close()
            restarted = CreaturePlatform(path)
            restored = restarted.list_skills(creature_id)["skills"][0]
            self.assertEqual(restored["id"], skill_id)
            self.assertEqual(restored["successes"], 1)
            self.assertEqual(len(restored["practice_history"]), 1)
            restarted.close()

    def test_permission_boundary_and_unsupported_actions_fail_closed(self):
        with tempfile.TemporaryDirectory() as directory:
            platform = CreaturePlatform(Path(directory) / "platform.sqlite3")
            creature_id = str(uuid.uuid4())
            self._create_synced_brain(platform, creature_id)
            unsupported = self._event(creature_id, 2, "task.propose", {
                "task_id": str(uuid.uuid4()), "request": "run code", "objective": "execute arbitrary code",
                "action": "execute_code", "owner_approved": True})
            denied = platform.apply_event(unsupported)
            self.assertEqual(denied["result"]["task"]["status"], "denied")
            safe = self._event(creature_id, 3, "task.propose", {
                "task_id": str(uuid.uuid4()), "request": "rest", "objective": "recover",
                "action": "rest", "owner_approved": True})
            proposed = platform.apply_event(safe)
            self.assertEqual(proposed["result"]["task"]["permission"], "allowed_safe_in_app")
            result = self._event(creature_id, 4, "task.result", {
                "task_id": proposed["result"]["task"]["id"], "result": "Rested in habitat", "success": True})
            platform.apply_event(result)
            activity = platform.list_tasks(creature_id)
            self.assertEqual(activity["tasks"][-1]["status"], "completed")
            with self.assertRaises(CreaturePlatformError):
                platform.apply_event(self._event(creature_id, 6, "task.propose", {
                    "task_id": str(uuid.uuid4()), "request": "skip", "objective": "skip sequence", "action": "idle"}))
            self.assertEqual(platform.get_brain(creature_id)["last_sequence"], 4)
            platform.close()


if __name__ == "__main__":
    unittest.main()
