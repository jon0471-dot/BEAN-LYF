import test from "node:test";
import assert from "node:assert/strict";
import { deriveMood, moodCareHint } from "../src/life-systems/mood-engine.mjs";
test("mood engine rejects negative, over-range and non-finite need meters", () => {
  for (const patch of [{ hunger: -1 }, { energy: 101 }, { fun: Number.NaN }, { cleanliness: Number.POSITIVE_INFINITY }]) {
    assert.throws(() => deriveMood({ hunger: 50, energy: 50, fun: 50, cleanliness: 50, ...patch }), TypeError);
  }
});
test("mood engine rejects array-shaped and missing needs", () => {
  assert.throws(() => deriveMood([]), TypeError);
  assert.throws(() => deriveMood({ hunger: 50 }), TypeError);
});
test("valid mood derivation remains deterministic", () => {
  const result = deriveMood({ hunger: 10, energy: 80, fun: 80, cleanliness: 80 });
  assert.equal(result.mood, "hungry");
  assert.equal(result.reason, "hunger");
  assert.match(moodCareHint(result), /meal/);
});
test("care hints reject unknown mood payloads", () => {
  assert.throws(() => moodCareHint(null), TypeError);
  assert.throws(() => moodCareHint({ mood: "unknown" }), TypeError);
});
