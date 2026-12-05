"""Disposable file-boundary tests; not a substitute for Godot/Windows runs."""
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import uuid
from tools import phase2_outbox as outbox


class OutboxTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.id = str(uuid.uuid4())
        self.event = str(uuid.uuid4())
        self.path = Path(self.tmp.name) / (self.id + '.json')
        self.first = {'schema': 1, 'creature_id': self.id, 'next_sequence': 2,
                      'events': [{'schema_version': 1, 'event_id': self.event, 'sequence': 1,
                                  'creature_id': self.id, 'kind': 'knowledge.add', 'payload': {'text': 'private'}}]}
        self.acked = {**self.first, 'events': []}

    def write(self, path, state):
        path.write_text(json.dumps(state))

    def test_recovery_retains_only_valid_backup_and_reads_it_back(self):
        backup = Path(str(self.path) + '.bak')
        self.write(backup, self.first)
        with patch.object(outbox, 'boundary', side_effect=lambda stage: (_ for _ in ()).throw(RuntimeError()) if stage == 'after_restore' else None):
            with self.assertRaises(RuntimeError):
                outbox.recover(self.path, self.id)
        self.assertEqual(outbox.validated(self.path, self.id), self.first)
        self.assertEqual(outbox.validated(backup, self.id), self.first)
        outbox.recover(self.path, self.id)

    def test_corrupt_primary_preserves_both_copies(self):
        self.path.write_text('corrupt')
        backup = Path(str(self.path) + '.bak')
        self.write(backup, self.first)
        with self.assertRaises(outbox.RepairRequired):
            outbox.recover(self.path, self.id)
        self.assertEqual(self.path.read_text(), 'corrupt')
        self.assertEqual(outbox.validated(backup, self.id), self.first)

    def test_publication_boundaries_and_restart(self):
        for stage in ('before_backup', 'after_backup', 'before_publish', 'after_publish', 'before_backup_archive', 'after_backup_archive'):
            with self.subTest(stage=stage), tempfile.TemporaryDirectory() as tmp:
                path = Path(tmp) / (self.id + '.json')
                temp = Path(str(path) + '.tmp')
                self.write(path, self.first)
                self.write(temp, self.acked)
                with patch.object(outbox, 'boundary', side_effect=lambda label: (_ for _ in ()).throw(RuntimeError()) if label == stage else None):
                    with self.assertRaises(RuntimeError):
                        outbox.publish(path, self.id, self.acked)
                backup = Path(str(path) + '.bak')
                self.assertTrue(path.exists() or backup.exists())
                if not path.exists():
                    self.assertEqual(outbox.validated(backup, self.id), self.first)
                    outbox.publish(path, self.id, self.acked)
                elif temp.exists() and not backup.exists():
                    outbox.publish(path, self.id, self.acked)
                self.assertIn(outbox.validated(path, self.id), (self.first, self.acked))
                if outbox.validated(path, self.id) == self.acked:
                    self.assertFalse(temp.exists())

    def test_invalid_temp_and_backup_never_replaced(self):
        self.write(self.path, self.first)
        temp = Path(str(self.path) + '.tmp')
        self.write(temp, self.acked)
        backup = Path(str(self.path) + '.bak')
        backup.mkdir()
        with self.assertRaises(outbox.RepairRequired):
            outbox.publish(self.path, self.id, self.acked)
        self.assertEqual(outbox.validated(self.path, self.id), self.first)
        self.assertEqual(outbox.validated(temp, self.id), self.acked)


if __name__ == '__main__':
    unittest.main()
