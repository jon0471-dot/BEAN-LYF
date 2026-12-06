"""Tests for tools/verify_backup.py (copy-fidelity verification only)."""
import pathlib
from unittest import mock

from tools import verify_backup
import subprocess
import sys
import tempfile
import unittest

TOOL = pathlib.Path(__file__).resolve().parent.parent / "tools" / "verify_backup.py"


class VerifyBackupTests(unittest.TestCase):
    def run_tool(self, *args):
        return subprocess.run(
            [sys.executable, str(TOOL), *args],
            capture_output=True, text=True, check=False,
        )

    def test_write_and_verify_round_trip(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = pathlib.Path(tmp)
            (root / "a.txt").write_text("hello", encoding="utf-8")
            (root / "sub").mkdir()
            (root / "sub" / "b.txt").write_text("world", encoding="utf-8")
            result = self.run_tool(str(root))
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertTrue((root / "SHA256SUMS.txt").is_file())
            result = self.run_tool(str(root), "--manifest", str(root / "SHA256SUMS.txt"))
            self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
            self.assertIn("VERIFIED", result.stdout)

    def test_tampered_file_fails(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = pathlib.Path(tmp)
            (root / "a.txt").write_text("hello", encoding="utf-8")
            self.assertEqual(self.run_tool(str(root)).returncode, 0)
            (root / "a.txt").write_text("tampered", encoding="utf-8")
            result = self.run_tool(str(root), "--manifest", str(root / "SHA256SUMS.txt"))
            self.assertEqual(result.returncode, 1)
            self.assertIn("MISMATCH", result.stdout)

    def test_missing_file_fails(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = pathlib.Path(tmp)
            (root / "a.txt").write_text("hello", encoding="utf-8")
            (root / "b.txt").write_text("world", encoding="utf-8")
            self.assertEqual(self.run_tool(str(root)).returncode, 0)
            (root / "b.txt").unlink()
            result = self.run_tool(str(root), "--manifest", str(root / "SHA256SUMS.txt"))
            self.assertEqual(result.returncode, 1)
            self.assertIn("MISSING", result.stdout)

    def test_extra_file_and_nested_manifest_name_fail_exact_set(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = pathlib.Path(tmp)
            (root / "a.txt").write_text("hello", encoding="utf-8")
            self.assertEqual(self.run_tool(str(root)).returncode, 0)
            (root / "extra.txt").write_text("unlisted", encoding="utf-8")
            result = self.run_tool(str(root), "--manifest", str(root / "SHA256SUMS.txt"))
            self.assertEqual(result.returncode, 1)
            self.assertIn("EXTRA", result.stdout)
            (root / "extra.txt").unlink()
            (root / "nested").mkdir()
            (root / "nested" / "SHA256SUMS.txt").write_text("not root manifest")
            result = self.run_tool(str(root), "--manifest", str(root / "SHA256SUMS.txt"))
            self.assertEqual(result.returncode, 1)
            self.assertIn("nested/SHA256SUMS.txt", result.stdout)

    def test_interrupted_manifest_temp_blocks_publication_without_overwrite(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = pathlib.Path(tmp)
            (root / "a.txt").write_text("hello")
            evidence = root / ".SHA256SUMS.txt.pending-interrupted"
            evidence.write_text("incomplete")
            self.assertEqual(self.run_tool(str(root)).returncode, 1)
            self.assertEqual(evidence.read_text(), "incomplete")
            self.assertFalse((root / "SHA256SUMS.txt").exists())
            evidence.unlink()
            self.assertEqual(self.run_tool(str(root)).returncode, 0)
            original = (root / "SHA256SUMS.txt").read_bytes()
            self.assertEqual(self.run_tool(str(root)).returncode, 1)
            self.assertEqual((root / "SHA256SUMS.txt").read_bytes(), original)

    def test_file_sync_and_publication_faults_preserve_incomplete_manifest(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = pathlib.Path(tmp)
            (root / "a.txt").write_text("hello")
            for target in ("os.fsync", "os.link"):
                with self.subTest(target=target), mock.patch("sys.argv", ["verify_backup", str(root)]), \
                        mock.patch("tools.verify_backup." + target, side_effect=OSError("injected fault")):
                    self.assertEqual(verify_backup.main(), 1)
                self.assertFalse((root / "SHA256SUMS.txt").exists())
                pending = list(root.glob(".SHA256SUMS.txt.pending-*"))
                self.assertEqual(len(pending), 1)
                self.assertEqual(self.run_tool(str(root)).returncode, 1)
                pending[0].unlink()  # explicit cleanup of disposable test evidence only
            self.assertEqual(self.run_tool(str(root)).returncode, 0)

    def test_directory_sync_fault_does_not_claim_completed_backup(self):
        if verify_backup.os.name == "nt":
            self.skipTest("Windows directory synchronization is not implemented")
        with tempfile.TemporaryDirectory() as tmp:
            root = pathlib.Path(tmp)
            (root / "a.txt").write_text("hello")
            real_sync = verify_backup.os.fsync
            calls = 0
            def fail_second(fd):
                nonlocal calls
                calls += 1
                if calls == 2:
                    raise OSError("injected directory sync fault")
                return real_sync(fd)
            with mock.patch("sys.argv", ["verify_backup", str(root)]), \
                    mock.patch("tools.verify_backup.os.fsync", side_effect=fail_second):
                self.assertEqual(verify_backup.main(), 1)
            self.assertTrue((root / "SHA256SUMS.txt").exists())
            self.assertEqual(len(list(root.glob(".SHA256SUMS.txt.pending-*"))), 1)
            self.assertEqual(self.run_tool(str(root), "--manifest", str(root / "SHA256SUMS.txt")).returncode, 1)

    def test_missing_directory_fails(self):
        result = self.run_tool("/nonexistent-bean-lyf-backup")
        self.assertEqual(result.returncode, 1)


if __name__ == "__main__":
    unittest.main()
