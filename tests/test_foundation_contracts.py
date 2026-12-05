"""Foundation v1 boundary: boolean versions cannot impersonate integer one."""
from __future__ import annotations

import copy
import tempfile
import unittest
import uuid
from pathlib import Path

from bean_ai.creature_platform import CreaturePlatform, CreaturePlatformError
from bean_ai.system import LocalAIPlatform


class VersionContractTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.path = Path(self.temp.name) / "brain.sqlite3"
        self.store = CreaturePlatform(self.path)
        self.addCleanup(self.store.close)
        self.creature_id = str(uuid.uuid4())
        self.event = {
            "schema_version": 1, "event_id": str(uuid.uuid4()), "sequence": 1,
            "creature_id": self.creature_id, "kind": "life.snapshot",
            "payload": {"identity": {"contract": "bean.creature.identity", "schema_version": 1,
                        "creature_id": self.creature_id, "profile_schema": 3,
                        "life_revision": 1, "name": "Fern", "description": ""},
                        "physical": {"needs": {}, "development": {}, "habitat_id": ""}},
        }

    def assert_no_receipt(self) -> None:
        self.assertIsNone(self.store._brain_row(self.creature_id))
        self.assertEqual(self.store._db.execute("SELECT COUNT(*) FROM creature_events").fetchone()[0], 0)

    def test_event_and_identity_boolean_versions_fail_without_partial_persistence(self) -> None:
        for field in ("event", "identity"):
            with self.subTest(field=field):
                malformed = copy.deepcopy(self.event)
                target = malformed if field == "event" else malformed["payload"]["identity"]
                target["schema_version"] = True
                with self.assertRaisesRegex(CreaturePlatformError, "contract"):
                    self.store.apply_event(malformed)
                self.assert_no_receipt()
        with self.assertRaisesRegex(CreaturePlatformError, "profile version"):
            malformed = copy.deepcopy(self.event)
            malformed["payload"]["identity"]["profile_schema"] = True
            self.store.apply_event(malformed)
        self.assert_no_receipt()
        accepted = self.store.apply_event(self.event)
        self.assertFalse(accepted["duplicate"])
        self.assertTrue(self.store.apply_event(self.event)["duplicate"])
        self.assertEqual(self.store.get_brain(self.creature_id)["last_sequence"], 1)

    def test_rpc_and_decision_boundaries_reject_boolean_versions(self) -> None:
        for version in (True, False):
            with self.subTest(version=version):
                with self.assertRaises(CreaturePlatformError):
                    LocalAIPlatform._creature_params({"contract_version": version}, {"contract_version"})
        with self.assertRaises(CreaturePlatformError):
            CreaturePlatform.canonical_identity(self.creature_id, 1, profile_schema=True)
        self.store.apply_event(self.event)
        identity = copy.deepcopy(self.event["payload"]["identity"])
        for key in ("schema_version", "profile_schema"):
            with self.subTest(key=key):
                wrong = {**identity, key: True}
                with self.assertRaises(CreaturePlatformError):
                    self.store.decide(self.creature_id, wrong, self.event["payload"]["physical"], "")
        self.assertEqual(self.store.get_brain(self.creature_id)["last_sequence"], 1)


if __name__ == "__main__":
    unittest.main()
