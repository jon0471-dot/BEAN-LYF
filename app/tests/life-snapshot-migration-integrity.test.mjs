import test from "node:test";
import assert from "node:assert/strict";
import { migrateLifeSnapshot, validateLifeSnapshot } from "../src/life-systems/snapshot-migrations.mjs";
test("explicit malformed schema versions are rejected instead of treated as v1", () => {
  for (const schemaVersion of [null, "1", 1.5, 0, -1, Number.NaN]) {
    assert.throws(() => migrateLifeSnapshot({ schemaVersion }), /unsupported snapshot schema/);
  }
});
test("v1 migration preserves existing wellness fields and fills only missing check-in", () => {
  const migrated = migrateLifeSnapshot({ schemaVersion: 1, updatedAt: "2026-12-12T08:00:00.000Z", wellness: { streak: 4, source: "local" }, quests: [] });
  assert.deepEqual(migrated.wellness, { streak: 4, source: "local", lastCheckInAt: "2026-12-12T08:00:00.000Z" });
  assert.equal(validateLifeSnapshot(migrated), true);
});
test("v1 migration rejects malformed wellness and quests instead of discarding them", () => {
  assert.throws(() => migrateLifeSnapshot({ schemaVersion: 1, wellness: [] }), /wellness/);
  assert.throws(() => migrateLifeSnapshot({ schemaVersion: 1, quests: "corrupt" }), /quests/);
});
test("snapshot validator rejects malformed wellness timestamps", () => {
  assert.equal(validateLifeSnapshot({ schemaVersion: 2, wellness: { lastCheckInAt: "not-a-date" } }), false);
  assert.equal(validateLifeSnapshot({ schemaVersion: 2, wellness: { lastCheckInAt: null } }), true);
});
