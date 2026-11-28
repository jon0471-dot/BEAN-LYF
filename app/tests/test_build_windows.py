"""Unit checks for the export wrapper; these do not perform a Windows export."""
import contextlib
import importlib.util
import io
import pathlib
import tempfile
import unittest
from unittest.mock import patch

SCRIPT = pathlib.Path(__file__).resolve().parents[1] / 'build_windows.py'
spec = importlib.util.spec_from_file_location('bean_build_windows', SCRIPT)
build = importlib.util.module_from_spec(spec)
spec.loader.exec_module(build)


class ExportWrapperTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = pathlib.Path(self.temp.name)
        self.engine = self.root / 'godot'
        self.engine.write_text('not a real engine')
        self.output = self.root / 'export'
        self.output.mkdir()

    def invoke(self):
        with patch('sys.argv', ['build_windows.py', str(self.engine), str(self.output)]):
            with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
                return build.main()

    def test_refuses_nonempty_directory_without_running_engine(self):
        existing = self.output / 'keep.txt'
        existing.write_text('user data')
        with patch.object(build.subprocess, 'run') as run:
            with self.assertRaises(SystemExit) as exit_info:
                self.invoke()
        self.assertEqual(exit_info.exception.code, 2)
        run.assert_not_called()
        self.assertEqual(existing.read_text(), 'user data')

    def test_refuses_custom_build(self):
        result = build.subprocess.CompletedProcess([], 0, stdout='4.7.2.stable.custom_build.test\n', stderr='')
        with patch.object(build.subprocess, 'run', return_value=result) as run:
            self.assertEqual(self.invoke(), 2)
        self.assertEqual(run.call_count, 1)

    def test_reports_engine_launch_error(self):
        with patch.object(build.subprocess, 'run', side_effect=OSError('not executable')):
            self.assertEqual(self.invoke(), 1)

    def test_reports_failed_export(self):
        official = build.subprocess.CompletedProcess([], 0, stdout='4.7.2.stable.official.test\n', stderr='')
        failed = build.subprocess.CompletedProcess([], 7)
        with patch.object(build.subprocess, 'run', side_effect=[official, failed]):
            self.assertEqual(self.invoke(), 7)

    def test_success_exit_without_artifact_fails(self):
        official = build.subprocess.CompletedProcess([], 0, stdout='4.7.2.stable.official.test\n', stderr='')
        with patch.object(build.subprocess, 'run', side_effect=[official, build.subprocess.CompletedProcess([], 0)]):
            self.assertEqual(self.invoke(), 1)

    def test_hashes_simulated_artifact(self):
        def fake_run(command, **kwargs):
            if '--version' in command:
                return build.subprocess.CompletedProcess(command, 0, stdout='4.7.2.stable.official.test\n', stderr='')
            pathlib.Path(command[-1]).write_bytes(b'test artifact')
            return build.subprocess.CompletedProcess(command, 0)
        with patch.object(build.subprocess, 'run', side_effect=fake_run):
            self.assertEqual(self.invoke(), 0)
        self.assertEqual((self.output / 'BEAN-LYF.exe').read_bytes(), b'test artifact')


if __name__ == '__main__':
    unittest.main()
