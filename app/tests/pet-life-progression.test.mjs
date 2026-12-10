import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";

const source = readFileSync(new URL("../src/pet-life.ts", import.meta.url), "utf8");
const js = ts.transpileModule(source, { compilerOptions: {
  module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
} }).outputText;
const module = { exports: {} };
new Function("module", "exports", js)(module, module.exports);
const {
  defaultPetLife, applyLocalPetAction, normalizePetLifeSnapshot, applyLocalFriendVisit,
  readBrowserJsonArray, readBrowserPetLifeSnapshot, saveBrowserPetLifeSnapshots,
} = module.exports;

test("legacy nested state receives safe defaults and invalid routine ranges", () => {
  const normalized = normalizePetLifeSnapshot({
    ...defaultPetLife(),
    needs: { hunger: 255 },
    routine: { wakeHour: 255, sleepHour: 255, playMinutes: 0 },
  }, "owner");
  assert.deepEqual(normalized.routine, defaultPetLife().routine);
  assert.deepEqual(normalized.needs, { hunger: 100, energy: 88, fun: 82, cleanliness: 96 });
});

test("legacy level, XP, needs, bond and unsupported theme are clamped safely", () => {
  const normalized = normalizePetLifeSnapshot({
    ...defaultPetLife(), level: 75, experience: 9999, bond: 255,
    needs: { hunger: 255, energy: 255, fun: 255, cleanliness: 255 },
    homeTheme: "unexpected",
  });
  assert.equal(normalized.level, 50);
  assert.equal(normalized.experience, 0);
  assert.equal(normalized.bond, 100);
  assert.deepEqual(normalized.needs, { hunger: 100, energy: 100, fun: 100, cleanliness: 100 });
  assert.equal(normalized.homeTheme, "cozy");
});

test("zero level is repaired and XP carries through valid level thresholds", () => {
  const normalized = normalizePetLifeSnapshot({ ...defaultPetLife(), level: 0, experience: 300 });
  assert.equal(normalized.level, 3);
  assert.equal(normalized.experience, 0);
});

test("legacy friends are deduplicated and bounded, with self-links removed", () => {
  const normalized = normalizePetLifeSnapshot({
    ...defaultPetLife(),
    friends: [
      { companionId: "friend", name: "Pip", affinity: 255 },
      { companionId: "friend", name: "Duplicate", affinity: 1 },
      { companionId: "owner", name: "Self", affinity: 80 },
    ],
  }, "owner");
  assert.equal(normalized.friends.length, 1);
  assert.equal(normalized.friends[0].affinity, 100);
});

test("legacy memory and diary collections stay within persistence bounds", () => {
  const memories = Array.from({length:45}, (_, i) => ({id:String(i),text:"memory-"+i,createdAt:"now"}));
  const diary = Array.from({length:95}, (_, i) => ({id:String(i),title:"diary-"+i,detail:"detail",createdAt:"now"}));
  const normalized = normalizePetLifeSnapshot({ ...defaultPetLife(), memories, diary });
  assert.equal(normalized.memories.length, 40);
  assert.equal(normalized.diary.length, 90);
});

test("browser socialization creates a reciprocal friendship and friend visit record", () => {
  const owner = {id:"owner",name:"Miso"};
  const friend = defaultPetLife();
  friend.needs.fun = 50;
  const updated = applyLocalFriendVisit(friend, owner);
  assert.equal(updated.friends[0].companionId, "owner");
  assert.equal(updated.friends[0].affinity, 5);
  assert.equal(updated.needs.fun, 60);
  assert.equal(updated.currentActivity, "visiting a friend");
  assert.equal(updated.diary[0].title, "A friend visited");
  assert.equal(updated.memories[0].text, "Spent time with Miso");
});

test("browser socialization increases an existing reciprocal affinity", () => {
  const friend = defaultPetLife();
  friend.friends = [{companionId:"owner",name:"Miso",affinity:95}];
  const updated = applyLocalFriendVisit(friend, {id:"owner",name:"Miso"});
  assert.equal(updated.friends[0].affinity, 100);
});

