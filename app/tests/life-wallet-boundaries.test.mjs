import test from "node:test";
import assert from "node:assert/strict";
import { rewardActivity, spendCoins } from "../src/life-systems/activity-economy.mjs";

test("activity rewards reject unsafe or negative XP", () => {
  assert.throws(() => rewardActivity({ xp: Number.MAX_SAFE_INTEGER, coins: 0 }, "play", 1), RangeError);
  assert.throws(() => rewardActivity({ xp: -1, coins: 0 }, "play", 1), TypeError);
});

test("activity rewards reject out-of-contract coin balances", () => {
  assert.throws(() => rewardActivity({ xp: 0, coins: 1_000_000 }, "play", 1), TypeError);
  assert.throws(() => rewardActivity({ xp: 0, coins: -1 }, "play", 1), TypeError);
});

test("activity reward timestamps are safe non-negative integers", () => {
  assert.throws(() => rewardActivity({ xp: 0, coins: 0 }, "play", -1), TypeError);
  assert.throws(() => rewardActivity({ xp: 0, coins: 0 }, "play", Number.NaN), TypeError);
});

test("wallet spending validates costs and preserves balance bounds", () => {
  assert.equal(spendCoins({ xp: 2, coins: 10 }, 4).coins, 6);
  assert.throws(() => spendCoins({ xp: 2, coins: 10 }, -1), TypeError);
  assert.throws(() => spendCoins({ xp: 2, coins: 10 }, 11), /insufficient coins/);
});

test("explicit null balances are rejected instead of becoming zero", () => {
  assert.throws(() => rewardActivity({ xp: null, coins: 0 }, "play", 1), TypeError);
  assert.throws(() => rewardActivity({ xp: 0, coins: null }, "play", 1), TypeError);
  assert.throws(() => spendCoins({ xp: 0, coins: null }, 1), TypeError);
});

test("explicit undefined balances are rejected instead of becoming zero", () => {
  assert.throws(() => rewardActivity({ xp: undefined, coins: 0 }, "play", 1), TypeError);
  assert.throws(() => rewardActivity({ xp: 0, coins: undefined }, "play", 1), TypeError);
});

test("missing legacy balance fields continue to default to zero", () => {
  assert.deepEqual(rewardActivity({}, "play", 1), {
    xp: 6, coins: 2, lastRewardAt: 1, lastActivity: "play",
  });
});

test("coin rewards remain capped and valid wallet updates stay deterministic", () => {
  assert.equal(rewardActivity({ xp: 0, coins: 999_998 }, "play", 1).coins, 999_999);
  assert.equal(spendCoins({ xp: 0, coins: 10 }, 5).coins, 5);
});
