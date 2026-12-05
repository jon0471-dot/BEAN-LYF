"""Authenticated local Python runtime creature brain RPC integration contract."""
from __future__ import annotations

import asyncio
import json
import sqlite3
import tempfile
import unittest
import uuid
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, urlopen

from bean_ai.core import AppConfig
from bean_ai.system import LocalAIPlatform


class CreatureRPCIntegrationTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self) -> None:
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.config = AppConfig(self.root / "data", (self.root / "models",))

    @staticmethod
    def _raw(address: str, token: str | None, method: str, params: dict) -> dict:
        headers = {"Content-Type": "application/json"}
        if token:
            headers["Authorization"] = "Bearer " + token
        request = Request(address + "/rpc", data=json.dumps({
            "id": "creature-test", "method": method, "params": params,
        }).encode(), method="POST", headers=headers)
        with urlopen(request, timeout=3) as response:
            return json.loads(response.read())

    async def _rpc(self, server, method: str, params: dict) -> dict:
        return await asyncio.to_thread(self._raw, server.address, server.token, method, params)

    async def test_authenticated_idempotent_isolated_creature_flow_and_recovery(self) -> None:
        platform = LocalAIPlatform(self.config)
        await platform.start()
        server = platform.start_rpc()
        try:
            creature_id = str(uuid.uuid4())
            identity = {
                "contract": "bean.creature.identity", "schema_version": 1,
                "creature_id": creature_id, "profile_schema": 3, "life_revision": 1.0,
                "name": "Fern", "description": "A gentle blue creature",
            }
            physical = {
                "needs": {"hunger": 0.92, "energy": 0.8, "rest": 0.8, "curiosity": 0.5, "comfort": 0.8, "social": 0.8},
                "development": {"health": 1.0, "thirst": 0.2, "mood": 0.6},
                "habitat_id": "00000000-0000-4000-8000-000000000001",
            }
            status = await self._rpc(server, "creature.status", {"contract_version": 1})
            self.assertEqual(status["result"]["identity_schema"], 1)
            def unauthorized_call() -> int:
                try:
                    self._raw(server.address, None, "creature.status", {"contract_version": 1})
                except HTTPError as error:
                    return error.code
                return 0
            self.assertEqual(await asyncio.to_thread(unauthorized_call), 401)

            def event(sequence: int, kind: str, payload: dict, event_id: str | None = None) -> dict:
                return {"schema_version": 1.0, "event_id": event_id or str(uuid.uuid4()),
                        "sequence": float(sequence), "creature_id": creature_id,
                        "kind": kind, "payload": payload}

            life_event = event(1, "life.snapshot", {"identity": identity, "physical": physical})
            synced = await self._rpc(server, "creature.sync.apply", {"contract_version": 1, "event": life_event})
            self.assertEqual(synced["result"]["status"], "success")
            knowledge_id = str(uuid.uuid4())
            knowledge_event = event(2, "knowledge.add", {
                "item_id": knowledge_id, "source": "Owner notebook",
                "text": "Moonflowers open at night", "owner_confirmed": True,
            })
            first = await self._rpc(server, "creature.knowledge.add", {"contract_version": 1, "event": knowledge_event})
            second = await self._rpc(server, "creature.knowledge.add", {"contract_version": 1, "event": knowledge_event})
            self.assertFalse(first["result"]["duplicate"])
            self.assertTrue(second["result"]["duplicate"])

            decision = await self._rpc(server, "creature.brain.decide", {
                "contract_version": 1, "creature_id": creature_id,
                "identity": identity, "physical": physical, "query": "Moonflowers night",
            })
            self.assertEqual(decision["result"]["action"], "seek_resources")
            self.assertEqual(decision["result"]["reasoning_mode"], "deterministic_life_policy_not_language_model")
            self.assertTrue(decision["result"]["recalled"])
            stale = {**identity, "life_revision": 0}
            rejected_decision = await self._rpc(server, "creature.brain.decide", {
                "contract_version": 1, "creature_id": creature_id,
                "identity": stale, "physical": physical, "query": "",
            })
            self.assertEqual(rejected_decision["result"]["status"], "error")

            task_id = str(uuid.uuid4())
            proposal = event(3, "task.propose", {"task_id": task_id, "request": "run a shell command",
                "objective": "execute code", "action": "execute_code", "owner_approved": True})
            denied = await self._rpc(server, "creature.action.request", {"contract_version": 1, "event": proposal})
            self.assertEqual(denied["result"]["result"]["task"]["status"], "denied")
            gap = event(5, "task.propose", {"task_id": str(uuid.uuid4()), "request": "skip", "objective": "skip", "action": "idle"})
            gap_result = await self._rpc(server, "creature.sync.apply", {"contract_version": 1, "event": gap})
            self.assertEqual(gap_result["result"]["status"], "error")
            self.assertEqual(gap_result["result"]["error"].split(":")[0], "event sequence gap/stale update")

            # Different authenticated creature ID cannot access this record.
            other = str(uuid.uuid4())
            missing = await self._rpc(server, "creature.brain.get", {"contract_version": 1, "creature_id": other})
            self.assertEqual(missing["result"]["status"], "error")
            brain = await self._rpc(server, "creature.brain.get", {"contract_version": 1, "creature_id": creature_id})
            self.assertEqual(brain["result"]["last_sequence"], 3)
            self.assertEqual(brain["result"]["brain"]["knowledge"][0]["id"], knowledge_id)
        finally:
            await platform.close()

    async def test_injected_event_persistence_failure_rolls_back_and_retry_is_idempotent(self) -> None:
        platform = LocalAIPlatform(self.config)
        await platform.start()
        try:
            creature_id = str(uuid.uuid4())
            event = {
                "schema_version": 1, "event_id": str(uuid.uuid4()), "sequence": 1,
                "creature_id": creature_id, "kind": "life.snapshot",
                "payload": {
                    "identity": {"contract": "bean.creature.identity", "schema_version": 1,
                        "creature_id": creature_id, "profile_schema": 3, "life_revision": 1,
                        "name": "Failure fixture", "description": "Disposable SQLite transaction fixture"},
                    "physical": {"needs": {}, "development": {}, "habitat_id": ""},
                },
            }
            assert platform.creatures is not None
            platform.creatures._db.execute(
                "CREATE TRIGGER inject_creature_event_write_failure "
                "BEFORE INSERT ON creature_events BEGIN SELECT RAISE(ABORT, 'injected persistence fault'); END"
            )
            with self.assertRaises(sqlite3.IntegrityError):
                platform.creatures.apply_event(event)
            self.assertIsNone(platform.creatures._brain_row(creature_id), "brain row must roll back with the failed event receipt")
            self.assertEqual(platform.creatures._db.execute("SELECT COUNT(*) FROM creature_events").fetchone()[0], 0)
            platform.creatures._db.execute("DROP TRIGGER inject_creature_event_write_failure")
            accepted = platform.creatures.apply_event(event)
            replay = platform.creatures.apply_event(event)
            self.assertFalse(accepted["duplicate"])
            self.assertTrue(replay["duplicate"])
            brain = platform.creatures.get_brain(creature_id)
            self.assertEqual(brain["last_sequence"], 1)
            self.assertEqual(brain["cognitive_revision"], 1)
        finally:
            await platform.close()

    async def test_rejects_unsupported_contract_and_same_revision_conflict(self) -> None:
        platform = LocalAIPlatform(self.config)
        await platform.start()
        server = platform.start_rpc()
        try:
            creature_id = str(uuid.uuid4())
            identity = {"contract": "bean.creature.identity", "schema_version": 1,
                "creature_id": creature_id, "profile_schema": 3, "life_revision": 1,
                "name": "Fern", "description": ""}
            physical = {"needs": {}, "development": {}, "habitat_id": ""}
            first = {"schema_version": 1, "event_id": str(uuid.uuid4()), "sequence": 1,
                "creature_id": creature_id, "kind": "life.snapshot", "payload": {"identity": identity, "physical": physical}}
            await self._rpc(server, "creature.sync.apply", {"contract_version": 1, "event": first})
            stale = {**identity, "life_revision": 0}
            update = {"schema_version": 1, "event_id": str(uuid.uuid4()), "sequence": 2,
                "creature_id": creature_id, "kind": "life.snapshot", "payload": {"identity": stale, "physical": physical}}
            rejected = await self._rpc(server, "creature.sync.apply", {"contract_version": 1, "event": update})
            self.assertEqual(rejected["result"]["status"], "error")
            def unsupported_contract() -> int:
                try:
                    self._raw(server.address, server.token, "creature.status", {"contract_version": 99})
                except HTTPError as error:
                    return error.code
                return 0
            self.assertEqual(await asyncio.to_thread(unsupported_contract), 500)
        finally:
            await platform.close()