test("browser Pet Life pair save restores both prior values when the second write fails", () => {
  const values = new Map([
    ["bean-lyf-life:owner", "old-owner"],
    ["bean-lyf-life:friend", "old-friend"],
  ]);
  let writeCount = 0;
  const storage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => {
      writeCount += 1;
      if (writeCount === 2) throw new Error("quota injected");
      values.set(key, value);
    },
    removeItem: (key) => values.delete(key),
  };
  assert.throws(() => saveBrowserPetLifeSnapshots(storage, [
    {companionId:"owner",snapshot:defaultPetLife()},
    {companionId:"friend",snapshot:defaultPetLife()},
  ]), /quota injected/);
  assert.equal(values.get("bean-lyf-life:owner"), "old-owner");
  assert.equal(values.get("bean-lyf-life:friend"), "old-friend");
});

test("browser Pet Life batch validates duplicate IDs before changing storage", () => {
  const values = new Map([["bean-lyf-life:owner","untouched"]]);
  const storage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key,value) => values.set(key,value),
    removeItem: (key) => values.delete(key),
  };
  assert.throws(() => saveBrowserPetLifeSnapshots(storage, [
    {companionId:"owner",snapshot:defaultPetLife()},
    {companionId:"owner",snapshot:defaultPetLife()},
  ]), /duplicate/);
  assert.equal(values.get("bean-lyf-life:owner"), "untouched");
});

test("browser Pet Life reader normalizes old saves before returning them", () => {
  const values = new Map([["bean-lyf-life:owner", JSON.stringify({
    ...defaultPetLife(), routine:{wakeHour:255,sleepHour:255,playMinutes:0},
  })]]);
  const storage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key,value) => values.set(key,value),
    removeItem: (key) => values.delete(key),
  };
  const restored = readBrowserPetLifeSnapshot(storage, "owner");
  assert.deepEqual(restored.routine, defaultPetLife().routine);
});

test("Pet Life snapshot and companion list commit together", () => {
  const values = new Map([
    ["bean-lyf-life:owner", "old-life"],
    ["bean-lyf-companions", "old-companions"],
  ]);
  let writes = 0;
  const storage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => {
      writes += 1;
      if (writes === 2) throw new Error("quota injected");
      values.set(key, value);
    },
    removeItem: (key) => values.delete(key),
  };

  assert.throws(() => saveBrowserPetLifeSnapshots(
    storage,
    [{ companionId: "owner", snapshot: defaultPetLife() }],
    [{ key: "bean-lyf-companions", value: "new-companions" }],
  ), /quota injected/);
  assert.equal(values.get("bean-lyf-life:owner"), "old-life");
  assert.equal(values.get("bean-lyf-companions"), "old-companions");
});

test("failed companion write removes a newly created Pet Life snapshot", () => {
  const values = new Map();
  let writes = 0;
  const storage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => {
      writes += 1;
      if (writes === 2) throw new Error("quota injected");
      values.set(key, value);
    },
    removeItem: (key) => values.delete(key),
  };

  assert.throws(() => saveBrowserPetLifeSnapshots(
    storage,
    [{ companionId: "new-owner", snapshot: defaultPetLife() }],
    [{ key: "bean-lyf-companions", value: "next-list" }],
  ), /quota injected/);
  assert.equal(values.size, 0);
});

test("multi-key storage validates duplicate and invalid keys before writing", () => {
  const values = new Map([["bean-lyf-life:owner", "untouched"]]);
  let writes = 0;
  const storage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => { writes += 1; values.set(key, value); },
    removeItem: (key) => values.delete(key),
  };

  assert.throws(() => saveBrowserPetLifeSnapshots(
    storage,
    [{ companionId: "owner", snapshot: defaultPetLife() }],
    [{ key: "bean-lyf-life:owner", value: "duplicate" }],
  ), /duplicate key/);
  assert.throws(() => saveBrowserPetLifeSnapshots(
    storage,
    [],
    [{ key: "   ", value: "invalid" }],
  ), /invalid key/);
  assert.equal(writes, 0);
  assert.equal(values.get("bean-lyf-life:owner"), "untouched");
});

