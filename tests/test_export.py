"""Real creator, project, library and filesystem integrations for the portable bundle."""

import json
import os
from pathlib import Path
import subprocess
import tempfile
from threading import Event
import unittest

from bean.engines import Stopped
from bean.export import export_bundle, verify_bundle
from bean.storage import Library, digest, new_id
from tests.test_pipeline import FLAGS, PHOTO, ROOT, worker


class ExportIntegration(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        scratch = ROOT / ".scratch"
        scratch.mkdir(exist_ok=True)
        temp = tempfile.TemporaryDirectory(dir=scratch, prefix="export-test-")
        cls.addClassCleanup(temp.cleanup)
        cls.base = Path(temp.name)
        cls.home = cls.base / "library"
        cls.lib = Library(cls.home)
        cls.prompt = "A sleepy, winged animal with a secret project name Stardrop-754."
        with worker("creator", cls.home) as creator:
            draft = creator.request("create", name="Lulu", prompt=cls.prompt, references=[str(PHOTO)],
                                    ai=False, concept=False)["draft"]
            cls.key = draft["id"]
            cls.unapproved = creator.request("create", parent=cls.key, prompt="Use a deep voice.", scope="voice",
                                             ai=False, concept=False)["draft"]["id"]
        with worker("agent", cls.home) as agent:
            agent.request("approve", id=cls.key)
            agent.request("ask", id=cls.key, text="Show curiosity")
            sound = agent.request("ask", id=cls.key, text="Create a chime.")
            cls.project = Path(sound["folder"])
        cls.original = cls.lib.verify(cls.lib.get())

    def setUp(self):
        self.destination = self.base / new_id()[:8]
        self.destination.mkdir()

    def export(self, **kwargs):
        return export_bundle(self.lib, self.key, str(self.destination), **kwargs)

    def test_worker_bundle_privacy_hashes_and_no_overwrite(self):
        with worker("agent", self.home) as agent:
            result = agent.request("export", id=self.key, destination=str(self.destination), project=self.project.name)
        first = Path(result["folder"])
        self.assertEqual(first.parent, self.destination)
        manifest = verify_bundle(first)
        self.assertEqual(set(result["files"]), set(manifest["hashes"]) | {"manifest.json"})
        self.assertIn("project/sound.wav", result["files"])
        self.assertEqual(digest(first / "project/sound.wav"), digest(self.project / "sound.wav"))
        for name, checksum in manifest["hashes"].items():
            self.assertEqual(digest(first / name), checksum)
            self.assertNotIn("reference", name)
        summary = (first / "identity/identity.json").read_text(encoding="utf-8")
        data = json.loads(summary)
        self.assertEqual(data["spec"], self.original["spec"])
        self.assertEqual(data["voice"]["variant"], self.original["voice"]["variant"])
        for name in ("description", "edits", "references", "owner", "history", "folder", "checks"):
            self.assertNotIn(name, data)
        text = summary + (first / "manifest.json").read_text(encoding="utf-8")
        for secret in ("Stardrop-754", "Show curiosity", self.home.name + "\\", str(self.home), str(PHOTO)):
            self.assertNotIn(secret, text)
        second = Path(self.export()["folder"])
        self.assertNotEqual(first, second)
        self.assertEqual(verify_bundle(first), manifest)
        self.assertFalse((second / "project").exists())
        with (second / "identity/voice.wav").open("ab") as audio:
            audio.write(b"changed")
        with self.assertRaisesRegex(ValueError, "integrity"):
            verify_bundle(second)

    def test_explicit_private_material(self):
        result = self.export(include_references=True)
        folder = Path(result["folder"])
        metadata = json.loads((folder / "identity/identity.json").read_text(encoding="utf-8"))
        self.assertEqual(metadata["description"], self.prompt)
        self.assertEqual(metadata["references"], ["references/reference-01.png"])
        self.assertEqual(digest(folder / metadata["references"][0]), digest(PHOTO))
        self.assertFalse(any("reference-init" in name for name in result["files"]))
        self.assertTrue(verify_bundle(folder)["includes_references"])
        self.assertNotIn("history", metadata)

    def test_unapproved_nonlocal_unsafe_and_interrupted_exports(self):
        with self.assertRaisesRegex(ValueError, "Approve"):
            export_bundle(self.lib, self.unapproved, str(self.destination))
        for value in (r"\\example.invalid\shared", r"\\?\C:\temp", "relative", str(self.home),
                      str(self.destination / ".." / self.destination.name), str(self.base / "missing")):
            with self.subTest(destination=value), self.assertRaises(ValueError):
                export_bundle(self.lib, self.key, value)
        for project in ("../" + self.project.name, str(self.project), "missing", new_id()):
            with self.subTest(project=project), self.assertRaises(ValueError):
                self.export(project=project)
        with self.assertRaises(ValueError):
            self.export(include_references="false")
        cancelled = Event()
        cancelled.set()
        with self.assertRaises(Stopped):
            self.export(stop=cancelled)
        self.assertEqual(list(self.destination.iterdir()), [])

    def test_bad_project_reports_and_corruption_leave_no_output(self):
        report_path = self.project / "result.json"
        baseline = report_path.read_bytes()
        sound = self.project / "sound.wav"
        original_wav = sound.read_bytes()
        try:
            for update in ({"ok": False}, {"owner": new_id()}, {"identity_id": new_id()},
                           {"files": ["../private.txt"]}, {"files": ["unrecognized.exe"]},
                           {"hashes": {"sound.wav": None}}):
                with self.subTest(case=update), self.assertRaises(ValueError):
                    report_path.write_text(json.dumps(dict(json.loads(baseline), **update)), encoding="utf-8")
                    self.export(project=self.project.name)
            report_path.write_bytes(baseline)
            with sound.open("ab") as audio:
                audio.write(b"corrupt")
            with self.assertRaisesRegex(ValueError, "integrity"):
                self.export(project=self.project.name)
        finally:
            report_path.write_bytes(baseline)
            sound.write_bytes(original_wav)
        self.assertEqual(list(self.destination.iterdir()), [])

    def test_hardlinked_asset_is_denied(self):
        linked = self.base / "linked.wav"
        try:
            os.link(self.project / "sound.wav", linked)
        except PermissionError:
            self.skipTest("Host prohibits creating the disposable hard link.")
        try:
            with self.assertRaisesRegex(ValueError, "unlinked"):
                self.export(project=self.project.name)
        finally:
            linked.unlink()

    def test_linked_destination_is_denied(self):
        alias = self.base / "alias"
        if os.name == "nt":
            attempt = subprocess.run(
                ["powershell.exe", "-NoProfile", "-NonInteractive", "-Command",
                 "New-Item -ErrorAction Stop -ItemType Junction -Path $env:BEAN_LINK -Target $env:BEAN_TARGET | Out-Null"],
                env=dict(os.environ, BEAN_LINK=str(alias), BEAN_TARGET=str(self.destination)),
                capture_output=True, timeout=20, creationflags=FLAGS,
            )
            if attempt.returncode and any(s in attempt.stderr.lower() for s in (b"denied", b"privilege", b"unauthorized")):
                self.skipTest("Host prohibits creating the disposable junction.")
            self.assertEqual(attempt.returncode, 0, attempt.stderr)
        else:
            alias.symlink_to(self.destination, target_is_directory=True)
        self.assertTrue(alias.is_dir())
        with self.assertRaisesRegex(ValueError, "reparse"):
            export_bundle(self.lib, self.key, str(alias))
        self.assertEqual(list(self.destination.iterdir()), [])

    @unittest.skipUnless(os.environ.get("BEAN_FULL_TESTS") == "1", "Requires local GIFTZ model inference")
    def test_generated_python_is_exported_only_as_plain_text(self):
        with worker("agent", self.home) as agent:
            result = agent.request("ask", id=self.key, timeout=420, text=(
                "Write a Python function square(x) returning x*x. Include two top-level assertions "
                "for square(2) == 4 and square(-3) == 9. No imports or prose."))
        self.assertTrue(result["ok"], result["text"])
        project = Path(result["folder"])
        bundle = self.export(project=project.name)
        self.assertFalse(any(name.endswith(".py") for name in bundle["files"]))
        self.assertEqual(digest(project / "function.py"), digest(Path(bundle["folder"]) / "project/function.py.txt"))

    @unittest.skipUnless(os.environ.get("BEAN_FULL_TESTS") == "1", "Requires local website copy generation")
    def test_generated_html_is_exported_only_as_plain_text(self):
        with worker("agent", self.home) as agent:
            result = agent.request("ask", id=self.key, timeout=240, text="Build a website about growing kitchen herbs.")
        self.assertTrue(result["ok"], result["text"])
        project = Path(result["folder"])
        bundle = self.export(project=project.name)
        self.assertFalse(any(name.endswith(".html") for name in bundle["files"]))
        self.assertEqual(digest(project / "index.html"), digest(Path(bundle["folder"]) / "project/index.html.txt"))

    @unittest.skipUnless(os.environ.get("BEAN_FULL_TESTS") == "1", "Requires local freeform model inference")
    def test_generated_parts_keep_rig_units(self):
        with worker("creator", self.home) as creator:
            draft = creator.request("create", parent=self.key, scope="traits", ai=True, concept=False,
                                    freeform=True, prompt="Add a small gold cylindrical hat on top of the head.",
                                    timeout=420)["draft"]
        self.assertTrue(draft["spec"].get("parts"), draft["checks"])
        self.lib.select(draft["id"], approve=True)
        try:
            bundle = export_bundle(self.lib, draft["id"], str(self.destination))
            path = Path(bundle["folder"]) / "identity/identity.json"
            self.assertEqual(json.loads(path.read_text(encoding="utf-8"))["spec"]["parts"], draft["spec"]["parts"])
        finally:
            self.lib.select(self.key)


if __name__ == "__main__":
    unittest.main()
