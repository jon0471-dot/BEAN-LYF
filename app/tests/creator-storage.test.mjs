import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";

const source = readFileSync(new URL("../src/creator-storage.ts", import.meta.url), "utf8");
const javascript = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const module = { exports: {} };
new Function("module", "exports", javascript)(module, module.exports);
const { readBrowserRecords, writeBrowserBatch } = module.exports;

function memoryStorage(initial = []) {
  const values = new Map(initial);
  return {
    values,
    getItem(key) { return values.get(key) ?? null; },
    setItem(key, value) { values.set(key, value); },
    removeItem(key) { values.delete(key); },
  };
}

const isRecord = (value) => value !== null && typeof value === "object"
  && !Array.isArray(value) && typeof value.id === "string" && typeof value.name === "string";

test("missing browser record returns an empty collection", () => {
  const storage = memoryStorage();
  assert.deepEqual(readBrowserRecords(storage, "characters", isRecord), []);
});

test("valid browser records are returned without mutation", () => {
  const original = JSON.stringify([{id:"char-1",name:"Miso"}]);
  const storage = memoryStorage([["characters", original]]);
  assert.deepEqual(readBrowserRecords(storage, "characters", isRecord), [{id:"char-1",name:"Miso"}]);
  assert.equal(storage.getItem("characters"), original);
});

test("malformed browser JSON is rejected and the original bytes remain untouched", () => {
  const original = "{not-json";
  const storage = memoryStorage([["characters", original]]);
  assert.throws(() => readBrowserRecords(storage, "characters", isRecord), /original data was preserved/);
  assert.equal(storage.getItem("characters"), original);
});

test("wrong root type is rejected rather than treated as an empty collection", () => {
  const original = JSON.stringify({characters:[]});
  const storage = memoryStorage([["characters", original]]);
  assert.throws(() => readBrowserRecords(storage, "characters", isRecord), /not an array/);
  assert.equal(storage.getItem("characters"), original);
});

test("a malformed row rejects the whole collection rather than silently dropping data", () => {
  const original = JSON.stringify([{id:"char-1",name:"Miso"},null]);
  const storage = memoryStorage([["characters", original]]);
  assert.throws(() => readBrowserRecords(storage, "characters", isRecord), /item 2 is invalid/);
  assert.equal(storage.getItem("characters"), original);
});

test("invalid and oversized read keys are rejected before storage access", () => {
  let reads = 0;
  const storage = {
    getItem() { reads += 1; return null; },
    setItem() {},
    removeItem() {},
  };
  assert.throws(() => readBrowserRecords(storage, "   ", isRecord), /key is invalid/);
  assert.throws(() => readBrowserRecords(storage, "k".repeat(513), isRecord), /key is invalid/);
  assert.equal(reads, 0);
});

test("empty write batch does not access storage", () => {
  let calls = 0;
  const storage = {
    getItem() { calls += 1; return null; },
    setItem() { calls += 1; },
    removeItem() { calls += 1; },
  };
  writeBrowserBatch(storage, []);
  assert.equal(calls, 0);
});

test("successful batch writes all keys after reading their previous values", () => {
  const events = [];
  const storage = {
    getItem(key) { events.push(["get", key]); return null; },
    setItem(key, value) { events.push(["set", key, value]); },
    removeItem(key) { events.push(["remove", key]); },
  };
  writeBrowserBatch(storage, [
    {key:"characters",value:"[]"},
    {key:"versions",value:"[]"},
  ]);
  assert.deepEqual(events.map((event) => event[0]), ["get","get","set","set"]);
});

test("invalid, non-string and duplicate write keys are rejected before storage access", () => {
  let calls = 0;
  const storage = {
    getItem() { calls += 1; return null; },
    setItem() { calls += 1; },
    removeItem() { calls += 1; },
  };
  assert.throws(() => writeBrowserBatch(storage, [{key:" ",value:"[]"}]), /invalid key/);
  assert.throws(() => writeBrowserBatch(storage, [{key:"x",value:42}]), /non-string value/);
  assert.throws(() => writeBrowserBatch(storage, [
    {key:"characters",value:"[]"},
    {key:"characters",value:"[]"},
  ]), /duplicate key/);
  assert.equal(calls, 0);
});

