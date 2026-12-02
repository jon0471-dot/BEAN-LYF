"""Non-destructive checks for the pinned self-provisioning protocol."""
import importlib.util
from pathlib import Path
import unittest

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location('m523_ci_guest_provision', ROOT / 'tools/m523_ci_guest_provision.py')
provider = importlib.util.module_from_spec(spec)
spec.loader.exec_module(provider)


class GuestProvisionSafetyTests(unittest.TestCase):
    def test_official_image_checksum_must_match_unique_exact_entry(self):
        name = 'ubuntu-24.04-server-cloudimg-amd64.img'
        sha = provider.IMAGE_SHA256
        self.assertEqual(provider.checksum_entry(f'{sha}  {name}\n', name), sha)
        self.assertEqual(provider.checksum_entry(f'{sha} *{name}\n', name), sha)
        for payload in ('', f'{sha}  another.img\n', f'{sha}  {name}\n{sha}  {name}\n'):
            with self.assertRaises(ValueError):
                provider.checksum_entry(payload, name)

    def test_guest_script_pins_commit_and_checks_official_godot_sums(self):
        commit = 'a' * 40
        script = provider.guest_script(commit, 'b' * 64)
        self.assertIn(commit, script)
        self.assertNotIn('git clone', script)
        self.assertIn('SHA512-SUMS.txt', script)
        self.assertIn('sha512sum --check --strict', script)
        self.assertIn('sha256sum --check --strict', script)
        self.assertIn('Godot_4.7.2 --headless', script)
        self.assertNotIn('GH_TOKEN', script)
        with self.assertRaises(AssertionError):
            provider.guest_script('untrusted; command', 'b' * 64)


if __name__ == '__main__':
    unittest.main()
