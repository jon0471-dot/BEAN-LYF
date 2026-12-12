import test from "node:test";
import assert from "node:assert/strict";
import { applyBondEvent } from "../src/life-systems/bond-progression.mjs";

test("bond events reject safe integers that cannot be represented as JavaScript dates", () => {
  assert.throws(() => applyBondEvent(50, "pet", Number.MAX_SAFE_INTEGER), TypeError);
  assert.throws(() => applyBondEvent(50, "pet", -1), TypeError);
});

test("bond events accept valid epoch timestamps and preserve gain values", () => {
  const result = applyBondEvent(50, "play", 1);
  assert.equal(result.score, 53);
  assert.equal(result.recordedAt, 1);
});

test("bond event timestamps stay immutable inputs", () => {
  const date = Date.UTC(2026, 11, 12);
  assert.equal(applyBondEvent(79, "greet", date).tier, "soulmate");
});