test("a second-key quota failure restores the first key and preserves the old second key", () => {
  const storage = memoryStorage([["characters","old-characters"],["versions","old-versions"]]);
  let writes = 0;
  const setItem = storage.setItem.bind(storage);
  storage.setItem = (key, value) => {
    writes += 1;
    if (writes === 2) throw new Error("quota injected");
    setItem(key, value);
  };

  assert.throws(() => writeBrowserBatch(storage, [
    {key:"characters",value:"new-characters"},
    {key:"versions",value:"new-versions"},
  ]), /quota injected/);
  assert.equal(storage.getItem("characters"), "old-characters");
  assert.equal(storage.getItem("versions"), "old-versions");
});

test("failed multi-key batch removes newly created keys during rollback", () => {
  const storage = memoryStorage();
  let writes = 0;
  storage.setItem = (key, value) => {
    writes += 1;
    if (writes === 2) throw new Error("quota injected");
    storage.values.set(key, value);
  };
  assert.throws(() => writeBrowserBatch(storage, [
    {key:"characters",value:"new"},
    {key:"versions",value:"new"},
  ]), /quota injected/);
  assert.equal(storage.values.size, 0);
});

test("rollback runs in reverse write order", () => {
  const events = [];
  const previous = new Map([["a","old-a"],["b","old-b"]]);
  let writes = 0;
  const storage = {
    getItem(key) { return previous.get(key) ?? null; },
    setItem(key, value) {
      writes += 1;
      events.push(["set",key,value]);
      if (writes === 3) throw new Error("quota injected");
      previous.set(key,value);
    },
    removeItem(key) { events.push(["remove",key]); previous.delete(key); },
  };
  assert.throws(() => writeBrowserBatch(storage, [
    {key:"a",value:"new-a"},
    {key:"b",value:"new-b"},
    {key:"c",value:"new-c"},
  ]), /quota injected/);
  assert.deepEqual(events.filter((entry) => entry[0] === "set").slice(-2).map((entry) => entry[1]), ["b","a"]);
  assert.equal(previous.get("a"), "old-a");
  assert.equal(previous.get("b"), "old-b");
});

test("incomplete rollback is reported explicitly", () => {
  const values = new Map([["characters","old"]]);
  let writes = 0;
  const storage = {
    getItem(key) { return values.get(key) ?? null; },
    setItem(key, value) {
      writes += 1;
      if (writes === 2) throw new Error("quota injected");
      if (writes === 3) throw new Error("rollback blocked");
      values.set(key, value);
    },
    removeItem(key) { values.delete(key); },
  };
  assert.throws(() => writeBrowserBatch(storage, [
    {key:"characters",value:"new"},
    {key:"versions",value:"new"},
  ]), /rollback was incomplete/);
});

test("browser creator version gate rejects stale edits and preserves the profile", () => {
  const { assertCreatorVersionTransition } = module.exports;
  const current = { id: "character-1", currentVersion: 3, createdAt: "2026-12-08T00:00:00.000Z", updatedAt: "2026-12-10T00:00:00.000Z" };
  const history = [1, 2, 3].map((version) => ({ characterId: "character-1", version }));
  assert.throws(() => assertCreatorVersionTransition(current, { ...current, currentVersion: 2 }, history), /stale character edit/);
  assert.throws(() => assertCreatorVersionTransition(current, { ...current, id: "other", currentVersion: 4 }, history), /identity is immutable/);
  assert.throws(() => assertCreatorVersionTransition(current, { ...current, currentVersion: 4, createdAt: "2026-12-09T00:00:00.000Z" }, history), /createdAt is immutable/);
  assert.throws(() => assertCreatorVersionTransition(current, { ...current, currentVersion: 4, updatedAt: "2026-12-09T23:59:59.000Z" }, history), /cannot move backwards/);
});

