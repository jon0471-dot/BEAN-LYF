"""Deterministic draft publication boundaries, not whole-OS or power cuts."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

from tools.m523_durable_intent import RepairRequired, publish_draft

DRAFT = 'b9131b19-5e2b-4b90-82b8-54ca314c61fa'
BLUEPRINT = 'aec1b29f-b2b0-480e-bf67-93c3f124dc5b'
TOKEN = '24bb8c51-056f-4a49-b315-83296a53cc44'


def snapshot(revision=1):
    return json.dumps({'schema': 1, 'draft_id': DRAFT, 'revision': revision,
                       'prompt': 'MIRA aquatic', 'blueprint': {'id': BLUEPRINT},
                       'history': [] if revision == 1 else [
                           {'revision': 1, 'blueprint': {'id': BLUEPRINT}, 'at_unix': 100}],
                       'base_creature_revision': -1, 'approved_creature_id': ''}).encode()


class DraftPublicationTests(unittest.TestCase):
    def paths(self, root, revision=1):
        folder = Path(root) / DRAFT
        folder.mkdir(exist_ok=True)
        dest = folder / f'draft_{revision:020d}.json'
        return dest, Path(str(dest) + '.tmp.' + TOKEN)

    def test_publication_and_exact_reopen_cli(self):
        with tempfile.TemporaryDirectory() as root:
            dest, temp = self.paths(root)
            content = snapshot()
            temp.write_bytes(content)
            tool = Path(__file__).resolve().parents[1] / 'tools/m523_durable_intent.py'
            completed = subprocess.run([sys.executable, str(tool), '--publish-draft',
                str(temp), str(dest), hashlib.sha256(content).hexdigest(), DRAFT, '1'],
                capture_output=True, text=True, timeout=10)
            self.assertEqual(completed.returncode, 0, completed.stderr)
            self.assertEqual(dest.read_bytes(), content)
            self.assertFalse(temp.exists())
            with self.assertRaises(RepairRequired):
                publish_draft(temp, dest, hashlib.sha256(content).hexdigest(), DRAFT, 1)
            self.assertEqual(dest.read_bytes(), content)

    def test_partial_write_and_prior_temp_are_preserved(self):
        with tempfile.TemporaryDirectory() as root:
            dest, temp = self.paths(root)
            temp.write_bytes(snapshot()[:18])
            with self.assertRaises(RepairRequired):
                publish_draft(temp, dest, hashlib.sha256(snapshot()).hexdigest(), DRAFT, 1)
            self.assertEqual(temp.stat().st_size, 18)
            self.assertFalse(dest.exists())
            other = dest.parent / (dest.name + '.tmp.' + BLUEPRINT)
            other.write_bytes(snapshot())
            with self.assertRaisesRegex(RepairRequired, 'earlier interrupted'):
                publish_draft(other, dest, hashlib.sha256(snapshot()).hexdigest(), DRAFT, 1)
            self.assertEqual(temp.stat().st_size, 18)
            self.assertEqual(other.read_bytes(), snapshot())

    def test_all_crash_boundaries_leave_valid_previous_revision_or_new(self):
        for boundary in ('before_file_sync', 'before_rename',
                         'before_directory_sync', 'before_verification'):
            with self.subTest(boundary=boundary), tempfile.TemporaryDirectory() as root:
                old, _ = self.paths(root)
                old.write_bytes(snapshot())
                new, temp = self.paths(root, 2)
                payload = snapshot(2)
                temp.write_bytes(payload)
                with self.assertRaisesRegex(RuntimeError, 'simulated interruption'):
                    publish_draft(temp, new, hashlib.sha256(payload).hexdigest(),
                                  DRAFT, 2, fault=boundary)
                self.assertEqual(old.read_bytes(), snapshot())
                self.assertEqual(new.exists(), boundary in ('before_directory_sync', 'before_verification'))
                self.assertEqual(temp.exists(), boundary in ('before_file_sync', 'before_rename'))
                if new.exists():
                    self.assertEqual(new.read_bytes(), payload)

    def test_godot_reloaded_integral_float_history_is_validated(self):
        with tempfile.TemporaryDirectory() as root:
            dest, temp = self.paths(root, 3)
            obj = json.loads(snapshot(2))
            obj['revision'] = 3
            obj['history'][0]['revision'] = 1.0
            obj['history'][0]['at_unix'] = 100.0
            obj['history'].append({'revision': 2, 'at_unix': 101, 'blueprint': {'id': BLUEPRINT}})
            complete = json.dumps(obj).encode()
            temp.write_bytes(complete)
            publish_draft(temp, dest, hashlib.sha256(complete).hexdigest(), DRAFT, 3)
            self.assertEqual(dest.read_bytes(), complete)
            bad, bad_temp = self.paths(root, 4)
            obj['revision'] = 4
            obj['history'][0]['revision'] = 1.5
            invalid = json.dumps(obj).encode()
            bad_temp.write_bytes(invalid)
            with self.assertRaises(RepairRequired):
                publish_draft(bad_temp, bad, hashlib.sha256(invalid).hexdigest(), DRAFT, 4)
            self.assertEqual(bad_temp.read_bytes(), invalid)

    def test_conflicting_authoritative_and_identity_are_preserved(self):
        for existing in (b'', b'{', snapshot()):
            with self.subTest(existing=existing[:8]), tempfile.TemporaryDirectory() as root:
                dest, temp = self.paths(root)
                dest.write_bytes(existing)
                temp.write_bytes(snapshot())
                with self.assertRaises(RepairRequired):
                    publish_draft(temp, dest, hashlib.sha256(snapshot()).hexdigest(), DRAFT, 1)
                self.assertEqual(dest.read_bytes(), existing)
                self.assertEqual(temp.read_bytes(), snapshot())
        with tempfile.TemporaryDirectory() as root:
            dest, temp = self.paths(root)
            invalid = snapshot().replace(DRAFT.encode(), BLUEPRINT.encode())
            temp.write_bytes(invalid)
            with self.assertRaises(RepairRequired):
                publish_draft(temp, dest, hashlib.sha256(invalid).hexdigest(), DRAFT, 1)
            self.assertEqual(temp.read_bytes(), invalid)


if __name__ == '__main__':
    unittest.main()
