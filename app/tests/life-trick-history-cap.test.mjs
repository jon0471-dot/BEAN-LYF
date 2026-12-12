import test from "node:test";
import assert from "node:assert/strict";
import { recordTrickAttempt } from "../src/life-systems/trick-mastery.mjs";
test("trick history rejects a 201st trick without losing existing mastery", () => {
  const history = Array.from({ length: 200 }, (_, i) => ({ id: `trick-${i}`, attempts: 1, successes: 1, mastery: 100 }));
  assert.throws(() => recordTrickAttempt(history, "new-trick", true), /history is full/);
  assert.equal(history.length, 200);
});
test("trick IDs must be canonical and bounded", () => {
  assert.throws(() => recordTrickAttempt([], " wave ", true), TypeError);
  assert.throws(() => recordTrickAttempt([], "x".repeat(129), true), TypeError);
});
test("existing trick mastery can still advance at capacity", () => {
  const history = Array.from({ length: 200 }, (_, i) => ({ id: `trick-${i}`, attempts: 1, successes: 0, mastery: 0 }));
  const next = recordTrickAttempt(history, "trick-0", true);
  assert.equal(next.length, 200);
  assert.equal(next[0].mastery, 50);
});
