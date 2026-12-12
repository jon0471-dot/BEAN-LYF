import test from "node:test";
import assert from "node:assert/strict";
import { scoreHomeEnvironment, placeFurniture } from "../src/life-systems/home-environment.mjs";

test("home scoring rejects more than the six supported furniture slots", () => {
  assert.throws(() => scoreHomeEnvironment({ theme: "cozy", furniture: Array(7).fill("bed") }, { energy: 20 }), TypeError);
});

test("home scoring rejects duplicate stored furniture identities", () => {
  assert.throws(() => scoreHomeEnvironment({ theme: "cozy", furniture: ["bed", "bed"] }, { energy: 20 }), TypeError);
});

test("home scoring rejects inherited and malformed state containers", () => {
  assert.throws(() => scoreHomeEnvironment([], { energy: 20 }), TypeError);
  assert.throws(() => scoreHomeEnvironment({ theme: "cozy", furniture: ["bed"] }, []), TypeError);
});

test("valid furniture scoring and placement preserve the catalog", () => {
  assert.ok(scoreHomeEnvironment({ theme: "cozy", furniture: ["bed", "lamp"] }, { energy: 10 }).comfort > 50);
  assert.deepEqual(placeFurniture(["bed"], "rug"), ["bed", "rug"]);
});
