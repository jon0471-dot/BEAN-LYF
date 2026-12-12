import test from "node:test";
import assert from "node:assert/strict";
import { rankMemories, pruneMemories } from "../src/life-systems/memory-recall.mjs";

test("memory search accepts the ISO timestamps used by Pet Life snapshots", () => {
  const memories = [
    { text: "garden walk", createdAt: "2026-12-11T10:00:00.000Z" },
    { text: "garden snack", createdAt: "2026-12-12T10:00:00.000Z" },
  ];
  assert.equal(rankMemories(memories, "garden")[0].createdAt, "2026-12-12T10:00:00.000Z");
});

test("memory search continues to accept safe numeric legacy timestamps", () => {
  assert.equal(rankMemories([{ text: "garden", createdAt: 10 }], "garden").length, 1);
});

test("memory retention rejects invalid timestamps and requests above its cap", () => {
  assert.throws(() => pruneMemories([{ createdAt: "invalid" }]), TypeError);
  assert.throws(() => pruneMemories([], 201), TypeError);
});

test("memory retention sorts mixed supported timestamps deterministically", () => {
  const result = pruneMemories([
    { createdAt: 10 }, { createdAt: "2026-12-12T10:00:00.000Z" },
  ], 2);
  assert.equal(result[0].createdAt, "2026-12-12T10:00:00.000Z");
});
