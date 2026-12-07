"""Private pipe contract tests. Fake streams are test doubles, never model proof."""
import asyncio
import hashlib
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path

from bean_ai.core import AppConfig
from bean_ai.desktop_ipc import MAX_LINE, DesktopProtocol
from bean_ai.runtime import RuntimeEvent
from bean_ai.image_runtime import ImageProgress, ImageResult
from bean_ai.system import LocalAIPlatform


class DesktopIPCTests(unittest.IsolatedAsyncioTestCase):
    async def test_real_worker_pipe_unavailable_without_model_and_consent_gate(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            frames = [
                {"id": "one", "method": "status", "params": {}},
                {"id": "two", "method": "history.get", "params": {"conversation_id": "c", "history_consent": False}},
                {"id": "three", "method": "chat.start", "params": {"conversation_id": "c", "prompt": "hello", "history_consent": False}},
            ]
            process = await asyncio.create_subprocess_exec(
                sys.executable, "-m", "bean_ai.desktop_ipc", "--data-dir", str(root / "ai"),
                "--model-dir", str(root / "models"), stdin=asyncio.subprocess.PIPE,
                stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE,
                env={**os.environ, "BEAN_RIISHE_PROVIDER": "local"},
            )
            stdout, stderr = await asyncio.wait_for(process.communicate(
                b"".join(json.dumps(item).encode() + b"\n" for item in frames)), timeout=15)
            self.assertEqual(process.returncode, 0, stderr.decode())
            results = [json.loads(line)["result"] for line in stdout.splitlines()]
            self.assertEqual(len(results), 3)
            self.assertFalse(results[0]["available"])
            self.assertEqual(results[1]["status"], "denied")
            self.assertEqual(results[2]["status"], "unavailable")
            self.assertNotIn(b"hello", stderr)

    async def test_worker_discovers_multiple_roots_and_reports_setup_without_fake_inference(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            models = root / "models"
            legacy = root / "legacy models"
            legacy.mkdir()
            # Valid manifest/registry fixture, deliberately NOT the pinned 5.78 GB model.
            artifact = legacy / "other.gguf"
            artifact.write_bytes(b"synthetic fixture, no inference")
            (legacy / "other.bean-model.json").write_text(json.dumps({
                "model_id": "other-riishe", "version": "test", "model_file": artifact.name,
                "sha256": hashlib.sha256(artifact.read_bytes()).hexdigest(),
                "architecture": "qwen35", "model_format": "gguf", "modalities": ["text"],
                "capabilities": ["RIISHE"], "license_id": "Apache-2.0",
                "source": "fixture", "publisher": "fixture", "runtime": "llama.cpp-server",
                "minimum_ram_bytes": 1,
            }))
            frames = [
                {"id": "status", "method": "status", "params": {}},
                {"id": "chat", "method": "chat.start", "params": {
                    "conversation_id": "c", "prompt": "not a real model", "history_consent": False,
                }},
            ]
            process = await asyncio.create_subprocess_exec(
                sys.executable, "-m", "bean_ai.desktop_ipc", "--data-dir", str(root / "ai" / "platform"),
                "--model-dir", str(models), "--model-dir", str(legacy),
                stdin=asyncio.subprocess.PIPE, stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.PIPE,
            )
            output, errors = await asyncio.wait_for(process.communicate(
                b"".join(json.dumps(frame).encode() + b"\n" for frame in frames)), timeout=15)
            self.assertEqual(process.returncode, 0, errors.decode())
            status, chat = [json.loads(line)["result"] for line in output.splitlines()]
            self.assertFalse(status["available"])
            self.assertEqual(status["model_install_state"], "invalid")
            self.assertIn("approved model lock", status["reason"])
            self.assertEqual(len(status["model_setup"]["model_directories"]), 2)
            self.assertIn(str(legacy), status["model_setup"]["model_directories"][1])
            self.assertFalse(chat.get("request_id"))
            self.assertEqual(chat["status"], "unavailable")
            self.assertNotIn(b"not a real model", errors)

    async def test_oversized_frame_closes_worker_without_processing(self):
        with tempfile.TemporaryDirectory() as folder:
            process = await asyncio.create_subprocess_exec(
                sys.executable, "-m", "bean_ai.desktop_ipc", "--data-dir", str(Path(folder) / "ai"),
                "--model-dir", str(Path(folder) / "models"), stdin=asyncio.subprocess.PIPE,
                stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE,
            )
            stdout, _ = await asyncio.wait_for(process.communicate(b"x" * (MAX_LINE + 100) + b"\n"), timeout=15)
            self.assertEqual(stdout, b"")
            self.assertEqual(process.returncode, 0)

    async def test_history_requires_explicit_consent_and_survives_reopen(self):
        with tempfile.TemporaryDirectory() as folder:
            config = AppConfig(Path(folder) / "ai")
            platform = LocalAIPlatform(config)
            await platform.start()
            platform.memory.save_conversation_message("conversation", "user", "hello", approved=True)
            protocol = DesktopProtocol(platform)
            self.assertEqual((await protocol.dispatch("history.get", {
                "conversation_id": "conversation", "history_consent": False,
            }))["status"], "denied")
            self.assertEqual(len((await protocol.dispatch("history.get", {
                "conversation_id": "conversation", "history_consent": True,
            }))["messages"]), 1)
            self.assertEqual((await protocol.dispatch("history.list", {"history_consent": False}))["status"], "denied")
            self.assertEqual(len((await protocol.dispatch("history.list", {"history_consent": True}))["conversations"]), 1)
            self.assertEqual((await protocol.dispatch("history.delete", {"conversation_id": "conversation",
                "history_consent": True, "confirmed": False}))["status"], "denied")
            await protocol.close()
            reopened = LocalAIPlatform(config)
            await reopened.start()
            try:
                self.assertEqual(len(reopened.memory.conversation("conversation")), 1)
            finally:
                await reopened.close()

    async def test_poll_cancel_release_and_real_events_from_test_double(self):
        class FakePlatform:
            def _rpc_riishe_status(self, _):
                return {"available": True}

            async def stream_chat(self, *, cancel, **_):
                yield RuntimeEvent("started", "r")
                await asyncio.sleep(0)
                if cancel.is_set():
                    return
                yield RuntimeEvent("token", "r", text="test token")
                yield RuntimeEvent("done", "r", metadata={"memory_persisted": False})

            async def close(self):
                pass

        protocol = DesktopProtocol(FakePlatform())
        accepted = await protocol.dispatch("chat.start", {
            "conversation_id": "c", "prompt": "hi", "history_consent": False,
        })
        self.assertEqual(accepted["status"], "accepted")
        await protocol.jobs[accepted["request_id"]]["task"]
        result = await protocol.dispatch("chat.poll", {"request_id": accepted["request_id"]})
        self.assertEqual(result["status"], "completed")
        self.assertEqual([e["kind"] for e in result["events"]], ["started", "token", "done"])
        self.assertEqual((await protocol.dispatch("chat.close", {"request_id": accepted["request_id"]}))["status"], "closed")
        await protocol.close()


    async def test_specialists_list_reports_all_six_owned_modalities_and_chat_support(self):
        with tempfile.TemporaryDirectory() as folder:
            platform = LocalAIPlatform(AppConfig(Path(folder) / "ai"))
            await platform.start()
            protocol = DesktopProtocol(platform)
            try:
                result = await protocol.dispatch("specialists.list", {})
                self.assertEqual(result["status"], "success")
                self.assertEqual({item["id"] for item in result["specialists"]},
                                 {"RIISHE", "GIFTZ", "LAXII", "JAZMII", "NIIKI", "GANGZII"})
                by_id = {item["id"]: item for item in result["specialists"]}
                self.assertTrue(by_id["RIISHE"]["chat_supported"])
                self.assertTrue(by_id["GIFTZ"]["chat_supported"])
                self.assertFalse(by_id["LAXII"]["chat_supported"])
                self.assertFalse(by_id["JAZMII"]["chat_supported"])
                self.assertFalse(by_id["NIIKI"]["chat_supported"])
                self.assertFalse(by_id["GANGZII"]["chat_supported"])
                self.assertFalse(by_id["GIFTZ"]["chat_available"])
            finally:
                await protocol.close()

    async def test_specialist_chat_rejects_non_text_and_unknown_specialists(self):
        class FakePlatform:
            provider_id = "local"
            def _rpc_riishe_status(self, _):
                return {"available": False, "provider_remote": False, "reason": "RIISHE model missing"}
            def _rpc_specialists(self, _):
                return [{"id": "RIISHE", "status": "unavailable", "reason": "missing"}]
            async def close(self):
                pass

        protocol = DesktopProtocol(FakePlatform())
        non_text = await protocol.dispatch("specialist.chat.start", {
            "specialist_id": "GANGZII", "conversation_id": "c",
            "prompt": "make a sound", "history_consent": False,
        })
        unknown = await protocol.dispatch("specialist.chat.start", {
            "specialist_id": "UNKNOWN", "conversation_id": "c",
            "prompt": "hello", "history_consent": False,
        })
        self.assertEqual(non_text["status"], "unsupported")
        self.assertEqual(unknown["status"], "error")
        await protocol.close()

    async def test_shared_specialist_chat_dispatches_to_selected_local_text_route(self):
        class FakePlatform:
            provider_id = "local"
            def __init__(self):
                self.selected = []
            def _rpc_riishe_status(self, _):
                return {"available": False, "provider_remote": False, "reason": "RIISHE model missing"}
            def _rpc_specialists(self, _):
                return [
                    {"id": "RIISHE", "status": "unavailable", "reason": "missing"},
                    {"id": "GIFTZ", "status": "configured_unverified", "reason": "first local inference required"},
                ]
            async def stream_chat(self, *, specialist_id, cancel, **_):
                self.selected.append(specialist_id)
                yield RuntimeEvent("started", "test", model_id="giftz-test")
                if cancel.is_set():
                    raise InferenceCancelled("cancelled")
                yield RuntimeEvent("token", "test", text="GIFTZ response", model_id="giftz-test")
                yield RuntimeEvent("done", "test", model_id="giftz-test")
            async def close(self):
                pass

        platform = FakePlatform()
        protocol = DesktopProtocol(platform)
        accepted = await protocol.dispatch("specialist.chat.start", {
            "specialist_id": "GIFTZ", "conversation_id": "coding-thread",
            "prompt": "Write a helper", "history_consent": False,
        })
        self.assertEqual(accepted["status"], "accepted")
        await protocol.jobs[accepted["request_id"]]["task"]
        polled = await protocol.dispatch("chat.poll", {"request_id": accepted["request_id"]})
        self.assertEqual(polled["status"], "completed")
        self.assertEqual(platform.selected, ["GIFTZ"])
        self.assertIn("GIFTZ response", "".join(event["text"] for event in polled["events"]))
        await protocol.dispatch("chat.close", {"request_id": accepted["request_id"]})
        await protocol.close()



class DesktopImageGenerationTests(unittest.IsolatedAsyncioTestCase):
    async def test_image_generation_stages_unapproved_proposal_and_supports_poll_close(self):
        class FakeImagePlatform:
            def __init__(self):
                self.received = None
            def laxii_model_id(self):
                return "sd1-test"
            async def generate_creature_artwork(self, model_id, brief, **kwargs):
                self.received = (model_id, brief, kwargs)
                yield ImageProgress("running", 0.0)
                yield ImageProgress("running", 2.0)
                yield ImageResult("a" * 64, "generated/laxii/" + "a" * 64 + ".png",
                                  "a" * 64, 512, 512, 2048)
            async def close(self):
                pass

        platform = FakeImagePlatform()
        protocol = DesktopProtocol(platform)
        started = await protocol.dispatch("image.generate.start", {
            "companion_id": "miso-1", "name": "Miso",
            "appearance": "small cloud fox with amber eyes",
            "style": "friendly illustrated portrait", "width": 512, "height": 512,
            "steps": 20, "seed": 42,
        })
        self.assertEqual(started["status"], "accepted")
        await protocol.image_jobs[started["request_id"]]["task"]
        polled = await protocol.dispatch("image.poll", {"request_id": started["request_id"]})
        self.assertEqual(polled["status"], "completed")
        result = next(event for event in polled["events"] if event["kind"] == "result")
        self.assertEqual(result["asset_id"], "a" * 64)
        self.assertNotIn("relative_path", result)
        self.assertEqual(platform.received[0], "sd1-test")
        self.assertEqual(platform.received[1].companion_id, "miso-1")
        self.assertEqual(platform.received[2]["width"], 512)
        self.assertEqual((await protocol.dispatch("image.close", {
            "request_id": started["request_id"],
        }))["status"], "closed")
        await protocol.close()

    async def test_image_generation_rejects_unconfigured_route(self):
        class NoImagePlatform:
            def laxii_model_id(self):
                return None
            async def close(self):
                pass

        protocol = DesktopProtocol(NoImagePlatform())
        unavailable = await protocol.dispatch("image.generate.start", {
            "companion_id": "miso-1", "name": "Miso", "appearance": "cloud fox",
        })
        self.assertEqual(unavailable["status"], "unavailable")
        self.assertFalse(protocol.image_jobs)
        await protocol.close()


class DesktopCancellationTests(unittest.IsolatedAsyncioTestCase):
    async def test_cancel_active_stream_and_no_fake_completion(self):
        class SlowPlatform:
            closed = False
            def _rpc_riishe_status(self, _):
                return {"available": True}

            async def stream_chat(self, *, cancel, **_):
                yield RuntimeEvent("started", "r")
                await cancel.wait()
                raise InferenceCancelled("cancelled")
                yield RuntimeEvent("done", "r")  # pragma: no cover

            async def close(self):
                self.closed = True

        from bean_ai.runtime import InferenceCancelled
        platform = SlowPlatform()
        protocol = DesktopProtocol(platform)
        result = await protocol.dispatch("chat.start", {"conversation_id": "c", "prompt": "hello", "history_consent": False})
        await asyncio.sleep(0.01)
        self.assertEqual((await protocol.dispatch("chat.cancel", {"request_id": result["request_id"]}))["status"], "cancelling")
        await protocol.jobs[result["request_id"]]["task"]
        polled = await protocol.dispatch("chat.poll", {"request_id": result["request_id"]})
        self.assertEqual(polled["status"], "cancelled")
        self.assertFalse(any(event["kind"] == "done" for event in polled["events"]))
        await protocol.close()
        self.assertTrue(platform.closed)

    async def test_wrong_method_never_executes(self):
        class NoActions:
            pass
        protocol = DesktopProtocol(NoActions())
        self.assertEqual((await protocol.dispatch("shell.execute", {"command": "x"}))["status"], "error")
