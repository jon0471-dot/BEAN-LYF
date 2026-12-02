"""Capability probe safety contract; no device is activated in these tests."""
import importlib.util
import io
from contextlib import redirect_stdout
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location('m523_ci_capabilities', ROOT / 'tools/m523_ci_capabilities.py')
probe = importlib.util.module_from_spec(spec)
spec.loader.exec_module(probe)


class CiCapabilitiesTests(unittest.TestCase):
    def test_read_only_inventory_never_invokes_device_commands(self):
        with (patch.object(probe, 'call', side_effect=AssertionError('ran a command')),
              patch.object(probe.shutil, 'which', return_value=None)):
            status = probe.inventory()
        self.assertEqual(status['guest_boot'], 'UNTESTED')
        self.assertEqual(status['loop_dm_flakey'], 'UNTESTED')

    def test_activation_rejects_non_actions_environment_before_creating_image(self):
        with tempfile.TemporaryDirectory() as root:
            with patch.dict(probe.os.environ, {'GITHUB_ACTIONS': ''}, clear=True):
                with self.assertRaises(RuntimeError):
                    probe.activate_disposable_loop(Path(root))
            self.assertFalse(list(Path(root).iterdir()))

    def test_command_line_inventory_leaves_storage_unmodified(self):
        with (patch.object(probe, 'inventory', return_value={'loop_dm_flakey': 'UNTESTED'}),
              patch.object(sys, 'argv', ['m523_ci_capabilities.py']), redirect_stdout(io.StringIO())):
            self.assertEqual(probe.main(), 0)


if __name__ == '__main__':
    unittest.main()
