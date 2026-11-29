"""Tests for tools/verify_backup.py (copy-fidelity verification only)."""
import pathlib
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

    def test_missing_directory_fails(self):
        result = self.run_tool("/nonexistent-bean-lyf-backup")
        self.assertEqual(result.returncode, 1)


if __name__ == "__main__":
    unittest.main()
