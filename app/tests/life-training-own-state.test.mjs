import test from "node:test";
import assert from "node:assert/strict";
import { startTraining, finishTraining } from "../src/life-systems/training-session.mjs";

test("training requires an own energy meter on a non-array state object", () => {
  const inherited = Object.create({ energy: 50 });
  assert.throws(() => startTraining(inherited, "wave"), TypeError);
  assert.throws(() => startTraining([], "wave"), TypeError);
});

test("training completion rejects inherited session status and duration", () => {
  const inherited = Object.create({ status: "active", minutes: 5 });
  assert.throws(() => finishTraining(inherited, true), TypeError);
  assert.throws(() => finishTraining([], true), TypeError);
});

test("training validates stored timestamps before completion", () => {
  assert.throws(() => finishTraining({ status: "active", minutes: 5, startedAt: Number.MAX_SAFE_INTEGER }, true), TypeError);
});

test("valid own-property training sessions keep the existing XP contract", () => {
  const session = startTraining({ energy: 50 }, "wave", 10);
  assert.equal(finishTraining(session, true).xp, 20);
});