test("browser creator version gate rejects duplicate history identity and enforces version one on create", () => {
  const { assertCreatorVersionTransition } = module.exports;
  const next = { id: "character-1", currentVersion: 1, createdAt: "2026-12-08T00:00:00.000Z", updatedAt: "2026-12-08T00:00:00.000Z" };
  assert.throws(() => assertCreatorVersionTransition(null, { ...next, currentVersion: 2 }, []), /begin at version 1/);
  assert.throws(() => assertCreatorVersionTransition(null, next, [{ characterId: next.id, version: 1 }]), /orphaned creator version history/);
  assert.throws(() => assertCreatorVersionTransition(
    { ...next },
    { ...next, currentVersion: 2, updatedAt: "2026-12-08T01:00:00.000Z" },
    [{ characterId: next.id, version: 2 }],
  ), /already exists/);
  assert.doesNotThrow(() => assertCreatorVersionTransition({ ...next }, { ...next, currentVersion: 2, updatedAt: "2026-12-08T01:00:00.000Z" }, [{ characterId: next.id, version: 1 }]));
});


test("brief updates preserve immutable creation identity and reject reviewed state", () => {
  const { assertCreatorBriefUpdate } = module.exports;
  const current = { id: "brief-1", createdAt: "2026-12-08T00:00:00.000Z", updatedAt: "2026-12-09T00:00:00.000Z", state: "draft" };
  assert.doesNotThrow(() => assertCreatorBriefUpdate(current, { ...current, updatedAt: "2026-12-10T00:00:00.000Z", state: "ready_for_review" }));
  assert.throws(() => assertCreatorBriefUpdate(current, { ...current, id: "other" }), /identity is immutable/);
  assert.throws(() => assertCreatorBriefUpdate(current, { ...current, createdAt: "2026-12-09T00:00:00.000Z" }), /createdAt is immutable/);
  assert.throws(() => assertCreatorBriefUpdate(current, { ...current, updatedAt: "2026-12-08T23:59:00.000Z" }), /cannot move backwards/);
  assert.throws(() => assertCreatorBriefUpdate({ ...current, state: "approved" }, { ...current, state: "draft" }), /cannot be overwritten/);
});

test("reviewed creator briefs cannot be deleted from browser preview", () => {
  const { assertCreatorBriefDeletable } = module.exports;
  assert.doesNotThrow(() => assertCreatorBriefDeletable({ id: "draft", state: "draft" }));
  assert.doesNotThrow(() => assertCreatorBriefDeletable({ id: "pending", state: "ready_for_review" }));
  assert.throws(() => assertCreatorBriefDeletable({ id: "approved", state: "approved" }), /only an unreviewed/);
  assert.throws(() => assertCreatorBriefDeletable({ id: "rejected", state: "rejected" }), /only an unreviewed/);
});


test("duplicate Creator record IDs reject the entire collection without rewriting bytes", () => {
  const original = JSON.stringify([{ id: "character-1" }, { id: "character-1" }]);
  const storage = memoryStorage([["characters", original]]);
  assert.throws(() => readBrowserRecords(storage, "characters", () => true), /duplicate identities/);
  assert.equal(storage.getItem("characters"), original);
});

test("duplicate character/version composite identities reject the entire history", () => {
  const original = JSON.stringify([
    { characterId: "character-1", version: 2 },
    { characterId: "character-1", version: 2 },
  ]);
  const storage = memoryStorage([["versions", original]]);
  assert.throws(() => readBrowserRecords(storage, "versions", () => true), /duplicate character version identities/);
  assert.equal(storage.getItem("versions"), original);
});

test("same version number remains valid for different character identities", () => {
  const original = JSON.stringify([
    { characterId: "character-1", version: 1 },
    { characterId: "character-2", version: 1 },
  ]);
  const storage = memoryStorage([["versions", original]]);
  assert.equal(readBrowserRecords(storage, "versions", () => true).length, 2);
  assert.equal(storage.getItem("versions"), original);
});
