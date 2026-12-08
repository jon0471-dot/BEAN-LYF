import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";
const source = readFileSync(new URL("../src/creator-model.ts", import.meta.url), "utf8");
const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const loaded = { exports: {} };
new Function("module", "exports", js)(loaded, loaded.exports);
const api = loaded.exports;
const values = {
  name: "Miso", kind: "creature", description: "A small silver cloud fox.",
  traitsText: "soft silver fur\namber eyes, cloud tail", paletteText: "#c9cbd2, #c99b52",
  proportions: "Small body, large ears", outfit: "", accessoriesText: "lantern, satchel",
  style: "custom", customStyleDescription: "Soft storybook ink and warm light", artNotes: "Gentle expression",
};
test("creator item parsing trims, deduplicates and applies limits", () => {
  assert.deepEqual(api.splitCreatorItems(" fur, eyes\nfur, tail ", 3, 10), ["fur", "eyes", "tail"]);
  assert.deepEqual(api.splitCreatorItems("one,two,three,four", 2, 4), ["one", "two"]);
});
test("new character starts at version one and uses supported contract fields", () => {
  const profile = api.buildCharacterProfile(values, null, "2026-12-08T00:00:00.000Z", "character-001");
  assert.equal(profile.id, "character-001");
  assert.equal(profile.currentVersion, 1);
  assert.equal(profile.createdAt, profile.updatedAt);
  assert.deepEqual(profile.appearance.traits, ["soft silver fur", "amber eyes", "cloud tail"]);
  assert.equal(profile.artDirection.style, "custom");
  assert.equal(profile.artDirection.customStyleDescription, values.customStyleDescription);
});
test("editing retains ID and createdAt while incrementing the version", () => {
  const first = api.buildCharacterProfile(values, null, "2026-12-08T00:00:00.000Z", "character-002");
  const next = api.buildCharacterProfile({ ...values, name: "Miso evolved" }, first, "2026-12-08T01:00:00.000Z", "unused");
  assert.equal(next.id, first.id);
  assert.equal(next.currentVersion, 2);
  assert.equal(next.createdAt, first.createdAt);
  assert.equal(next.updatedAt, "2026-12-08T01:00:00.000Z");
});
test("reviewable brief gets a distinct ID, state and optional character link", () => {
  const brief = api.buildCreatorBrief(values, "ready_for_review", "character-003", "2026-12-08T02:00:00.000Z", "brief-001");
  assert.equal(brief.id, "brief-001");
  assert.equal(brief.state, "ready_for_review");
  assert.equal(brief.characterId, "character-003");
  assert.equal(brief.subjectKind, "creature");
});