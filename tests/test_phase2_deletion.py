"""Disposable interruption/replay tests; not Godot or real power-loss proof."""
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import uuid

from tools import phase2_delete as deletion


class DeletionTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name) / 'store'
        self.root.mkdir()
        self.journal = Path(self.tmp.name) / 'journal'
        self.id = str(uuid.uuid4())
        self.other = str(uuid.uuid4())

    def fixture(self, kind):
        if kind == 'creature':
            for ident in (self.id, self.other):
                (self.root / (ident + '.json')).write_text(json.dumps({'schema': 1, 'revision': 1, 'blueprint': {'id': ident}}))
            (self.root / 'catalog.json').write_text(json.dumps({'schema': 1, 'creatures': [{'id': self.id, 'name': 'A'}, {'id': self.other, 'name': 'B'}]}))
        else:
            for ident in (self.id, self.other):
                folder = self.root / ident
                folder.mkdir()
                for revision in (1, 2):
                    (folder / f'draft_{revision:020d}.json').write_text(json.dumps({'schema': 1, 'draft_id': ident, 'revision': revision, 'blueprint': {'id': ident}}))

    def call(self, kind):
        return deletion.delete(self.root, kind, self.id, self.journal)

    def test_replay_at_every_boundary_preserves_evidence_and_other_records(self):
        for kind in ('creature', 'draft'):
            stages = ['dependency_verification', 'tombstone_prepare', 'tombstone_publish', 'quarantine_preparation',
                      'quarantine_' + (self.id + '.json' if kind == 'creature' else 'draft_00000000000000000001.json')]
            stages += ['catalog_publication'] if kind == 'creature' else ['quarantine_draft_00000000000000000002.json', 'final_cleanup']
            for stage in stages:
                with self.subTest(kind=kind, stage=stage), tempfile.TemporaryDirectory() as tmp:
                    self.root = Path(tmp) / 'store'
                    self.root.mkdir()
                    self.journal = Path(tmp) / 'journal'
                    self.fixture(kind)
                    def interrupt(name):
                        if name == stage:
                            raise RuntimeError('fault')
                    with patch.object(deletion, 'boundary', side_effect=interrupt):
                        with self.assertRaises(RuntimeError):
                            self.call(kind)
                    marker = self.root / ('delete_' + self.id + '.json')
                    if stage not in ('dependency_verification', 'tombstone_prepare'):
                        self.assertTrue(marker.exists() or list(self.root.glob('.' + marker.name + '.pending-*')))
                    first = self.call(kind)
                    self.assertEqual(first, self.call(kind))
                    self.assertTrue(marker.exists())
                    self.assertTrue((self.root / (self.other + '.json' if kind == 'creature' else self.other)).exists())
                    if kind == 'creature':
                        self.assertEqual([row['id'] for row in json.loads((self.root / 'catalog.json').read_text())['creatures']], [self.other])
                    else:
                        self.assertFalse((self.root / self.id).exists())
                    self.assertTrue((self.root / ('.delete_' + self.id + '.quarantine')).is_dir())

    def test_unknown_owner_or_dependency_preserved(self):
        self.fixture('draft')
        self.journal.mkdir()
        (self.journal / 'unknown.json').write_text('broken')
        with self.assertRaises(deletion.RepairRequired):
            self.call('draft')
        self.assertFalse((self.root / ('delete_' + self.id + '.json')).exists())
        (self.journal / 'unknown.json').unlink()
        (self.root / ('delete_' + self.id + '.json')).write_text('{"schema":999}')
        with self.assertRaises(deletion.RepairRequired):
            self.call('draft')
        self.assertTrue((self.root / self.id).is_dir())

    def test_invalid_catalog_refuses_tombstone_or_quarantine(self):
        self.fixture('creature')
        (self.root / 'catalog.json').write_text('{"schema":1,"creatures":"corrupt"}')
        with self.assertRaises(deletion.RepairRequired):
            self.call('creature')
        self.assertTrue((self.root / (self.id + '.json')).is_file())
        self.assertFalse((self.root / ('delete_' + self.id + '.json')).exists())

    def test_nonmatching_pending_owner_cannot_be_replayed(self):
        self.fixture('draft')
        pending = self.root / ('.delete_' + self.id + '.json.pending-injected')
        pending.write_text('{"schema":1,"kind":"draft","entity_id":"unknown"}')
        with self.assertRaises(deletion.RepairRequired):
            self.call('draft')
        self.assertTrue(pending.exists())
        self.assertEqual(len(list((self.root / self.id).iterdir())), 2)

    def test_quarantine_conflict_does_not_complete(self):
        self.fixture('creature')
        with patch.object(deletion, 'boundary', side_effect=lambda name: (_ for _ in ()).throw(RuntimeError()) if name == 'catalog_publication' else None):
            with self.assertRaises(RuntimeError):
                self.call('creature')
        (self.root / ('.delete_' + self.id + '.quarantine') / (self.id + '.json')).write_text('corrupted')
        with self.assertRaises(deletion.RepairRequired):
            self.call('creature')
        self.assertIn(self.id, [row['id'] for row in json.loads((self.root / 'catalog.json').read_text())['creatures']])


if __name__ == '__main__':
    unittest.main()
