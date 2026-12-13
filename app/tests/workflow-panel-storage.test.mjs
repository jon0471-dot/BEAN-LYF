import test from "node:test";
import assert from "node:assert/strict";
import { readWorkflowPanelState, writeWorkflowPanelState } from "../src/workflow-panel-storage.mjs";
class MemoryStorage {
  constructor() { this.values = new Map(); }
  getItem(key) { return this.values.has(key) ? this.values.get(key) : null; }
  setItem(key, value) { this.values.set(key, String(value)); }
}
test("workflow panel state is namespaced and round-trips JSON", () => {
  const previous = globalThis.localStorage; const storage = new MemoryStorage(); globalThis.localStorage = storage;
  try {
    assert.equal(writeWorkflowPanelState("daily-routine", { done: ["water", "play"] }), true);
    assert.deepEqual(readWorkflowPanelState("daily-routine", {}), { done: ["water", "play"] });
    assert.equal(storage.values.has("bean-lyf:workflow-panel:daily-routine"), true);
  } finally { if (previous === undefined) delete globalThis.localStorage; else globalThis.localStorage = previous; }
});
test("invalid identifiers and oversized or corrupted state fail closed", () => {
  const previous = globalThis.localStorage; const storage = new MemoryStorage(); globalThis.localStorage = storage;
  try {
    assert.equal(writeWorkflowPanelState("../pet", { x: 1 }), false);
    assert.equal(readWorkflowPanelState("../pet", "safe"), "safe");
    storage.setItem("bean-lyf:workflow-panel:daily-routine", "{broken");
    assert.deepEqual(readWorkflowPanelState("daily-routine", []), []);
    assert.equal(writeWorkflowPanelState("daily-routine", "x".repeat(70000)), false);
  } finally { if (previous === undefined) delete globalThis.localStorage; else globalThis.localStorage = previous; }
});
