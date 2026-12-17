"""Windows integration tests. Requires an actual graphics driver and FFmpeg."""
import json
from pathlib import Path
import tempfile
from threading import Event, Thread
import unittest

from PIL import Image

from bean.engines import Stopped, run
from bean.render import _validate_glb, assemble, movie
from bean.voice import synthesize


class RealRenderer(unittest.TestCase):
    def test_rig_and_portraits(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp)
            spec = {"color": "#9aa8ff", "ears": "pointed", "arms": 4, "wings": True,
                    "horns": True, "eye_count": 3, "seed": 301}
            stats = assemble(spec, path, Event())
            self.assertEqual(stats["joints"], 15)
            self.assertGreater(stats["vertices"], 3000)
            self.assertEqual(stats["morphs"], ["Frown", "Open"])
            self.assertEqual(stats["animations"], ["Idle"])
            for name in ("portrait.png", "side.png", "back.png"):
                with Image.open(path / name) as image:
                    self.assertEqual(image.getchannel("A").getextrema(), (0, 255))
            glb = path / "character.glb"
            glb.write_bytes(glb.read_bytes()[:-10])
            with self.assertRaises(ValueError):
                _validate_glb(glb, spec)

    def test_narrated_movie(self):
        with tempfile.TemporaryDirectory() as tmp:
            path, stop = Path(tmp), Event()
            speech = synthesize("Hello!", path / "voice.wav")
            output = movie({"ears":"round", "robot":True}, path, stop, seconds=1.5, speech=speech)
            video = json.loads(run(["ffprobe", "-v", "error", "-show_streams", "-of", "json", output], stop))
            streams = {s["codec_type"]: s for s in video["streams"]}
            self.assertEqual(streams["video"]["width"], 720)
            self.assertEqual(streams["audio"]["codec_name"], "aac")
            self.assertAlmostEqual(float(streams["video"]["duration"]),
                                   float(streams["audio"]["duration"]), delta=0.06)
            run(["ffmpeg", "-nostdin", "-v", "error", "-xerror", "-i", output, "-f", "null", "-"], stop)

    def test_cancel_after_first_frame(self):
        with tempfile.TemporaryDirectory() as tmp:
            path, stop, saw_frame = Path(tmp), Event(), Event()

            def interrupt():
                while not stop.wait(0.04):
                    if next(path.glob("*/frame-00000.png"), None):
                        saw_frame.set()
                        stop.set()

            watcher = Thread(target=interrupt, daemon=True)
            watcher.start()
            try:
                with self.assertRaises(Stopped):
                    movie({}, path, stop, seconds=4)
            finally:
                stop.set()
                watcher.join()
            self.assertTrue(saw_frame.is_set())
            self.assertEqual(list(path.iterdir()), [])

    def test_interrupted_export_leaves_no_assets(self):
        with tempfile.TemporaryDirectory() as tmp:
            path, stop = Path(tmp), Event()
            stop.set()
            with self.assertRaises(Stopped):
                assemble({}, path, stop)
            self.assertEqual(list(path.iterdir()), [])


if __name__ == "__main__":
    unittest.main()
