import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";

const source = readFileSync(new URL("../src/living-commands.ts", import.meta.url), "utf8");
const commands = {};
new Function(
  "exports",
  ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText,
)(commands);

test("Tamil, Hindi and mixed speech preserve sequence and require a complete command", () => {
  for (const [text, expected] of [
    ["ஹே Astro, தயவுசெய்து கை அசை, பிறகு குதி!", ["wave", "jump"]],
    ["हे Astro। अब हाथ हिलाओ और फिर यहाँ आओ।", ["wave", "return"]],
    ["Astro, ippo jump pannu appuram dance பண்ணு", ["jump", "dance"]],
    ["இப்போ, blue fire விடு", ["bluefire"]],
    ["रुक जाओ।", ["stop"]],
    ["நிறுத்துங்க", ["stop"]],
    ["Hey Astro, come here.", ["return"]],
  ])
    assert.deepEqual(commands.parseMoves(text, "Astro"), expected, text);
  for (const text of [
    "इनको कूदो मत",
    "குதி வேண்டாம்",
    "fly and",
    "dance pannu then pay",
    "jump then press enter",
    "Hey Astrologer, குதி",
    "don't dance pannu",
    "குதி, நிறுத்து",
  ])
    assert.equal(commands.parseMoves(text, "Astro"), null, text);
});
