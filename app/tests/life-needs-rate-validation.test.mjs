import test from "node:test";
import assert from "node:assert/strict";
import { simulateNeeds, satisfyNeed } from "../src/life-systems/needs-simulation.mjs";

test("need simulation rejects negative and non-finite rates", () => {
  assert.throws(() => simulateNeeds({ hunger: 50 }, 10, { hunger: -1 }), TypeError);
  assert.throws(() => simulateNeeds({ hunger: 50 }, 10, { fun: Number.NaN }), TypeError);
  assert.throws(() => simulateNeeds({ hunger: 50 }, 10, { energy: Number.POSITIVE_INFINITY }), TypeError);
});

test("need simulation requires record inputs", () => {
  assert.throws(() => simulateNeeds([], 10), TypeError);
  assert.throws(() => simulateNeeds({ hunger: 50 }, 10, []), TypeError);
});

test("need recovery validates input objects and meter names", () => {
  assert.throws(() => satisfyNeed(null, "hunger", 2), TypeError);
  assert.throws(() => satisfyNeed([], "hunger", 2), TypeError);
  assert.throws(() => satisfyNeed({}, "mood", 2), TypeError);
});

test("valid custom decay and bounded recovery stay deterministic", () => {
  assert.equal(simulateNeeds({ hunger: 50 }, 10, { hunger: 0 }).hunger, 50);
  assert.equal(satisfyNeed({ hunger: 95 }, "hunger", 20).hunger, 100);
});

test("need-rate typos are rejected rather than silently ignored", () => {
  assert.throws(() => simulateNeeds({ hunger: 50 }, 10, { hungr: 0 }), TypeError);
});
