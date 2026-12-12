import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";

const source = readFileSync(new URL("../src/pet-life.ts", import.meta.url), "utf8");
const javascript = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const module = { exports: {} };
new Function("module", "exports", javascript)(module, module.exports);
const { defaultPetLife, applyLocalPetAction, applyLocalRoutine, applyLocalFriendVisit } = module.exports;
const U32_MAX = 0xffff_ffff;

test("routine editor rejects NaN, fractional and non-finite values", () => {
  const state = defaultPetLife();
  for (const values of [
    [Number.NaN, 22, 20],
    [8, Number.NaN, 20],
    [8, 22, Number.NaN],
    [8.5, 22, 20],
    [8, 22.5, 20],
    [8, 22, 20.5],
    [Number.POSITIVE_INFINITY, 22, 20],
  ]) {
    assert.throws(() => applyLocalRoutine(state, ...values), /valid routine times/);
  }
});

test("routine editor accepts valid integer boundary values", () => {
  const next = applyLocalRoutine(defaultPetLife(), 0, 23, 5);
  assert.deepEqual(next.routine, { wakeHour: 0, sleepHour: 23, playMinutes: 5 });
  const maximum = applyLocalRoutine(defaultPetLife(), 23, 0, 90);
  assert.deepEqual(maximum.routine, { wakeHour: 23, sleepHour: 0, playMinutes: 90 });
});

test("browser interaction count saturates at the native u32 maximum", () => {
  const state = defaultPetLife();
  state.totalInteractions = U32_MAX;
  assert.equal(applyLocalPetAction(state, "pet").totalInteractions, U32_MAX);
  state.totalInteractions = U32_MAX - 1;
  assert.equal(applyLocalPetAction(state, "pet").totalInteractions, U32_MAX);
});

test("browser toy count saturates at the native u32 maximum", () => {
  const state = defaultPetLife();
  state.toyPlayCount = U32_MAX;
  assert.equal(applyLocalPetAction(state, "play_toy", "ball").toyPlayCount, U32_MAX);
  state.toyPlayCount = U32_MAX - 1;
  assert.equal(applyLocalPetAction(state, "play_toy", "ball").toyPlayCount, U32_MAX);
});

test("browser socialization rejects an additional friend when the 100-entry list is full", () => {
  const state = defaultPetLife();
  state.friends = Array.from({ length: 100 }, (_, index) => ({
    companionId: `friend-${index}`, name: `Friend ${index}`, affinity: 1,
  }));
  assert.throws(
    () => applyLocalPetAction(state, "socialize", undefined, { id: "new-friend", name: "New friend" }),
    /friend list is full/,
  );
});

test("reciprocal browser friend visit rejects malformed identities and a full friend list", () => {
  const state = defaultPetLife();
  assert.throws(() => applyLocalFriendVisit(state, { id: "   ", name: "Miso" }), /valid companion identity/);
  assert.throws(() => applyLocalFriendVisit(state, { id: "owner", name: " " }), /valid companion identity/);
  state.friends = Array.from({ length: 100 }, (_, index) => ({
    companionId: `friend-${index}`, name: `Friend ${index}`, affinity: 1,
  }));
  assert.throws(() => applyLocalFriendVisit(state, { id: "owner", name: "Miso" }), /friend list is full/);
});
