"""Deterministic intent publication fault boundaries; NOT a guest/power cut."""
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

from tools.m523_durable_intent import RepairRequired, publish, sync_claim_owner

DRAFT = 'b9131b19-5e2b-4b90-82b8-54ca314c61fa'
OP = 'a42e3a44-c35c-4870-a216-4e71708362df'
OTHER = '83c46d0b-891c-41bb-96ca-583222444bad'


def payload(operation=OP, state='PREPARED'):
    bp = '{"id":"fixture"}'
    plan = '{"fixture":"plan"}'
    return json.dumps({'schema': 1, 'draft_id': DRAFT, 'draft_revision': 1,
                       'operation_id': operation, 'creature_id': OTHER,
                       'outbox_event_id': OTHER, 'blueprint_json': bp,
                       'blueprint_sha256': hashlib.sha256(bp.encode()).hexdigest(),
                       'plan_json': plan, 'plan_sha256': hashlib.sha256(plan.encode()).hexdigest(),
                       'state': state}).encode()


class DurableIntentTests(unittest.TestCase):
    def test_initial_publication_and_repeated_reopen(self):
        with tempfile.TemporaryDirectory() as folder:
            dest = Path(folder) / f'{DRAFT}_{1:020d}.json'
            temp = Path(str(dest) + '.tmp.' + OTHER)
            content = payload()
            temp.write_bytes(content)
            publish(temp, dest, hashlib.sha256(content).hexdigest(), OP)
            for _ in range(2):
                self.assertEqual(dest.read_bytes(), content)
                self.assertEqual(json.loads(dest.read_bytes())['operation_id'], OP)
            self.assertFalse(temp.exists())

    def test_partial_write_never_replaces_valid_previous_state(self):
        with tempfile.TemporaryDirectory() as folder:
            dest = Path(folder) / f'{DRAFT}_{1:020d}.json'
            before = payload()
            dest.write_bytes(before)
            temp = Path(str(dest) + '.tmp.' + OTHER)
            temp.write_bytes(payload(state='APPLYING')[:13])
            with self.assertRaises(RepairRequired):
                publish(temp, dest, hashlib.sha256(payload(state='APPLYING')).hexdigest(), OP)
            self.assertEqual(dest.read_bytes(), before)
            self.assertEqual(temp.stat().st_size, 13)

    def test_each_interrupted_boundary_keeps_complete_old_or_new_identity(self):
        for boundary in ('before_file_sync', 'before_rename',
                         'before_directory_sync', 'before_verification'):
            with self.subTest(boundary=boundary), tempfile.TemporaryDirectory() as folder:
                dest = Path(folder) / f'{DRAFT}_{1:020d}.json'
                before, after = payload(), payload(state='APPLYING')
                dest.write_bytes(before)
                temp = Path(str(dest) + '.tmp.' + OTHER)
                temp.write_bytes(after)
                with self.assertRaisesRegex(RuntimeError, 'simulated interruption'):
                    publish(temp, dest, hashlib.sha256(after).hexdigest(), OP, fault=boundary)
                installed = dest.read_bytes()
                self.assertIn(installed, (before, after))
                self.assertEqual(json.loads(installed)['operation_id'], OP)
                self.assertEqual(installed, before if boundary in ('before_file_sync', 'before_rename') else after)
                self.assertEqual(temp.exists(), boundary in ('before_file_sync', 'before_rename'))

    def test_damaged_previous_and_competing_operation_are_preserved(self):
        for before in (b'', b'{"schema":', payload(operation=OTHER)):
            with self.subTest(before=before[:20]), tempfile.TemporaryDirectory() as folder:
                dest = Path(folder) / f'{DRAFT}_{1:020d}.json'
                temp = Path(str(dest) + '.tmp.' + OTHER)
                dest.write_bytes(before)
                content = payload()
                temp.write_bytes(content)
                with self.assertRaises(RepairRequired):
                    publish(temp, dest, hashlib.sha256(content).hexdigest(), OP)
                self.assertEqual(dest.read_bytes(), before)
                self.assertEqual(temp.read_bytes(), content)

    def test_claim_owner_sync_preserves_valid_and_damaged_evidence(self):
        with tempfile.TemporaryDirectory() as folder:
            owner = Path(folder) / 'owner.json'
            record = {'pid': 17, 'process_start_ticks': 'boot:42',
                      'ownership_token': OTHER}
            data = json.dumps(record).encode()
            owner.write_bytes(data)
            sync_claim_owner(owner)
            self.assertEqual(owner.read_bytes(), data)
            for damaged in (b'', b'{', b'{}'):
                owner.write_bytes(damaged)
                with self.assertRaises(RepairRequired):
                    sync_claim_owner(owner)
                self.assertEqual(owner.read_bytes(), damaged)

    def test_different_process_cannot_replace_operation_identity(self):
        with tempfile.TemporaryDirectory() as folder:
            dest = Path(folder) / f'{DRAFT}_{1:020d}.json'
            dest.write_bytes(payload())
            temp = Path(str(dest) + '.tmp.' + OTHER)
            update = payload(operation=OTHER)
            temp.write_bytes(update)
            program = Path(__file__).resolve().parents[1] / 'tools' / 'm523_durable_intent.py'
            result = subprocess.run([sys.executable, str(program), str(temp), str(dest),
                                     hashlib.sha256(update).hexdigest(), OTHER],
                                    capture_output=True, text=True, timeout=10)
            self.assertNotEqual(result.returncode, 0)
            self.assertEqual(dest.read_bytes(), payload())
            self.assertEqual(temp.read_bytes(), update)


if __name__ == '__main__':
    unittest.main()
