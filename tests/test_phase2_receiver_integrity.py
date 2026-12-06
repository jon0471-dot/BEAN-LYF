"""Disposable receiver fault boundaries, not an OS crash or power-loss test."""
import copy
import sqlite3
import tempfile
import unittest
import uuid
from pathlib import Path

from bean_ai.creature_platform import CreaturePlatform, CreaturePlatformError


class ReceiverIntegrityTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.path = Path(self.tmp.name) / 'receiver.sqlite3'
        self.store = CreaturePlatform(self.path)
        self.addCleanup(self.store.close)
        self.creature = str(uuid.uuid4())
        self.event = {
            'schema_version': 1, 'event_id': str(uuid.uuid4()), 'sequence': 1,
            'creature_id': self.creature, 'kind': 'life.snapshot',
            'payload': {'identity': {'contract': 'bean.creature.identity', 'schema_version': 1,
                       'creature_id': self.creature, 'profile_schema': 3, 'life_revision': 1,
                       'name': 'Fern', 'description': ''},
                       'physical': {'needs': {}, 'development': {}, 'habitat_id': ''}},
        }

    def test_brain_insert_fault_rolls_back_then_restart_replays_once(self):
        db = self.store._db
        db.execute("CREATE TRIGGER fail_brain BEFORE INSERT ON creature_brains "
                   "BEGIN SELECT RAISE(ABORT, 'injected brain fault'); END")
        with self.assertRaises(sqlite3.IntegrityError):
            self.store.apply_event(self.event)
        self.assertEqual(db.execute('SELECT COUNT(*) FROM creature_brains').fetchone()[0], 0)
        self.assertEqual(db.execute('SELECT COUNT(*) FROM creature_events').fetchone()[0], 0)
        db.execute('DROP TRIGGER fail_brain')
        self.store.close()
        restarted = CreaturePlatform(self.path)
        try:
            self.assertFalse(restarted.apply_event(self.event)['duplicate'])
            self.assertTrue(restarted.apply_event(self.event)['duplicate'])
            self.assertEqual(restarted.get_brain(self.creature)['last_sequence'], 1)
            self.assertEqual(restarted._db.execute('SELECT COUNT(*) FROM creature_events').fetchone()[0], 1)
            self.assertEqual(restarted._db.execute('PRAGMA integrity_check').fetchone()[0], 'ok')
        finally:
            restarted.close()

    def test_corrupt_or_conflicting_receipt_never_acks_and_preserves_evidence(self):
        self.store.apply_event(self.event)
        event_id = self.event['event_id']
        for response in ('{truncated', '{}', '{"contract_version":1,"event_id":"other"}'):
            with self.subTest(response=response):
                self.store._db.execute('UPDATE creature_events SET response_json=? WHERE event_id=?',
                                       (response, event_id))
                with self.assertRaises(CreaturePlatformError):
                    self.store.apply_event(self.event)
                saved = self.store._db.execute('SELECT response_json FROM creature_events WHERE event_id=?',
                                               (event_id,)).fetchone()[0]
                self.assertEqual(saved, response)
                self.assertEqual(self.store.get_brain(self.creature)['last_sequence'], 1)
        changed = copy.deepcopy(self.event)
        changed['payload']['identity']['name'] = 'Conflicting identity'
        with self.assertRaisesRegex(CreaturePlatformError, 'different content'):
            self.store.apply_event(changed)
        self.assertEqual(self.store._db.execute('SELECT COUNT(*) FROM creature_events').fetchone()[0], 1)


if __name__ == '__main__':
    unittest.main()
