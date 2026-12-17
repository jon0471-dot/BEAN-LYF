"""Real still-image and video reference integration tests."""
import hashlib
import json
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

from PIL import Image, ImageDraw

from bean.references import analyze

# Chelsea by Stefan van der Walt, CC0. See docs/references.md for provenance.
PHOTO = Path(__file__).parent / "fixtures" / "chelsea.png"


class ReferencesTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)

    def test_real_photo(self):
        original = PHOTO.read_bytes()
        self.assertEqual(hashlib.sha256(original).hexdigest(),
                         "596aa1e7cb875eb79f437e310381d26b338a81c2da23439704a73c4651e8c4bb")
        result = analyze([PHOTO], self.root)
        self.assertTrue(json.dumps(result))
        self.assertNotIn("speed", result)
        self.assertNotEqual(result["color"], result["accent"])
        red, green, blue = bytes.fromhex(result["color"][1:])
        self.assertGreater(red, green)
        self.assertGreater(green, blue)
        with Image.open(result["init_image"]) as normalized:
            self.assertEqual(normalized.size, (512, 512))
            self.assertEqual(normalized.mode, "RGB")
            self.assertEqual(normalized.getpixel((100, 0)), normalized.getpixel((100, 511)))
        self.assertEqual(PHOTO.read_bytes(), original)

    def test_multiple_unequal_views_ignore_flat_background_and_transparency(self):
        paths = []
        for size, color, bg in [(100, "#c04024", "white"), (360, "#1760ba", (0, 0, 0, 0))]:
            path = self.root / f"view-{size}.png"
            img = Image.new("RGBA", (size, size), bg)
            ImageDraw.Draw(img).ellipse((size//3, size//3, 2*size//3, 2*size//3), fill=color)
            img.save(path)
            paths.append(path)
        result = analyze(paths, self.root)
        self.assertEqual({result["color"], result["accent"]}, {"#c04024", "#1760ba"})
        with Image.open(result["init_image"]) as normalized:
            self.assertEqual(normalized.getpixel((256, 256)), (192, 64, 36))

    def test_bad_media(self):
        broken = self.root / "broken.png"
        broken.write_bytes(b"<script>invalid</script>")
        with self.assertRaises(ValueError):
            analyze([broken], self.root)
        transparent = self.root / "transparent.png"
        Image.new("RGBA", (16, 16)).save(transparent)
        with self.assertRaisesRegex(ValueError, "transparent"):
            analyze([transparent], self.root)
        self.assertEqual(analyze([], self.root), {"observations": []})

    @unittest.skipUnless(shutil.which("ffmpeg"), "requires FFmpeg")
    def test_motion_from_actual_encoded_video(self):
        speeds = []
        for name, source in [("still", "color=c=red:r=12:s=192x108"),
                             ("moving", "testsrc2=r=12:s=192x108")]:
            path = self.root / f"{name}.mp4"
            subprocess.run(["ffmpeg", "-v", "error", "-nostdin", "-f", "lavfi", "-i", source,
                            "-t", "2", "-c:v", "mpeg4", str(path)], check=True, timeout=20)
            result = analyze([path], self.root)
            self.assertNotIn("init_image", result)
            self.assertTrue(0.65 <= result["speed"] <= 1.3)
            speeds.append(result["speed"])
        self.assertGreater(speeds[1], speeds[0])
        self.assertEqual(analyze([path, PHOTO], self.root)["color"],
                         analyze([PHOTO], self.root)["color"])
