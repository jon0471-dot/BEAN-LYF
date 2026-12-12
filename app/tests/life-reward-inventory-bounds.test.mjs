import test from "node:test";
import assert from "node:assert/strict";
import { grantReward, equipReward } from "../src/life-systems/reward-inventory.mjs";

test("reward inventory rejects IDs with surrounding whitespace", () => {
  assert.throws(() => grantReward([], " star "), TypeError);
  assert.throws(() => grantReward([{ id: " star ", quantity: 1 }], "star"), TypeError);
});

test("reward inventory refuses a new 501st item without dropping existing entries", () => {
  const inventory = Array.from({ length: 500 }, (_, index) => ({ id: `item-${index}`, quantity: 1 }));
  assert.throws(() => grantReward(inventory, "new-item"), /inventory is full/);
  assert.equal(inventory.length, 500);
});

test("reward inventory still stacks an existing item at capacity", () => {
  const inventory = Array.from({ length: 500 }, (_, index) => ({ id: `item-${index}`, quantity: 1 }));
  const next = grantReward(inventory, "item-0", 2);
  assert.equal(next.length, 500);
  assert.equal(next.find((item) => item.id === "item-0").quantity, 3);
});

test("equipment rejects prototype-like slot names", () => {
  assert.throws(() => equipReward([{ id: "hat", quantity: 1 }], {}, "hat", "constructor"), /slot is invalid/);
  assert.throws(() => equipReward([{ id: "hat", quantity: 1 }], {}, "hat", "prototype"), /slot is invalid/);
});
