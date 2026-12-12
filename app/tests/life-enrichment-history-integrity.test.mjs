import test from "node:test";
import assert from "node:assert/strict";
import { chooseEnrichment, recordEnrichment } from "../src/life-systems/enrichment-rotation.mjs";

test("enrichment rejects duplicate candidate identities", () => {
  assert.throws(() => chooseEnrichment([], [{ id: "ball" }, { id: "ball" }], { fun: 10 }), /duplicate enrichment/);
});

test("enrichment rejects malformed persisted activity history", () => {
  assert.throws(() => chooseEnrichment([{ activity: " " }], [{ id: "ball" }], { fun: 10 }), TypeError);
  assert.throws(() => recordEnrichment([{ activity: null }], "ball"), TypeError);
});

test("enrichment requires canonical bounded activity IDs", () => {
  assert.throws(() => chooseEnrichment([], [{ id: " ball " }], {}, 0), TypeError);
  assert.throws(() => recordEnrichment([], "x".repeat(129)), TypeError);
});

test("enrichment retains recent-activity avoidance for valid histories", () => {
  const result = chooseEnrichment([{ activity: "ball" }], [{ id: "ball" }, { id: "puzzle" }], { fun: 10 }, 0);
  assert.equal(result.activity.id, "puzzle");
});
