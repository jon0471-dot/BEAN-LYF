import test from "node:test";
import assert from "node:assert/strict";
import { simulateNeeds, satisfyNeed } from "../src/life-systems/needs-simulation.mjs";

test("needs simulation rejects supplied NaN and out-of-range meters instead of replacing them", () => {
  assert.throws(() => simulateNeeds({ hunger: Number.NaN }, 1), /hunger meter/);
  assert.throws(() => simulateNeeds({ energy: 101 }, 1), /energy meter/);
  assert.throws(() => satisfyNeed({ fun: -1 }, "fun", 5), /fun meter/);
});

test("needs simulation preserves fractional decay precision and meter bounds", () => {
  const next = simulateNeeds({ hunger: 98, energy: 50, fun: 10, cleanliness: 90 }, 1);
  assert.equal(next.hunger, 97.78);
  assert.equal(next.energy, 49.88);
  for (const value of Object.values(next)) {
    assert.equal(Number.isFinite(value), true);
    assert.ok(value >= 0 && value <= 100);
  }
});

test("needs simulation preserves partial legacy defaults and validates rate keys", () => {
  assert.equal(simulateNeeds({}, 0).hunger, 50);
  assert.throws(() => simulateNeeds({}, 1, { hungr: 0 }), TypeError);
});

test("need recovery clamps while preserving the helper's fractional behavior", () => {
  assert.equal(satisfyNeed({ hunger: 99 }, "hunger", 0.5).hunger, 99.5);
});
