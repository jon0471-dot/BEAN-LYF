import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";

const source = readFileSync(new URL("../src/browser-companion-state.ts", import.meta.url), "utf8");
const javascript = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const helper = { exports: {} };
new Function("module", "exports", javascript)(helper, helper.exports);
const { normalizeBrowserCompanionRuntimeState } = helper.exports;

test("legacy companion records receive safe runtime defaults", () => {
  assert.deepEqual(normalizeBrowserCompanionRuntimeState({ id: "miso" }), {
    resting: false, interactionCount: 0, lastInteractedAt: null,
  });
});

test("valid runtime state is preserved exactly", () => {
  const value = { id: "miso", resting: true, interactionCount: 42, lastInteractedAt: "2026-12-12T08:00:00.000Z" };
  assert.deepEqual(normalizeBrowserCompanionRuntimeState(value), {
    resting: true, interactionCount: 42, lastInteractedAt: value.lastInteractedAt,
  });
});

test("malformed resting and interaction fields are rejected", () => {
  for (const value of [
    { resting: "false" }, { resting: 0 }, { interactionCount: -1 },
    { interactionCount: 1.5 }, { interactionCount: Number.NaN },
    { interactionCount: Number.MAX_SAFE_INTEGER + 1 },
    { lastInteractedAt: 123 }, { lastInteractedAt: "not-a-date" },
  ]) assert.equal(normalizeBrowserCompanionRuntimeState(value), null);
});

test("null last interaction timestamp is valid for an untouched companion", () => {
  assert.deepEqual(normalizeBrowserCompanionRuntimeState({
    resting: false, interactionCount: 0, lastInteractedAt: null,
  }), { resting: false, interactionCount: 0, lastInteractedAt: null });
});
