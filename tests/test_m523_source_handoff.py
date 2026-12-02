"""Credential-free private checkout handoff; no VM claim is made by these tests."""
import hashlib
import importlib.util
import io
import json
import os
from pathlib import Path
import subprocess
import tarfile
import tempfile
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]

def load(name):
    spec = importlib.util.spec_from_file_location(name, ROOT / 'tools' / (name + '.py'))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module

import sys
sys.path.insert(0, str(ROOT / 'tools'))
handoff = load('m523_source_handoff')
provider = load('m523_ci_guest_provision')
vm = load('m523_vm_crash')

class SourceHandoffTests(unittest.TestCase):
    def test_archive_exact_head_only_tracked_no_git_or_secret(self):
        head = subprocess.check_output(['git', '-C', str(ROOT), 'rev-parse', 'HEAD'], text=True).strip()
        with tempfile.TemporaryDirectory() as temp:
            archive = Path(temp) / 'source.tar.gz'
            sha = handoff.create(ROOT, head, archive)
            self.assertEqual(sha, handoff.sha256(archive))
            if os.name != 'nt':  # Windows exposes ACLs, not POSIX mode bits.
                self.assertEqual(archive.stat().st_mode & 0o777, 0o600)
            with tarfile.open(archive, 'r:gz') as tar:
                paths = set(tar.getnames())
                self.assertIn('BEAN-LYF/app/project.godot', paths)
                self.assertFalse(any('.git' in name.split('/') for name in paths))
                self.assertFalse(any('credential' in name.lower() for name in paths))
            with self.assertRaises(ValueError):
                handoff.create(ROOT, '0' * 40, Path(temp) / 'wrong.tar.gz')
            with self.assertRaises(ValueError):
                handoff.validate(archive, '0' * 64)
            with archive.open('ab') as f:
                f.write(b'corrupt')
            with self.assertRaises(ValueError):
                handoff.validate(archive, sha)

    def test_incomplete_and_unsafe_archives_rejected(self):
        with tempfile.TemporaryDirectory() as temp:
            archive = Path(temp) / 'partial.tar.gz'
            with tarfile.open(archive, 'w:gz') as tar:
                data = b'source'
                entry = tarfile.TarInfo('BEAN-LYF/pyproject.toml')
                entry.size = len(data)
                tar.addfile(entry, io.BytesIO(data))
            with self.assertRaises(ValueError):
                handoff.validate(archive, handoff.sha256(archive))

    def test_guest_manifest_and_script_do_not_require_network_credentials(self):
        commit, sha = 'a' * 40, 'b' * 64
        script = provider.guest_script(commit, sha)
        self.assertIn('sha256sum --check --strict', script)
        self.assertIn('tar -xzf /var/lib/bean-source.tar.gz', script)
        self.assertNotIn('git clone', script)
        self.assertNotIn('github.com/jon0471-dot', script)
        self.assertNotIn('Authorization:', script)
        self.assertTrue(vm.source_manifest_matches(json.dumps({'commit': commit, 'source_sha256': sha}), commit, sha))
        for other in ('0'*40, '0'*64):
            self.assertFalse(vm.source_manifest_matches(json.dumps({'commit': other, 'source_sha256': sha}), commit, sha) if len(other)==40 else vm.source_manifest_matches(json.dumps({'commit': commit, 'source_sha256': other}), commit, sha))
        self.assertFalse(vm.source_manifest_matches('not json', commit, sha))
        controller = (ROOT / 'tools/m523_vm_crash.py').read_text()
        self.assertIn('StrictHostKeyChecking=yes', controller)
        self.assertNotIn('rev-parse HEAD', controller)
        workflow = (ROOT / '.github/workflows/riishe-windows-verify.yml').read_text()
        guest = workflow.split('  m523-disposable-guest:', 1)[1]
        self.assertIn('persist-credentials: false', guest)
        self.assertIn('rm -f -- "$RUNNER_TEMP/bean-lyf-source.tar.gz"', guest)
        self.assertIn('--source-sha256 "$source_sha"', guest)

if __name__ == '__main__':
    unittest.main()
