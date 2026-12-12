import test from "node:test";
import assert from "node:assert/strict";
import { rewardActivity, spendCoins } from "../src/life-systems/activity-economy.mjs";
test("activity rewards preserve unrelated wallet metadata", () => {
  const next = rewardActivity({ xp: 3, coins: 4, streak: 8, lastSyncedAt: "2026-12-12T08:00:00Z" }, "play", 1000);
  assert.equal(next.streak, 8);
  assert.equal(next.lastSyncedAt, "2026-12-12T08:00:00Z");
  assert.equal(next.xp, 9);
});
test("spending and reward changes preserve independent fields", () => {
  const next = spendCoins({ xp: 5, coins: 10, inventoryRevision: 7 }, 2);
  assert.equal(next.inventoryRevision, 7);
  assert.equal(next.coins, 8);
});
test("rewarding still rejects XP overflow", () => {
  assert.throws(() => rewardActivity({ xp: Number.MAX_SAFE_INTEGER, coins: 0 }, "play", 1), RangeError);
});
