"""Isolated SQLite fault model; NOT OS shutdown or real power-loss evidence."""
import sqlite3
import tempfile
import unittest
from pathlib import Path

from bean_ai.creature_platform import CreaturePlatform


class StorageFaultModelTests(unittest.TestCase):
    def test_uncommitted_wal_write_lost_but_committed_revision_preserved(self):
        with tempfile.TemporaryDirectory(prefix='m523-volatile-write-') as temporary:
            path = Path(temporary) / 'brain.sqlite3'
            service = CreaturePlatform(path)
            self.assertEqual(int(service._db.execute('PRAGMA synchronous').fetchone()[0]), 2)
            owner = service.owner_id
            # SQLite transaction before COMMIT: deterministic volatile-write-loss
            # simulation via rollback, not a process kill or storage power cut.
            service._db.execute('CREATE TABLE fault_revision (revision INTEGER PRIMARY KEY)')
            service._db.execute('INSERT INTO fault_revision VALUES (1)')
            service._db.execute('BEGIN IMMEDIATE')
            service._db.execute('INSERT INTO fault_revision VALUES (2)')
            service._db.execute('ROLLBACK')
            service.close()
            for _ in range(2):
                restarted = CreaturePlatform(path)
                self.assertEqual(restarted.owner_id, owner)
                self.assertEqual(restarted._db.execute('PRAGMA integrity_check').fetchone()[0], 'ok')
                self.assertEqual([row[0] for row in restarted._db.execute('SELECT revision FROM fault_revision')], [1])
                restarted.close()


if __name__ == '__main__':
    unittest.main()