test("multi-key writer rejects oversized storage keys before reading storage", () => {
  let reads = 0;
  const storage = {
    getItem: () => { reads += 1; return null; },
    setItem: () => { throw new Error("must not write"); },
    removeItem: () => {},
  };
  assert.throws(() => saveBrowserPetLifeSnapshots(
    storage,
    [],
    [{ key: "k".repeat(513), value: "too-long" }],
  ), /invalid key/);
  assert.equal(reads, 0);
});

test("multi-key rollback proceeds in reverse order after third-write failure", () => {
  const values = new Map([
    ["bean-lyf-life:one", "before-one"],
    ["bean-lyf-life:two", "before-two"],
  ]);
  const writes = [];
  let attempts = 0;
  const storage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => {
      attempts += 1;
      writes.push(["set", key, value]);
      if (attempts === 3) throw new Error("quota injected");
      values.set(key, value);
    },
    removeItem: (key) => { writes.push(["remove", key]); values.delete(key); },
  };

  assert.throws(() => saveBrowserPetLifeSnapshots(storage, [
    { companionId: "one", snapshot: defaultPetLife() },
    { companionId: "two", snapshot: defaultPetLife() },
  ], [{ key: "bean-lyf-companions", value: "new-list" }]), /quota injected/);
  assert.equal(values.get("bean-lyf-life:one"), "before-one");
  assert.equal(values.get("bean-lyf-life:two"), "before-two");
  assert.equal(values.has("bean-lyf-companions"), false);
  assert.deepEqual(writes.filter((entry) => entry[0] === "set").slice(-2).map((entry) => entry[1]), [
    "bean-lyf-life:two",
    "bean-lyf-life:one",
  ]);
});

test("multi-key storage reports incomplete rollback instead of hiding it", () => {
  const values = new Map([["bean-lyf-life:owner", "before"]]);
  let write = 0;
  const storage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => {
      write += 1;
      if (write === 2) throw new Error("quota injected");
      if (write === 3) throw new Error("rollback blocked");
      values.set(key, value);
    },
    removeItem: (key) => values.delete(key),
  };
  assert.throws(() => saveBrowserPetLifeSnapshots(
    storage,
    [{ companionId: "owner", snapshot: defaultPetLife() }],
    [{ key: "bean-lyf-companions", value: "new-list" }],
  ), /rollback was incomplete/);
});

test("multi-key storage reads all original values before its first write", () => {
  const events = [];
  const storage = {
    getItem: (key) => { events.push(["get", key]); return null; },
    setItem: (key, value) => { events.push(["set", key]); },
    removeItem: (key) => { events.push(["remove", key]); },
  };
  saveBrowserPetLifeSnapshots(
    storage,
    [{ companionId: "owner", snapshot: defaultPetLife() }],
    [{ key: "bean-lyf-companions", value: "list" }],
  );
  assert.deepEqual(events.map((event) => event[0]), ["get", "get", "set", "set"]);
});

test("browser JSON array reader returns empty only for a truly missing key", () => {
  const values = new Map();
  const storage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  };
  assert.deepEqual(readBrowserJsonArray(storage, "bean-lyf-companions", Array.isArray), []);
});

test("malformed browser companion JSON is rejected without rewriting original bytes", () => {
  const original = "{broken json";
  const values = new Map([["bean-lyf-companions", original]]);
  let writes = 0;
  const storage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => { writes += 1; values.set(key, value); },
    removeItem: (key) => { writes += 1; values.delete(key); },
  };

  assert.throws(
    () => readBrowserJsonArray(storage, "bean-lyf-companions", (value) =>
      value !== null && typeof value === "object"),
    /original record was preserved/,
  );
  assert.equal(values.get("bean-lyf-companions"), original);
  assert.equal(writes, 0);
});

test("wrong-root-type browser companion data is rejected and preserved", () => {
  const original = JSON.stringify({companions:[]});
  const values = new Map([["bean-lyf-companions", original]]);
  const storage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  };
  assert.throws(
    () => readBrowserJsonArray(storage, "bean-lyf-companions", (value) => typeof value === "string"),
    /must be an array/,
  );
  assert.equal(values.get("bean-lyf-companions"), original);
});

