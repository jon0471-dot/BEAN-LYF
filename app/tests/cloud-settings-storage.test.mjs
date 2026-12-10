import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";

const source = readFileSync(new URL("../src/cloud-settings-storage.ts", import.meta.url), "utf8");
const javascript = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const module = { exports: {} };
new Function("module", "exports", javascript)(module, module.exports);
const { readCloudSettings, writeCloudSettings } = module.exports;

const defaults = {
  openOnPetClick: true,
  historyConsent: false,
  closeOnBlur: true,
  preferredSide: "auto",
};
function memoryStorage(value) {
  const values = new Map(value === undefined ? [] : [["cloud", value]]);
  return {
    values,
    getItem(key) { return values.get(key) ?? null; },
    setItem(key, encoded) { values.set(key, encoded); },
  };
}

test("missing preferences return defaults and allow future saving", () => {
  const result = readCloudSettings(memoryStorage(), "cloud", defaults);
  assert.deepEqual(result.settings, defaults);
  assert.equal(result.healthy, true);
});

test("partial legacy preferences receive defaults for missing fields", () => {
  const result = readCloudSettings(memoryStorage(JSON.stringify({historyConsent:true})), "cloud", defaults);
  assert.equal(result.healthy, true);
  assert.deepEqual(result.settings, {...defaults, historyConsent:true});
});

test("malformed JSON is rejected and remains untouched", () => {
  const original = "{bad json";
  const storage = memoryStorage(original);
  const result = readCloudSettings(storage, "cloud", defaults);
  assert.equal(result.healthy, false);
  assert.equal(storage.getItem("cloud"), original);
  assert.throws(
    () => writeCloudSettings(storage, "cloud", result.settings, result.preservedFields, result.healthy),
    /unreadable/,
  );
  assert.equal(storage.getItem("cloud"), original);
});

test("wrong root data type is rejected and remains untouched", () => {
  const original = JSON.stringify(["left"]);
  const storage = memoryStorage(original);
  const result = readCloudSettings(storage, "cloud", defaults);
  assert.equal(result.healthy, false);
  assert.equal(storage.getItem("cloud"), original);
});

test("wrong boolean field type is rejected and original remains untouched", () => {
  const original = JSON.stringify({historyConsent:"yes"});
  const storage = memoryStorage(original);
  const result = readCloudSettings(storage, "cloud", defaults);
  assert.equal(result.healthy, false);
  assert.match(result.error, /historyConsent/);
  assert.equal(storage.getItem("cloud"), original);
});

test("invalid preferred side is rejected and original remains untouched", () => {
  const original = JSON.stringify({preferredSide:"middle"});
  const storage = memoryStorage(original);
  const result = readCloudSettings(storage, "cloud", defaults);
  assert.equal(result.healthy, false);
  assert.match(result.error, /preferredSide/);
  assert.equal(storage.getItem("cloud"), original);
});

test("future unknown fields are preserved when known preferences are saved", () => {
  const original = JSON.stringify({openOnPetClick:false,futureAnimation:"soft"});
  const storage = memoryStorage(original);
  const result = readCloudSettings(storage, "cloud", defaults);
  assert.equal(result.healthy, true);
  writeCloudSettings(storage, "cloud", {...result.settings,historyConsent:true}, result.preservedFields);
  assert.deepEqual(JSON.parse(storage.getItem("cloud")), {
    openOnPetClick:false,
    historyConsent:true,
    closeOnBlur:true,
    preferredSide:"auto",
    futureAnimation:"soft",
  });
});

test("read storage access failure is reported without trying to overwrite", () => {
  let writes = 0;
  const storage = {
    getItem() { throw new Error("blocked storage"); },
    setItem() { writes += 1; },
  };
  const result = readCloudSettings(storage, "cloud", defaults);
  assert.equal(result.healthy, false);
  assert.match(result.error, /blocked storage/);
  assert.equal(writes, 0);
});

test("write storage quota failure propagates to the caller", () => {
  const storage = { getItem() { return null; }, setItem() { throw new Error("quota"); } };
  assert.throws(() => writeCloudSettings(storage, "cloud", defaults), /quota/);
});

test("invalid write keys and invalid setting values are rejected before write", () => {
  let writes = 0;
  const storage = { getItem() { return null; }, setItem() { writes += 1; } };
  assert.throws(() => writeCloudSettings(storage, " ", defaults), /key is invalid/);
  assert.throws(() => writeCloudSettings(storage, "cloud", {...defaults,historyConsent:"yes"}), /invalid known preference/);
  assert.equal(writes, 0);
});
