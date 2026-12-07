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
