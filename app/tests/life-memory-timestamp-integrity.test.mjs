import test from "node:test";
import assert from "node:assert/strict";
import { rankMemories, pruneMemories } from "../src/life-systems/memory-recall.mjs";

test("memory ranking rejects NaN and infinite timestamps", () => {
  assert.throws(() => rankMemories([{ text: "garden", createdAt: Number.NaN }], "garden"), TypeError);
  assert.throws(() => rankMemories([{ text: "garden", createdAt: Number.POSITIVE_INFINITY }], "garden"), TypeError);
});

test("memory pruning rejects invalid timestamps but allows timestamp-only legacy records", () => {
  assert.throws(() => pruneMemories([{ text: "bad", createdAt: -1 }]), TypeError);
  assert.deepEqual(pruneMemories([{ createdAt: 1 }], 1), [{ createdAt: 1 }]);
});

test("valid memories retain relevance and recency ranking", () => {
  const results = rankMemories([
    { text: "garden", createdAt: 1 },
    { text: "garden walk", createdAt: 2 },
  ], "garden");
  assert.equal(results[0].createdAt, 2);
  assert.equal(pruneMemories(results, 1).length, 1);
});
