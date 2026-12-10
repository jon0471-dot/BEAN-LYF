import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";

const source = readFileSync(new URL("../src/companion-storage.ts", import.meta.url), "utf8");
const javascript = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const petSource = readFileSync(new URL("../src/pet-life.ts", import.meta.url), "utf8");
const petJavascript = ts.transpileModule(petSource, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const petModule = { exports: {} };
new Function("module", "exports", petJavascript)(petModule, petModule.exports);
const originalRequire = globalThis.require;
const helperModule = { exports: {} };
const mockedRequire = (name) => {
  if (name === "./pet-life") return petModule.exports;
  throw new Error("Unexpected module: " + name);
};
new Function("module", "exports", "require", javascript)(helperModule, helperModule.exports, mockedRequire);
const { isBrowserCompanionRecord, updateBrowserCompanionRecord } = helperModule.exports;

function validCompanion(id, name = "Miso") {
  return {
    id, name, appearance: "cloud fox", personality: "gentle", purpose: "company",
    accent: "#c99b52", isActive: true, createdAt: "2026-12-10T00:00:00.000Z",
    updatedAt: "2026-12-10T00:00:00.000Z", resting: false, interactionCount: 1,
    lastInteractedAt: null, customField: "keep-this",
  };
}
function memoryStorage(encoded) {
  const values = new Map(encoded === undefined ? [] : [["bean-lyf-companions", encoded]]);
  return {
    values,
    getItem(key) { return values.get(key) ?? null; },
    setItem(key, value) { values.set(key, value); },
    removeItem(key) { values.delete(key); },
  };
}

test("companion validator accepts existing valid record shape and optional fields", () => {
  assert.equal(isBrowserCompanionRecord(validCompanion("one")), true);
  const legacy = validCompanion("legacy");
  delete legacy.resting;
  delete legacy.interactionCount;
  delete legacy.lastInteractedAt;
  assert.equal(isBrowserCompanionRecord(legacy), true);
});

test("companion validator rejects invalid identity and optional-state types", () => {
  for (const patch of [
    {id:""},
    {name:9},
    {accent:"gold"},
    {isActive:"yes"},
    {resting:"false"},
    {interactionCount:-1},
    {interactionCount:1.5},
    {lastInteractedAt:42},
  ]) {
    assert.equal(isBrowserCompanionRecord({...validCompanion("one"),...patch}), false);
  }
});

test("companion behavior update preserves unrelated records and unknown valid fields", () => {
  const original = JSON.stringify([validCompanion("one"), validCompanion("two","Pip")]);
  const storage = memoryStorage(original);
  updateBrowserCompanionRecord(storage, "one", (record) => ({
    ...record, resting: true, interactionCount: Number(record.interactionCount) + 1,
  }));
  const saved = JSON.parse(storage.getItem("bean-lyf-companions"));
  assert.equal(saved.length, 2);
  assert.equal(saved[0].resting, true);
  assert.equal(saved[0].interactionCount, 2);
  assert.equal(saved[0].customField, "keep-this");
  assert.equal(saved[1].id, "two");
});

test("malformed JSON is rejected and original companion bytes are preserved", () => {
  const original = "{broken";
  const storage = memoryStorage(original);
  assert.throws(() => updateBrowserCompanionRecord(storage, "one", (item) => item), /valid JSON/);
  assert.equal(storage.getItem("bean-lyf-companions"), original);
});

test("wrong root type is rejected and original companion data is preserved", () => {
  const original = JSON.stringify({companions:[]});
  const storage = memoryStorage(original);
  assert.throws(() => updateBrowserCompanionRecord(storage, "one", (item) => item), /not an array/);
  assert.equal(storage.getItem("bean-lyf-companions"), original);
});

test("invalid record and duplicate IDs are rejected without rewriting the list", () => {
  const bad = JSON.stringify([validCompanion("one"), null]);
  const badStorage = memoryStorage(bad);
  assert.throws(() => updateBrowserCompanionRecord(badStorage, "one", (item) => item), /item 2 is invalid/);
  assert.equal(badStorage.getItem("bean-lyf-companions"), bad);

  const duplicate = JSON.stringify([validCompanion("one"), validCompanion("one","duplicate")]);
  const duplicateStorage = memoryStorage(duplicate);
  assert.throws(() => updateBrowserCompanionRecord(duplicateStorage, "one", (item) => item), /duplicate identities/);
  assert.equal(duplicateStorage.getItem("bean-lyf-companions"), duplicate);
});

test("missing companion IDs and invalid updates do not alter saved bytes", () => {
  const original = JSON.stringify([validCompanion("one")]);
  const storage = memoryStorage(original);
  assert.throws(() => updateBrowserCompanionRecord(storage, "missing", (item) => item), /not found/);
  assert.throws(() => updateBrowserCompanionRecord(storage, "one", (item) => ({...item, accent:"invalid"})), /identity validation/);
  assert.equal(storage.getItem("bean-lyf-companions"), original);
});

test("quota failure leaves the existing companion list unchanged", () => {
  const original = JSON.stringify([validCompanion("one")]);
  const storage = memoryStorage(original);
  storage.setItem = () => { throw new Error("quota injected"); };
  assert.throws(() => updateBrowserCompanionRecord(storage, "one", (item) => ({...item, resting:true})), /quota injected/);
  assert.equal(storage.getItem("bean-lyf-companions"), original);
});

test("missing companion list is not silently initialized by a behavior update", () => {
  const storage = memoryStorage();
  assert.throws(() => updateBrowserCompanionRecord(storage, "one", (item) => item), /not found/);
  assert.equal(storage.getItem("bean-lyf-companions"), null);
});
