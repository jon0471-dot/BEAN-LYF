"""Test runner diagnostics with simulated subprocess output, not an engine run."""
import contextlib
import importlib.util
import io
import pathlib
import subprocess
import unittest
from unittest.mock import patch

SCRIPT = pathlib.Path(__file__).resolve().parents[1] / 'run_checks.py'
spec = importlib.util.spec_from_file_location('bean_run_checks', SCRIPT)
runner = importlib.util.module_from_spec(spec)
spec.loader.exec_module(runner)


class RunnerTests(unittest.TestCase):
    def invoke(self, command, output='', error='', code=0):
        result = subprocess.CompletedProcess(command, code, stdout=output, stderr=error)
        with patch.object(runner.subprocess, 'run', return_value=result):
            with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
                return runner.run(command, {})

    def test_engine_error_fails_even_when_process_returns_zero(self):
        self.assertEqual(self.invoke(['godot', '--editor'], error='ERROR: broken import\n'), 1)

    def test_script_error_fails_even_when_process_returns_zero(self):
        self.assertEqual(self.invoke(['godot'], error='SCRIPT ERROR: parse failed\n'), 1)

    def test_expected_failure_only_is_excluded(self):
        command = ['godot', '--script', 'res://tests/foundation_checks.gd']
        expected = "ERROR: Could not create directory: 'test/not_a_directory/child'.\n"
        self.assertEqual(self.invoke(command, error=expected * 2), 0)
        self.assertEqual(self.invoke(command, error=expected), 1)
        self.assertEqual(self.invoke(command, error=expected * 3), 1)
        self.assertEqual(self.invoke(command, error=expected * 2 + 'ERROR: other failure\n'), 1)
        self.assertEqual(self.invoke(['godot'], error=expected), 1)

    def test_check_only_does_not_expect_runtime_diagnostics(self):
        self.assertEqual(self.invoke(['godot', '--check-only', '--script', 'res://tests/foundation_checks.gd']), 0)

    def test_timeout_preserves_partial_output(self):
        timeout = subprocess.TimeoutExpired(['godot'], 90, output=b'last phase\\n', stderr=b'partial error\\n')
        stdout = io.StringIO()
        stderr = io.StringIO()
        with patch.object(runner.subprocess, 'run', side_effect=timeout):
            with contextlib.redirect_stdout(stdout), contextlib.redirect_stderr(stderr):
                self.assertEqual(runner.run(['godot'], {}), 1)
        self.assertIn('last phase', stdout.getvalue())
        self.assertIn('partial error', stderr.getvalue())
        self.assertIn('timed out after 90 seconds', stderr.getvalue())

    def test_nonzero_exit_propagates(self):
        self.assertEqual(self.invoke(['godot'], code=7), 7)


if __name__ == '__main__':
    unittest.main()
