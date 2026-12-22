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

test("browser companion validator accepts the full manual creation field limits", () => {
  const longest = validCompanion("long-fields");
  longest.appearance = "a".repeat(1200);
  longest.personality = "p".repeat(500);
  longest.purpose = "u".repeat(500);
  assert.equal(isBrowserCompanionRecord(longest), true);

  for (const [field, value] of [
    ["appearance", "a".repeat(1201)],
    ["personality", "p".repeat(501)],
    ["purpose", "u".repeat(501)],
  ]) {
    assert.equal(
      isBrowserCompanionRecord({ ...longest, [field]: value }),
      false,
      `${field} must reject values above the manual creation limit`,
    );
  }
});

test("maximum-length browser companion records remain editable after a reload", () => {
  const longest = validCompanion("long-fields");
  longest.appearance = "a".repeat(1200);
  longest.personality = "p".repeat(500);
  longest.purpose = "u".repeat(500);
  const storage = memoryStorage(JSON.stringify([longest]));

  updateBrowserCompanionRecord(storage, "long-fields", (record) => ({
    ...record,
    resting: true,
    interactionCount: Number(record.interactionCount) + 1,
  }));

  const saved = JSON.parse(storage.getItem("bean-lyf-companions"));
  assert.equal(saved[0].appearance.length, 1200);
  assert.equal(saved[0].personality.length, 500);
  assert.equal(saved[0].purpose.length, 500);
  assert.equal(saved[0].resting, true);
  assert.equal(saved[0].interactionCount, 2);
});

test("main UI, companion helper and native save command share the same field limits", () => {
  const mainSource = readFileSync(new URL("../src/main.ts", import.meta.url), "utf8");
  const rustSource = readFileSync(new URL("../src-tauri/src/lib.rs", import.meta.url), "utf8");

  assert.match(mainSource, /maxlength="14000"/);
  assert.match(mainSource, /boundedString\\(draft\\.appearance, 1200\\)/);
  assert.match(mainSource, /boundedString\\(draft\\.personality, 500\\)/);
  assert.match(mainSource, /boundedString\\(draft\\.purpose, 500\\)/);
  assert.match(mainSource, /boundedString\(item\.appearance, 1200\)/);
  assert.match(mainSource, /boundedString\(item\.personality, 500\)/);
  assert.match(mainSource, /boundedString\(item\.purpose, 500\)/);

  assert.match(source, /boundedString\(item\.appearance, 1200\)/);
  assert.match(source, /boundedString\(item\.personality, 500\)/);
  assert.match(source, /boundedString\(item\.purpose, 500\)/);

  assert.match(rustSource, /bounded_text\(draft\.appearance, "appearance", 1200\)/);
  assert.match(rustSource, /bounded_text\(draft\.personality, "personality", 500\)/);
  assert.match(rustSource, /bounded_text\(draft\.purpose, "purpose", 500\)/);
});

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
  assert.throws(() => updateBrowserCompanionRecord(storage, "one", (item) => item), /must be an array/);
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

test("browser interaction counters saturate at the largest safe integer", () => {
  const { incrementInteractionCount } = helperModule.exports;
  assert.equal(incrementInteractionCount(undefined), 1);
  assert.equal(incrementInteractionCount(-1), 1);
  assert.equal(incrementInteractionCount(4), 5);
  assert.equal(incrementInteractionCount(Number.MAX_SAFE_INTEGER - 1), Number.MAX_SAFE_INTEGER);
  assert.equal(incrementInteractionCount(Number.MAX_SAFE_INTEGER), Number.MAX_SAFE_INTEGER);
  assert.equal(incrementInteractionCount(Number.MAX_SAFE_INTEGER + 1), 1);
});

test("recording an interaction at the maximum browser count remains persistable", () => {
  const original = JSON.stringify([validCompanion("max", "Max")]);
  const storage = memoryStorage(original);
  updateBrowserCompanionRecord(storage, "max", (record) => ({
    ...record,
    interactionCount: helperModule.exports.incrementInteractionCount(Number.MAX_SAFE_INTEGER),
  }));
  const saved = JSON.parse(storage.getItem("bean-lyf-companions"));
  assert.equal(saved[0].interactionCount, Number.MAX_SAFE_INTEGER);
});

test("companion updates cannot replace the target record's immutable ID", () => {
  const original = JSON.stringify([validCompanion("one"), validCompanion("two", "Pip")]);
  const storage = memoryStorage(original);
  assert.throws(
    () => updateBrowserCompanionRecord(storage, "one", (record) => ({ ...record, id: "two" })),
    /cannot change identity/,
  );
  assert.equal(storage.getItem("bean-lyf-companions"), original);
});
