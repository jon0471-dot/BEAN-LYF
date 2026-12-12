import test from "node:test";
import assert from "node:assert/strict";
import { recordPreference, preferenceWeight } from "../src/life-systems/creature-preferences.mjs";
test("preference maps reject a 201st learned signal without dropping existing scores", () => {
  const scores = Object.fromEntries(Array.from({ length: 200 }, (_, i) => [`signal-${i}`, 1]));
  assert.throws(() => recordPreference({ scores }, "new-signal"), /history is full/);
  assert.equal(Object.keys(scores).length, 200);
});
test("preference maps reject non-canonical persisted and new signal keys", () => {
  assert.throws(() => recordPreference({ scores: { " play ": 1 } }, "play"), TypeError);
  assert.throws(() => recordPreference({}, " play "), TypeError);
});
test("existing signals remain learnable when the map is full", () => {
  const scores = Object.fromEntries(Array.from({ length: 200 }, (_, i) => [`signal-${i}`, 1]));
  const next = recordPreference({ scores }, "signal-0", 2);
  assert.equal(preferenceWeight(next, "signal-0"), 3);
  assert.equal(Object.keys(next.scores).length, 200);
});
