"""Run the native Godot UI and both private workers without using the user's library."""
import os
from pathlib import Path
import subprocess
import tempfile
import unittest

from bean.engines import ROOT
from bean.export import verify_bundle


class NativeUI(unittest.TestCase):
    def test_studio_companion(self):
        scratch = ROOT / ".scratch"
        scratch.mkdir(exist_ok=True)
        with tempfile.TemporaryDirectory(dir=scratch) as temp:
            root = Path(temp)
            engine = ROOT / ".tools/Godot_v4.7.2-stable_win64_console.exe"
            settings = dict(os.environ, BEAN_HOME=str(root / "home"), APPDATA=str(root / "profile"),
                            BEAN_UI_EXPORT=str(root))
            settings.pop("BEAN_UI_CHECK", None)
            result = subprocess.run([engine,"--path",ROOT/"godot","--script","res://ui_test.gd",
                                     "--position","-32000,-32000","--audio-driver","Dummy",
                                     "--log-file",root/"godot.log"],env=settings,stdin=subprocess.DEVNULL,
                                    timeout=150,capture_output=True,creationflags=subprocess.CREATE_NO_WINDOW)
            log = (result.stdout+result.stderr).decode("utf-8", "replace")
            self.assertEqual(result.returncode,0,log)
            self.assertNotIn("SCRIPT ERROR",log)
            self.assertIn("PASS: Revision isolation", log)
            folders = list(root.glob("BEAN-LYF-*"))
            self.assertEqual(len(folders),1)
            manifest = verify_bundle(folders[0])
            self.assertIn("project/sound.wav",manifest["hashes"])
            self.assertFalse(manifest["includes_references"])
