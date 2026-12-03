"""Safety/preflight checks only; these are not guest crash or power tests."""
import importlib.util
import io
import json
from contextlib import redirect_stderr, redirect_stdout
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location('m523_vm_crash', ROOT / 'tools/m523_vm_crash.py')
vm = importlib.util.module_from_spec(spec)
spec.loader.exec_module(vm)


class VmHarnessSafetyTests(unittest.TestCase):
    def test_preflight_reports_host_controls_without_using_them(self):
        report = vm.preflight()
        self.assertIn('vm_capable', report)
        self.assertIn('/dev/kvm', report['devices'])
        self.assertFalse(report['physical_power_loss_control_provided'])
        self.assertFalse(report['vm_guest_image_provided'])

    def test_vm_run_without_ack_is_rejected_before_launch(self):
        with patch.object(sys, 'argv', ['m523_vm_crash.py', 'vm-run']), redirect_stderr(io.StringIO()):
            with self.assertRaises(SystemExit) as error:
                vm.main()
        self.assertEqual(error.exception.code, 2)

    def test_guest_command_is_explicit_and_shell_quoted(self):
        command = vm.guest_command('/guest/repo with spaces', 'hold', 'typed_archive',
                                   '/var/tmp/m523_vm_typed_archive', '/guest/Godot binary')
        self.assertIn("'/guest/repo with spaces'", command)
        self.assertIn("'/guest/Godot binary'", command)
        self.assertIn('tests/m523_vm_guest.py hold --checkpoint typed_archive', command)

    def test_forensic_only_cannot_be_used_without_read_only_intent_mode(self):
        with patch.object(sys, 'argv', ['m523_vm_crash.py', 'vm-run', '--forensic-only']), redirect_stderr(io.StringIO()):
            with self.assertRaises(SystemExit) as error:
                vm.main()
        self.assertEqual(error.exception.code, 2)

    def test_preflight_cli_is_non_destructive(self):
        with patch.object(sys, 'argv', ['m523_vm_crash.py', 'preflight']), redirect_stdout(io.StringIO()) as output:
            self.assertEqual(vm.main(), 0)
        self.assertIn('storage_fault_capable', json.loads(output.getvalue()))


if __name__ == '__main__':
    unittest.main()
