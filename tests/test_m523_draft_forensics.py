"""The diagnostic reads evidence only; these tests are not a QEMU crash."""
import base64
import hashlib
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
from tests import m523_draft_forensics as forensic


class DraftEvidenceTests(unittest.TestCase):
    def test_read_only_corrupt_snapshot_and_immutable_intent(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            app = root / 'data' / 'BEAN LYF' / 'm523_matrix_vm_intent_persisted'
            draft = app / 'drafts' / forensic.DRAFT
            operations = app / 'operations'
            draft.mkdir(parents=True)
            operations.mkdir()
            snapshot = draft / 'draft_00000000000000000001.json'
            snapshot.write_bytes(b'{"schema":')
            before = snapshot.stat()
            bp = '{"id":"creature"}'
            operation = 'a42e3a44-c35c-4870-a216-4e71708362df'
            intent = {'operation_id': operation, 'draft_id': forensic.DRAFT,
                      'draft_revision': 1, 'creature_id': 'creature', 'outbox_event_id': 'event',
                      'blueprint_json': bp, 'blueprint_sha256': hashlib.sha256(bp.encode()).hexdigest()}
            (operations / f'{forensic.DRAFT}_{1:020d}.json').write_text(json.dumps(intent))
            owner = operations / f'{forensic.DRAFT}_{1:020d}.claim' / 'owner.json'
            owner.parent.mkdir()
            owner.write_text(json.dumps({'pid': 42, 'ownership_token': 'secret',
                                         'process_start_ticks': 'boot:15'}))
            (root / 'owner-checkpoint.json').write_text(json.dumps({'checkpoint': 'intent_persisted',
                'draft_id': forensic.DRAFT, 'draft_directory': str(app / 'drafts'),
                'operation_id': operation}))
            with patch.object(forensic, 'ROOT', root):
                result = forensic.inspect(root)
            self.assertEqual(result['draft_entries'][0]['json']['error_type'], 'JSONDecodeError')
            self.assertEqual(base64.b64decode(result['draft_entries'][0]['raw_base64']), b'{"schema":')
            self.assertTrue(result['intent_comparison']['immutable_digest_valid'])
            self.assertEqual(result['intent_comparison']['operation_id'], operation)
            self.assertNotIn('secret', json.dumps(result))
            self.assertEqual(snapshot.read_bytes(), b'{"schema":')
            self.assertEqual(snapshot.stat().st_mtime_ns, before.st_mtime_ns)
            self.assertEqual(snapshot.stat().st_ino, before.st_ino)


if __name__ == '__main__':
    unittest.main()
