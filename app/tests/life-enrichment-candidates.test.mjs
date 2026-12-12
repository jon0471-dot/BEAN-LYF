import test from "node:test";
import assert from "node:assert/strict";
import { chooseEnrichment, recordEnrichment } from "../src/life-systems/enrichment-rotation.mjs";

test("enrichment refuses an empty valid candidate pool", () => {
  assert.throws(() => chooseEnrichment([], [], { fun: 10 }), TypeError);
  assert.throws(() => chooseEnrichment([], [null, {}, { id: "" }], { fun: 10 }), TypeError);
});

test("enrichment falls back to valid candidates when every activity is recent", () => {
  const result = chooseEnrichment([{ activity: "ball" }], [{ id: "ball" }], { fun: 10 }, 0);
  assert.equal(result.activity.id, "ball");
});

test("enrichment rejects invalid seed and input collections", () => {
  assert.throws(() => chooseEnrichment({}, [{ id: "ball" }], {}, 0), TypeError);
  assert.throws(() => chooseEnrichment([], [{ id: "ball" }], {}, Number.NaN), TypeError);
});

test("enrichment history retention is capped to protect bounded local state", () => {
  assert.throws(() => recordEnrichment([], "ball", 201), TypeError);
  assert.throws(() => recordEnrichment([], "x".repeat(129), 1), TypeError);
});
