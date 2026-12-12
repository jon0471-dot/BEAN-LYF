import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import ts from "typescript";

async function loadTypeScript(relativePath) {
  const source = await readFile(new URL(relativePath, import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  return import(`data:text/javascript;base64,${Buffer.from(compiled).toString("base64")}`);
}

const behaviour = await loadTypeScript("../src/behavior.ts");
const catalog = await loadTypeScript("../src/character-catalog.ts");
const petLife = await loadTypeScript("../src/pet-life.ts");

test("personality text selects the matching behaviour family", () => {
  assert.equal(behaviour.analyzePersonality("goofy, silly and clumsy").primaryTrait, "silly");
  assert.equal(behaviour.analyzePersonality("quiet and relaxed").primaryTrait, "calm");
  assert.equal(behaviour.analyzePersonality("shy but affectionate").primaryTrait, "affectionate");
});

test("unknown personality descriptions receive a safe balanced profile", () => {
  assert.deepEqual(behaviour.analyzePersonality("a tiny moon creature"), {
    primaryTrait: "balanced",
    traits: ["balanced"],
  });
});

test("behaviour selection is deterministic and varies with its seed", () => {
  const first = behaviour.chooseBehaviour("playful and energetic", 0);
  const second = behaviour.chooseBehaviour("playful and energetic", 1);
  assert.notEqual(first.animation, second.animation);
  assert.ok(first.message.length > 0);
  assert.ok(second.message.length > 0);
});

test("collection 001 defines exactly ten humans and ten anime characters", () => {
  const entries = catalog.COLLECTION_001_CHARACTERS;
  assert.equal(entries.length, 20);
  assert.equal(entries.filter((item) => item.category === "human").length, 10);
  assert.equal(entries.filter((item) => item.category === "anime").length, 10);
  assert.equal(new Set(entries.map((item) => item.id)).size, 20);
  assert.ok(entries.every((item) => item.assetStatus === "awaiting-artwork"));
  assert.ok(entries.every((item) => item.animationSet.includes("idle") && item.animationSet.includes("pet-reaction")));
});

test("first twenty starter character names and lookup remain stable", () => {
  assert.equal(catalog.getStarterCharacter("arin").name, "Arin");
  assert.equal(catalog.getStarterCharacter("hikari").name, "Hikari");
  assert.equal(catalog.getStarterCharacter("not-a-character"), undefined);
});

test("pet life care actions update needs, bond, levels and diary", () => {
  const initial = petLife.defaultPetLife();
  const cared = petLife.applyLocalPetAction(initial, "play");
  assert.ok(cared.needs.fun > initial.needs.fun);
  assert.ok(cared.bond > initial.bond);
  assert.equal(cared.totalInteractions, 1);
  assert.equal(cared.diary.length, 1);
  assert.equal(cared.memories.length, 1);
  assert.equal(initial.totalInteractions, 0);
});

test("daily routine and home themes validate and persist", () => {
  const initial = petLife.defaultPetLife();
  assert.throws(() => petLife.applyLocalRoutine(initial, 8, 8, 20));
  const routine = petLife.applyLocalRoutine(initial, 7, 22, 30);
  assert.equal(routine.routine.wakeHour, 7);
  const home = petLife.applyLocalHomeTheme(routine, "moonlit");
  assert.equal(home.homeTheme, "moonlit");
  assert.throws(() => petLife.applyLocalHomeTheme(home, "unknown"));
});

test("accessories unlock as pets grow and can be equipped", () => {
  const initial = petLife.defaultPetLife();
  assert.throws(() => petLife.applyLocalPetAction(initial, "equip", "crown"));
  const grown = { ...initial, level: 3, unlockedItems: [...initial.unlockedItems, "crown"] };
  const dressed = petLife.applyLocalPetAction(grown, "equip", "crown");
  assert.ok(dressed.equippedItems.includes("crown"));
});

test("waking a pet restores energy and records a memory", () => {
  const initial = petLife.defaultPetLife();
  const tired = { ...initial, needs: { ...initial.needs, energy: 40 } };
  const sleeping = petLife.applyLocalPetAction(tired, "nap");
  const awake = petLife.applyLocalPetAction(sleeping, "wake");
  assert.ok(awake.needs.energy > sleeping.needs.energy);
  assert.equal(awake.currentActivity, "waking up");
  assert.match(awake.memories[0].text, /Woke up/);
});

test("Pet Home toys save play counts, favourite toy and personality rewards", () => {
  const initial = petLife.defaultPetLife();
  const played = petLife.applyLocalPetAction(initial, "play_toy", "puzzle");
  assert.equal(played.toyPlayCount, 1);
  assert.equal(played.favoriteToy, "puzzle");
  assert.equal(played.lastToyPlayed, "puzzle");
  assert.ok(played.needs.fun > initial.needs.fun);
  assert.ok(played.bond > initial.bond);
  assert.equal(played.diary[0].title, "Toy time");
  assert.throws(() => petLife.applyLocalPetAction(initial, "play_toy", "laser"));
});

test("Pet Home furniture can be placed and removed", () => {
  const initial = petLife.defaultPetLife();
  assert.ok(initial.roomFurniture.includes("bed"));
  const withoutBed = petLife.applyLocalPetAction(initial, "decorate", "bed");
  assert.ok(!withoutBed.roomFurniture.includes("bed"));
  const withLamp = petLife.applyLocalPetAction(withoutBed, "decorate", "lamp");
  assert.ok(withLamp.roomFurniture.includes("lamp"));
  assert.throws(() => petLife.applyLocalPetAction(withLamp, "decorate", "pool"));
});

test("personality analysis rejects non-text descriptions with a controlled error", () => {
  assert.throws(() => behaviour.analyzePersonality(null), TypeError);
  assert.throws(() => behaviour.analyzePersonality({ trait: "playful" }), TypeError);
});

test("seeded behaviour selection rejects non-finite, fractional and unsafe seeds", () => {
  for (const seed of [Number.NaN, Number.POSITIVE_INFINITY, 1.5, Number.MAX_SAFE_INTEGER + 1, "1"]) {
    assert.throws(() => behaviour.chooseBehaviour("playful", seed), TypeError);
  }
});

test("negative safe integer seeds remain deterministic and produce a valid reaction", () => {
  const first = behaviour.chooseBehaviour("playful", -2);
  const second = behaviour.chooseBehaviour("playful", -2);
  assert.deepEqual(first, second);
  assert.ok(first.animation);
  assert.ok(first.message);
});
