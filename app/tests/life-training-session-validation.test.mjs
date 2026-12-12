import test from "node:test";
import assert from "node:assert/strict";
import { startTraining, finishTraining } from "../src/life-systems/training-session.mjs";

test("training starts only with an energy meter in range", () => {
  assert.throws(() => startTraining({ energy: 101 }, "wave"), TypeError);
  assert.throws(() => startTraining({ energy: 9 }, "wave"), TypeError);
});

test("training completion rejects malformed session duration", () => {
  assert.throws(() => finishTraining({ status: "active", minutes: -1 }, true), TypeError);
  assert.throws(() => finishTraining({ status: "active", minutes: 31 }, true), TypeError);
});

test("training completion requires an active object session", () => {
  assert.throws(() => finishTraining([], true), TypeError);
  assert.throws(() => finishTraining({ status: "done", minutes: 5 }, true), TypeError);
});

test("valid training retains the established reward contract", () => {
  const session = startTraining({ energy: 50 }, "wave", 10);
  assert.equal(session.energyAfter, 43);
  assert.equal(finishTraining(session, true).xp, 20);
});

test("training completion validates optional session identity metadata", () => {
  assert.throws(() => finishTraining({ status: "active", minutes: 5, skill: 42 }, true), TypeError);
  assert.throws(() => finishTraining({ status: "active", minutes: 5, startedAt: -1 }, true), TypeError);
});
