"""Non-secret diagnostic snapshot; no RPC or receiver mutation."""
import json
import os
from pathlib import Path
import socket
import sys
import tempfile
import unittest

from tests.m523_transport_diagnostics import service_snapshot


@unittest.skipUnless(sys.platform.startswith('linux'), 'requires read-only Linux procfs')
class TransportDiagnosticsTests(unittest.TestCase):
    def test_listener_process_identity_and_secret_redaction(self):
        with tempfile.TemporaryDirectory() as folder, socket.socket() as listener:
            listener.bind(('127.0.0.1', 0))
            listener.listen()
            port = listener.getsockname()[1]
            token = 'test-only-never-export-this-bearer-token-12345'
            config = Path(folder) / 'connection.json'
            config.write_text(json.dumps({'schema': 1, 'url': f'http://127.0.0.1:{port}', 'token': token}))
            log = Path(folder) / 'service.log'
            log.write_text(json.dumps({'status': 'service_started', 'address': f'http://127.0.0.1:{port}',
                                       'connection_file': str(config), 'local_only': True}) + '\n' +
                           f'Bearer {token} must not escape\n')
            row = service_snapshot(os.getpid(), config, log)
            self.assertTrue(row['alive'])
            self.assertTrue(row['listener'])
            self.assertTrue(row['listener_owned_by_service'])
            self.assertTrue(row['connection_readable'])
            self.assertTrue(row['token_present'])
            self.assertTrue(row['process_identity'])
            self.assertEqual(row['endpoint_host'], '127.0.0.1')
            self.assertEqual(row['endpoint_port'], port)
            self.assertTrue(row['startup_log'][0]['address_matches'])
            self.assertNotIn(token, json.dumps(row))
            config.write_text('{bad')
            damaged = service_snapshot(os.getpid(), config, log)
            self.assertFalse(damaged['connection_readable'])
            self.assertNotIn(token, json.dumps(damaged))

    def test_missing_connection_and_untrusted_log_are_bounded(self):
        with tempfile.TemporaryDirectory() as folder:
            missing = Path(folder) / 'missing.json'
            log = Path(folder) / 'service.log'
            secret = 'never-export-this-test-secret-' * 50
            log.write_text(secret + '\n' + json.dumps({'status': 'error', 'secret': secret}))
            row = service_snapshot(os.getpid(), missing, log)
            self.assertFalse(row['connection_exists'])
            self.assertFalse(row['connection_readable'])
            self.assertFalse(row['listener'])
            self.assertFalse(row['token_present'])
            self.assertEqual(len(row['startup_log']), 2)
            self.assertNotIn(secret, json.dumps(row))


if __name__ == '__main__':
    unittest.main()