test("invalid companion entries are rejected instead of silently dropping identity data", () => {
  const original = JSON.stringify([{id:"owner",name:"Miso"},null]);
  const values = new Map([["bean-lyf-companions", original]]);
  const storage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  };
  assert.throws(
    () => readBrowserJsonArray(storage, "bean-lyf-companions", (value) =>
      value !== null && typeof value === "object" && "id" in value),
    /item 2 is invalid/,
  );
  assert.equal(values.get("bean-lyf-companions"), original);
});

test("invalid browser storage read keys are rejected before accessing storage", () => {
  let reads = 0;
  const storage = {
    getItem: () => { reads += 1; return null; },
    setItem: () => {},
    removeItem: () => {},
  };
  assert.throws(() => readBrowserJsonArray(storage, " ".repeat(513), () => true), /invalid key/);
  assert.equal(reads, 0);
});

test("duplicate browser companion IDs remain visible for explicit recovery and are not rewritten", () => {
  const original = JSON.stringify([{id:"same"},{id:"same"}]);
  const values = new Map([["bean-lyf-companions", original]]);
  const storage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  };
  const loaded = readBrowserJsonArray(storage, "bean-lyf-companions", (value) =>
    value !== null && typeof value === "object" && "id" in value);
  assert.equal(loaded.length, 2);
  assert.equal(new Set(loaded.map(item => item.id)).size, 1);
  assert.equal(values.get("bean-lyf-companions"), original);
});

test("Pet Life reader rejects a non-object root and preserves its exact bytes", () => {
  const original = JSON.stringify([{level:1,needs:{}}]);
  const values = new Map([["bean-lyf-life:owner", original]]);
  let writes = 0;
  const storage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => { writes += 1; values.set(key, value); },
    removeItem: (key) => { writes += 1; values.delete(key); },
  };
  assert.throws(() => readBrowserPetLifeSnapshot(storage, "owner"), /object root/);
  assert.equal(values.get("bean-lyf-life:owner"), original);
  assert.equal(writes, 0);
});

test("Pet Life reader rejects malformed JSON without changing stored data", () => {
  const original = "{not-json";
  const values = new Map([["bean-lyf-life:owner", original]]);
  const storage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  };
  assert.throws(() => readBrowserPetLifeSnapshot(storage, "owner"), /original snapshot was preserved/);
  assert.equal(values.get("bean-lyf-life:owner"), original);
});

test("Pet Life reader rejects a needs container with the wrong type", () => {
  const original = JSON.stringify({ ...defaultPetLife(), needs: "damaged" });
  const values = new Map([["bean-lyf-life:owner", original]]);
  const storage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  };
  assert.throws(() => readBrowserPetLifeSnapshot(storage, "owner"), /needs.*object/);
  assert.equal(values.get("bean-lyf-life:owner"), original);
});

test("Pet Life reader rejects a routine container with the wrong type", () => {
  const original = JSON.stringify({ ...defaultPetLife(), routine: [] });
  const values = new Map([["bean-lyf-life:owner", original]]);
  const storage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  };
  assert.throws(() => readBrowserPetLifeSnapshot(storage, "owner"), /routine.*object/);
  assert.equal(values.get("bean-lyf-life:owner"), original);
});

test("Pet Life reader rejects non-array memories and diary without deleting source bytes", () => {
  for (const field of ["memories", "diary"]) {
    const original = JSON.stringify({ ...defaultPetLife(), [field]: "damaged" });
    const values = new Map([["bean-lyf-life:owner", original]]);
    const storage = {
      getItem: (key) => values.get(key) ?? null,
      setItem: (key, value) => values.set(key, value),
      removeItem: (key) => values.delete(key),
    };
    assert.throws(() => readBrowserPetLifeSnapshot(storage, "owner"), new RegExp(field));
    assert.equal(values.get("bean-lyf-life:owner"), original);
  }
});

