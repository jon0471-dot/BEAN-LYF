import test from "node:test";
import assert from "node:assert/strict";
import { recordTrickAttempt, trickLevel } from "../src/life-systems/trick-mastery.mjs";

test("trick history rejects successes greater than attempts", () => {
  assert.throws(() => recordTrickAttempt([{ id: "wave", attempts: 1, successes: 2 }], "wave", true), TypeError);
});

test("trick history rejects duplicate and unsafe counters", () => {
  const duplicate = [
    { id: "wave", attempts: 1, successes: 1 },
    { id: "wave", attempts: 1, successes: 0 },
  ];
  assert.throws(() => recordTrickAttempt(duplicate, "wave", true), TypeError);
  assert.throws(() => recordTrickAttempt([{ id: "wave", attempts: Number.MAX_SAFE_INTEGER, successes: 0 }], "wave", false), RangeError);
});

test("mastery values outside the meter range are rejected", () => {
  assert.throws(() => trickLevel(-1), TypeError);
  assert.throws(() => trickLevel(101), TypeError);
});

test("valid trick attempts still update mastery deterministically", () => {
  const result = recordTrickAttempt([], "wave", true);
  assert.equal(result[0].mastery, 100);
  assert.equal(trickLevel(90), "mastered");
});

test("trick history rejects corrupt cached mastery values", () => {
  assert.throws(() => recordTrickAttempt([{ id: "wave", attempts: 1, successes: 1, mastery: Number.NaN }], "wave", true), TypeError);
  assert.throws(() => recordTrickAttempt([{ id: "wave", attempts: 1, successes: 1, mastery: 101 }], "wave", true), TypeError);
});
