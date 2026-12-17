"""Drive both real JSONL workers in isolated libraries.

Run with the project virtual environment. BEAN_FULL_TESTS=1 additionally
requires working Qwen and Stable Diffusion inference, with no fallback passes.
"""

from contextlib import contextmanager
import json
import os
from pathlib import Path
from queue import Empty, Queue
import subprocess
import sys
import tempfile
from threading import Thread
from time import monotonic, sleep
import unittest

from PIL import Image, ImageStat

from bean import codecheck, references
from bean.storage import Library, digest

ROOT = Path(__file__).resolve().parents[1]
PHOTO = ROOT / "tests" / "fixtures" / "chelsea.png"
FLAGS = getattr(subprocess, "CREATE_NO_WINDOW", 0)


class JsonWorker:
    """Bounded event reader for the actual worker process, including its progress stream."""

    def __init__(self, mode, home, errors):
        env = dict(os.environ, BEAN_HOME=str(home), PYTHONUTF8="1")
        self.process = subprocess.Popen(
            [sys.executable, "-u", "worker.py", mode], cwd=ROOT, env=env, creationflags=FLAGS,
            stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=errors,
            text=True, encoding="utf-8",
        )
        self.lines = Queue()
        self.steps = []
        self.reader = Thread(target=self._read, daemon=True)
        self.reader.start()

    def _read(self):
        try:
            for line in self.process.stdout:
                self.lines.put(line)
        finally:
            self.lines.put(None)

    def send(self, op, **fields):
        self.process.stdin.write(json.dumps(dict(op=op, **fields)) + "\n")
        self.process.stdin.flush()

    def next(self, timeout):
        try:
            line = self.lines.get(timeout=max(timeout, 0))
        except Empty:
            raise AssertionError(f"Worker timed out. Latest progress: {self.steps[-3:]}") from None
        if line is None:
            raise AssertionError(f"Worker exited unexpectedly ({self.process.poll()}).")
        event = json.loads(line)
        if event["event"] == "progress":
            self.steps.append((event["who"], event["message"]))
        return event

    def finish(self, op, expected="result", timeout=180):
        deadline = monotonic() + timeout
        while True:
            event = self.next(deadline - monotonic())
            if event["event"] == "progress":
                continue
            if event["event"] != expected or event.get("op") != op:
                raise AssertionError(f"Expected {op} {expected}, got {str(event)[:1000]}.")
            return event

    def request(self, op, *, expected="result", timeout=180, **fields):
        self.send(op, **fields)
        return self.finish(op, expected, timeout)

    def close(self):
        try:
            if self.process.poll() is None:
                self.send("quit")
                self.process.wait(timeout=10)
        except (BrokenPipeError, subprocess.TimeoutExpired):
            self.process.kill()
            self.process.wait(timeout=5)
        finally:
            self.reader.join(timeout=3)
            self.process.stdin.close()
            self.process.stdout.close()


@contextmanager
def worker(mode, home):
    with tempfile.TemporaryFile(dir=home) as errors:
        child = JsonWorker(mode, home, errors)
        try:
            ready = child.next(40)
            if ready["event"] != "ready" or ready["mode"] != mode:
                raise AssertionError(f"Wrong worker state: {ready}")
            yield child
        except BaseException as exc:
            errors.seek(0)
            detail = errors.read().decode("utf-8", errors="replace")[-1600:]
            if detail:
                exc.add_note(detail)
            raise
        finally:
            child.close()


