import test from "node:test";
import assert from "node:assert/strict";
import { sleepRecovery } from "../src/life-systems/sleep-cycle.mjs";
test("sleep recovery returns whole-number values for Pet Life needs snapshots", () => {
  const result = sleepRecovery(50, 10, 0.5);
  assert.equal(Number.isInteger(result.energy), true);
  assert.equal(Number.isInteger(result.recovered), true);
});
test("sleep recovery remains capped at 100 without fractional meter output", () => {
  const result = sleepRecovery(99, 120);
  assert.deepEqual(result, { energy: 100, recovered: 1, rested: false });
});
test("sleep recovery rejects non-finite meter and interval inputs", () => {
  assert.throws(() => sleepRecovery(Number.NaN, 10), TypeError);
  assert.throws(() => sleepRecovery(50, Number.POSITIVE_INFINITY), TypeError);
});
