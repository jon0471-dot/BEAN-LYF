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
const { defaultPetLife, applyLocalPetAction } = module.exports;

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
