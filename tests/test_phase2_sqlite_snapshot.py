import sqlite3
from contextlib import closing
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
from tools import phase2_sqlite_snapshot as snap


class SqliteSnapshotTests(unittest.TestCase):
    def test_online_backup_is_self_consistent_and_never_overwrites(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            source, output = root / 'brain.db', root / 'backup.db'
            with closing(sqlite3.connect(source)) as db:
                db.execute('PRAGMA journal_mode=WAL')
                db.execute('CREATE TABLE records (id INTEGER PRIMARY KEY, value TEXT)')
                db.execute('INSERT INTO records VALUES (1, ?)', ('old',))
                db.commit()
            snap.snapshot(source, output)
            with closing(sqlite3.connect(source)) as db:
                db.execute('UPDATE records SET value=? WHERE id=1', ('new',))
                db.commit()
            with closing(sqlite3.connect(output)) as db:
                self.assertEqual(db.execute('SELECT value FROM records').fetchone()[0], 'old')
                self.assertEqual(db.execute('PRAGMA integrity_check').fetchone()[0], 'ok')
            with self.assertRaises(snap.SnapshotError):
                snap.snapshot(source, output)

    def test_interruption_preserves_unpublished_evidence(self):
        for stage in ('before_backup', 'after_backup', 'before_publish', 'after_publish'):
            with self.subTest(stage=stage), tempfile.TemporaryDirectory() as tmp:
                root = Path(tmp)
                source, output = root / 'brain.db', root / 'backup.db'
                with closing(sqlite3.connect(source)) as db:
                    db.execute('CREATE TABLE records (id INTEGER)')
                    db.commit()
                with patch.object(snap, 'boundary', side_effect=lambda label: (_ for _ in ()).throw(RuntimeError('fault')) if label == stage else None):
                    with self.assertRaises(RuntimeError):
                        snap.snapshot(source, output)
                self.assertEqual(len(list(root.glob('.backup.db.pending-*'))), 1)
                with self.assertRaises(snap.SnapshotError):
                    snap.snapshot(source, output)


if __name__ == '__main__':
    unittest.main()