test("Pet Life reader rejects invalid history entries instead of dropping saved records", () => {
  const original = JSON.stringify({
    ...defaultPetLife(),
    memories: [{id:"one",text:"saved"},{id:"two",text:"also saved"},null],
  });
  const values = new Map([["bean-lyf-life:owner", original]]);
  const storage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  };
  assert.throws(() => readBrowserPetLifeSnapshot(storage, "owner"), /valid memory objects/);
  assert.equal(values.get("bean-lyf-life:owner"), original);
});

test("Pet Life reader still accepts partial legacy nested fields and normalizes numeric ranges", () => {
  const legacy = {
    needs: { hunger: 240, energy: 70 },
    routine: { wakeHour: 255, sleepHour: 255, playMinutes: 0 },
  };
  const values = new Map([["bean-lyf-life:owner", JSON.stringify(legacy)]]);
  const storage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  };
  const restored = readBrowserPetLifeSnapshot(storage, "owner");
  assert.equal(restored.needs.hunger, 100);
  assert.equal(restored.needs.energy, 70);
  assert.deepEqual(restored.routine, defaultPetLife().routine);
});

test("Pet Life reader rejects non-string scalar fields without overwriting the snapshot", () => {
  for (const field of ["mood", "routinePhase", "currentActivity", "homeTheme"]) {
    const original = JSON.stringify({ ...defaultPetLife(), [field]: 55 });
    const values = new Map([["bean-lyf-life:owner", original]]);
    const storage = {
      getItem: (key) => values.get(key) ?? null,
      setItem: (key, value) => values.set(key, value),
      removeItem: (key) => values.delete(key),
    };
    assert.throws(() => readBrowserPetLifeSnapshot(storage, "owner"), new RegExp(field));
    assert.equal(values.get("bean-lyf-life:owner"), original);
  }
});

test("Pet Life reader rejects non-string toy identifiers instead of clearing saved toy state", () => {
  for (const field of ["favoriteToy", "lastToyPlayed"]) {
    const original = JSON.stringify({ ...defaultPetLife(), [field]: 42 });
    const values = new Map([["bean-lyf-life:owner", original]]);
    const storage = {
      getItem: (key) => values.get(key) ?? null,
      setItem: (key, value) => values.set(key, value),
      removeItem: (key) => values.delete(key),
    };
    assert.throws(() => readBrowserPetLifeSnapshot(storage, "owner"), new RegExp(field));
    assert.equal(values.get("bean-lyf-life:owner"), original);
  }
});

test("level 50 is a hard XP cap and never accumulates hidden experience", () => {
  const state = defaultPetLife();
  state.level = 50;
  state.experience = 4900;
  const next = applyLocalPetAction(state, "train");
  assert.equal(next.level, 50);
  assert.equal(next.experience, 0);
});

test("reaching level 50 clears overflow XP instead of leaving a misleading progress value", () => {
  const state = defaultPetLife();
  state.level = 49;
  state.experience = 4895;
  const next = applyLocalPetAction(state, "train");
  assert.equal(next.level, 50);
  assert.equal(next.experience, 0);
});

test("level 49 progression still carries XP correctly before the cap", () => {
  const state = defaultPetLife();
  state.level = 49;
  state.experience = 4800;
  const next = applyLocalPetAction(state, "train");
  assert.equal(next.level, 49);
  assert.equal(next.experience, 4814);
});

test("over-cap legacy preview state is normalized to level 50", () => {
  const state = defaultPetLife();
  state.level = 75;
  state.experience = 9900;
  const next = applyLocalPetAction(state, "train");
  assert.equal(next.level, 50);
  assert.equal(next.experience, 0);
  assert.ok(next.unlockedItems.includes("crown"));
  assert.ok(next.unlockedItems.includes("backpack"));
});

test("max-level actions still repair missing level rewards", () => {
  const state = defaultPetLife();
  state.level = 50;
  state.unlockedItems = ["cap", "glasses", "scarf", "bow"];
  const next = applyLocalPetAction(state, "train");
  assert.ok(next.unlockedItems.includes("crown"));
  assert.ok(next.unlockedItems.includes("backpack"));
});
