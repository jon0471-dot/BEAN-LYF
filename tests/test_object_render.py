"""Exercise real object assemblies independently of the character rig."""
import json
from pathlib import Path
import struct
import tempfile
from threading import Event
import unittest

from PIL import Image

from bean.engines import run
from bean.render import _validate_glb, assemble, movie


LANTERN = {
    "object_only": True,
    "parts": [
        {"name": "Foot", "shape": "cylinder", "parent": "Head",
         "position": [0, -0.70, 0], "size": [1.12, 0.16, 1.12], "color": "#293f52"},
        {"name": "Glass", "shape": "capsule", "parent": "Spine",
         "position": [0, -0.12, 0], "size": [0.82, 1.30, 0.82], "color": "#ffc15d"},
        {"name": "Stud", "shape": "cylinder", "mirror": True,
         "position": [0.42, -0.10, 0], "size": [0.08, 1.1, 0.08], "color": "#293f52"},
        {"name": "Roof", "shape": "cone",
         "position": [0, 0.65, 0], "size": [1.32, 0.55, 1.32], "color": "#008676"},
        {"name": "Handle", "shape": "torus", "rotation": [90, 0, 0],
         "position": [0, 1.01, 0], "size": [0.44, 0.08, 0.44], "color": "#293f52"},
    ]
}


class ObjectRender(unittest.TestCase):
    def test_lantern_has_no_actor_and_rotates(self):
        with tempfile.TemporaryDirectory() as tmp:
            folder, cancel = Path(tmp), Event()
            info = assemble(LANTERN, folder, cancel)
            self.assertEqual((info["joints"], info["morphs"], info["animations"]), (0, [], []))
            path = folder / "character.glb"
            data = path.read_bytes()
            scene = json.loads(data[20:20 + struct.unpack_from("<I", data, 12)[0]])
            self.assertEqual(len(scene["nodes"]), 7)
            self.assertFalse({"animations", "skins"}.intersection(scene))
            children = {n["name"]: n for n in scene["nodes"] if "mesh" in n}
            self.assertEqual(len(children), 6)
            self.assertNotIn("Skull", children)
            # Centering must preserve the distance between parts on opposing Y sides.
            self.assertAlmostEqual(children["Part03_Roof"]["translation"][1] -
                                   children["Part00_Foot"]["translation"][1], 1.35, places=5)
            self.assertAlmostEqual(children["Part02_Stud"]["translation"][0],
                                   -children["Part02_Stud_Mirror"]["translation"][0], places=5)
            with self.assertRaises(ValueError):
                _validate_glb(path, {})
            for name in info["views"]:
                with Image.open(folder / name) as im:
                    x1, y1, x2, y2 = im.getchannel("A").getbbox()
                    self.assertAlmostEqual((x1 + x2) / 2, 512, delta=4)
                    self.assertGreater(y1, 20)
                    self.assertLess(y2, 1004)
            clip = movie(LANTERN, folder, cancel, seconds=1)
            details = json.loads(run(["ffprobe", "-v", "error", "-show_streams", "-of", "json", clip], cancel))
            self.assertEqual(int(details["streams"][0]["nb_frames"]), 24)
            run(["ffmpeg", "-nostdin", "-v", "error", "-xerror", "-i", clip, "-f", "null", "-"], cancel)

    def test_one_low_profile_primitive(self):
        with tempfile.TemporaryDirectory() as tmp:
            spec = {"object_only": True, "parts": [
                {"name": "Platter", "shape": "cylinder", "position": [1.3, -1.7, 0.3],
                 "size": [2.3, 0.05, 2.3], "color": "#000000"}
            ]}
            info = assemble(spec, Path(tmp), Event())
            self.assertEqual((info["joints"], info["meshes"]), (0, 1))

    def test_empty_and_unsupported_objects_do_not_fall_back_to_a_character(self):
        with tempfile.TemporaryDirectory() as tmp:
            for parts in ([], [{"shape": "script", "size": [1, 1, 1], "position": [0, 0, 0]}]):
                with self.assertRaises((ValueError, RuntimeError)):
                    assemble({"object_only": True, "parts": parts}, Path(tmp), Event())
                self.assertEqual(list(Path(tmp).iterdir()), [])


if __name__ == "__main__":
    unittest.main()
