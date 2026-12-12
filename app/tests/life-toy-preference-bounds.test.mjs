import test from "node:test";
import assert from "node:assert/strict";
import { recordToyPlay, toyRecommendation } from "../src/life-systems/toy-preferences.mjs";

test("toy preference IDs must be canonical", () => {
  assert.throws(() => recordToyPlay({}, " ball "), TypeError);
  assert.throws(() => toyRecommendation({}, [" ball "]), TypeError);
});

test("toy preference records are bounded to 100 distinct toys", () => {
  const plays = Object.fromEntries(Array.from({ length: 100 }, (_, index) => [`toy-${index}`, 1]));
  assert.throws(() => recordToyPlay({ plays }, "new-toy"), /history is full/);
  assert.equal(Object.keys(plays).length, 100);
});

test("existing toy counters still update when the preference map is full", () => {
  const plays = Object.fromEntries(Array.from({ length: 100 }, (_, index) => [`toy-${index}`, 1]));
  assert.equal(recordToyPlay({ plays }, "toy-0").plays["toy-0"], 2);
});

test("toy recommendations reject oversized catalogs and malformed preference maps", () => {
  assert.throws(() => toyRecommendation({}, Array.from({ length: 101 }, (_, i) => `toy-${i}`)), TypeError);
  const plays = Object.fromEntries(Array.from({ length: 101 }, (_, i) => [`toy-${i}`, 1]));
  assert.throws(() => toyRecommendation({ plays }, ["ball"]), TypeError);
});