class PipelineIntegration(unittest.TestCase):
    def setUp(self):
        scratch = ROOT / ".scratch"
        scratch.mkdir(exist_ok=True)
        temporary = tempfile.TemporaryDirectory(prefix="pipeline-", dir=scratch)
        self.addCleanup(temporary.cleanup)
        self.home = Path(temporary.name)
        self.library = Library(self.home)

    def create(self, *, ai=False, concept=False, **fields):
        with worker("creator", self.home) as creator:
            event = creator.request("create", ai=ai, concept=concept, timeout=900 if ai or concept else 180, **fields)
            draft = event["draft"]
            self.assertFalse(draft["approved"])
            self.assertTrue(Path(draft["folder"]).is_relative_to(self.home))
            self.assertTrue({"RIISHE", "NIIKI", "JAZMII", "GANZII", "GIFTZ"} <= {s[0] for s in creator.steps})
            return self.library.verify(self.library.get(draft["id"]))

    def test_photo_approval_revisions_restart_and_corruption(self):
        original_photo_hash = digest(PHOTO)
        expected = references.analyze([PHOTO], self.home / "palette")
        original = self.create(name="Kiri", prompt="A three-eyed winged cat with pointed ears and a high voice.",
                               references=[str(PHOTO)])
        path = Path(original["folder"])
        self.assertEqual(original["planner"], "rules")
        self.assertFalse(original["concept"])
        self.assertEqual(original["references"], ["reference-01.png"])
        self.assertEqual(digest(path / original["references"][0]), original_photo_hash)
        self.assertEqual(original["spec"]["color"], expected["color"])
        self.assertEqual(original["spec"]["eye_count"], 3)
        self.assertTrue(original["spec"]["wings"])
        self.assertIn("Idle", original["geometry"]["animations"])
        self.assertEqual(set(original["geometry"]["morphs"]), {"Open", "Frown"})
        saved = {p.name: digest(p) for p in path.iterdir() if p.is_file()}
        key = original["id"]
        self.assertIsNone(self.library.get())
        with worker("agent", self.home) as agent:
            self.assertIsNone(agent.request("state")["active"])
            agent.request("select", id=key, expected="error")
            agent.request("ask", id=key, text="Show curiosity", expected="error")
            self.assertFalse(agent.request("preview", id=key)["draft"]["approved"])
            self.assertTrue(agent.request("approve", id=key)["active"]["approved"])
            denied = agent.request("ask", id=key, text="Open Calculator", expected="error")
            self.assertIn("Desktop access", denied["message"])
            self.assertEqual(agent.request("state")["history"], [])
            reply = agent.request("ask", id=key, text="Show curiosity")
            self.assertEqual(reply["emotion"], "curiosity")
            envelope = agent.request("sample", id=key)["speech"]["envelope"]
            self.assertGreater(max(envelope), min(envelope))

        revision = self.create(parent=key, scope="voice", prompt="Use a slow, deep voice.")
        self.assertEqual(revision["version"], 2)
        self.assertEqual(revision["parent"], key)
        for field in ("name", "owner", "description", "spec", "geometry", "personality", "references"):
            self.assertEqual(original[field], revision[field], field)
        self.assertNotEqual(original["voice"]["pitch"], revision["voice"]["pitch"])
        self.assertNotEqual(original["hashes"]["voice.wav"], revision["hashes"]["voice.wav"])
        for asset in ("character.glb", "portrait.png", "side.png", "back.png", "reference-01.png"):
            self.assertEqual(original["hashes"][asset], revision["hashes"][asset])
        self.assertEqual(saved, {p.name: digest(p) for p in path.iterdir() if p.is_file()})
        self.assertEqual(digest(PHOTO), original_photo_hash)
        with worker("agent", self.home) as restarted:
            state = restarted.request("state")
            self.assertEqual(state["active"]["id"], key)
            self.assertEqual([turn["user"] for turn in state["history"]], ["Show curiosity"])
            updated = restarted.request("approve", id=revision["id"])
            self.assertEqual(updated["history"], state["history"])
            self.assertEqual(updated["active"]["id"], revision["id"])
            restarted.request("select", id=key)
            # Corrupt only our disposable copy, after switching back to the intact original.
            broken = Path(revision["folder"]) / "character.glb"
            with broken.open("r+b") as stream:
                stream.truncate(11)
            failed = restarted.request("select", id=revision["id"], expected="error")
            self.assertIn("character.glb", failed["message"])
            self.assertEqual(restarted.request("state")["active"]["id"], key)
            restarted.request("forget", id=key, expected="error")
            self.assertEqual(restarted.request("state")["history"], state["history"])
            self.assertEqual(restarted.request("forget", id=key, confirm=True)["history"], [])
        self.assertEqual(Library(self.home).get()["id"], key)
        with (path/"portrait.png").open("ab") as handle:
            handle.write(b"corrupt")
        with worker("agent", self.home) as recovered:
            state = recovered.request("state")
            self.assertIsNone(state["active"])
            self.assertIn("portrait.png",state["warning"])
            self.assertEqual(len(state["library"]),2)
            recovered.request("ask",id=key,text="Show happiness",expected="error")

    def test_redirect_mid_render_then_encode_real_movie(self):
        original = self.create(name="Elu", prompt="A teal robotic glider with four arms, two legs and round ears.")
        self.assertEqual(original["spec"]["arms"], 4)
        self.assertTrue(original["spec"]["robot"])
        self.assertFalse(original["references"])
        key = original["id"]
        with worker("agent", self.home) as agent:
            agent.request("approve", id=key)
            agent.send("ask", id=key, text="Create a 30-second turntable video.")
            deadline = monotonic() + 75
            while True:
                event = agent.next(deadline - monotonic())
                self.assertEqual(event["event"], "progress", event)
                if event["who"] == "JAZMII":
                    break
            projects = self.home / "projects" / original["owner"]
            # Verify that rendering has really started before redirecting the active request.
            while not any(projects.rglob("frame-00000.png")):
                if monotonic() > deadline or not agent.lines.empty():
                    self.fail(f"No first frame before interruption. {agent.next(1)}")
                sleep(0.03)
            cancelled = list(projects.iterdir())
            agent.send("ask", id=key, text="Show anger")
            redirected = agent.request("ask", id=key, text="Show playfulness", redirect=True)
            self.assertEqual(redirected["emotion"], "playfulness")
            self.assertEqual([item["user"] for item in agent.request("state")["history"]], ["Show playfulness"])
            for folder in cancelled:
                self.assertFalse((folder / "result.json").exists())
                self.assertFalse((folder / "introduction.mp4").exists())
            movie = agent.request("ask", id=key, text='Create a 1-second video with a voice saying "Hi."')
            self.check_movie(movie)
        self.assertEqual(self.library.verify(self.library.get())["hashes"], original["hashes"])

    def check_movie(self, reply):
        self.assertTrue(reply["ok"], reply["text"])
        self.assertTrue({"introduction.mp4", "narration.wav"} <= set(reply["files"]))
        folder = Path(reply["folder"])
        self.assertTrue(folder.is_relative_to(self.home))
        report = json.loads((folder / "result.json").read_text(encoding="utf-8"))
        self.assertTrue(report["ok"])
        self.assertTrue({"video", "voice"} <= set(report["actions"]))
        movie = folder / "introduction.mp4"
        data = subprocess.check_output(
            ["ffprobe", "-v", "error", "-show_streams", "-of", "json", str(movie)],
            timeout=25, creationflags=FLAGS,
        )
        streams = {s["codec_type"]: s for s in json.loads(data)["streams"]}
        self.assertEqual(streams["video"]["codec_name"], "h264")
        self.assertGreaterEqual(int(streams["video"]["nb_frames"]), 24)
        self.assertEqual(streams["audio"]["codec_name"], "aac")
        self.assertAlmostEqual(float(streams["audio"]["duration"]), float(streams["video"]["duration"]), delta=.06)

    @unittest.skipUnless(os.environ.get("BEAN_FULL_TESTS") == "1", "Set BEAN_FULL_TESTS=1 for Qwen and SD")
    def test_live_inference_code_and_multitool_movie(self):
        draft = self.create(name="Nori", ai=True, concept=True, references=[str(PHOTO)],
                            prompt="An energetic winged cat with pointed ears, a gold scarf and two eyes.")
        self.assertIn("Qwen", draft["planner"], draft["checks"])
        self.assertTrue(draft["concept"])
        self.assertNotEqual(draft["hashes"]["concept.png"], draft["hashes"]["reference-init.png"])
        with Image.open(Path(draft["folder"]) / "concept.png") as image:
            self.assertEqual(image.size, (512, 512))
            self.assertGreater(max(ImageStat.Stat(image).stddev), 2)
        with worker("agent", self.home) as agent:
            key = draft["id"]
            agent.request("approve", id=key)
            code = agent.request("ask", id=key, timeout=420, text=(
                "Write a Python function square(x) returning x*x. Include two top-level assertions "
                "for square(2) == 4 and square(-3) == 9. No imports or prose."))
            self.assertTrue(code["ok"], code["text"])
            source = (Path(code["folder"]) / "function.py").read_text(encoding="utf-8")
            result = codecheck.check(source + "\nassert square(7) == 49\nassert square(0) == 0")
            self.assertTrue(result["ok"], result)
            self.assertGreaterEqual(result["passed"], 4)
            movie = agent.request("ask", id=key, timeout=360, text=(
                'Create a 3D model of yourself and a 1-second introduction video with voice saying "Hi."'))
            self.check_movie(movie)
            self.assertIn("character.glb", movie["files"])
            self.assertTrue({"RIISHE", "NIIKI", "GIFTZ", "JAZMII", "GANZII"} <= {who for who, _ in agent.steps})
        self.assertEqual(self.library.verify(self.library.get())["hashes"], draft["hashes"])


if __name__ == "__main__":
    unittest.main()
