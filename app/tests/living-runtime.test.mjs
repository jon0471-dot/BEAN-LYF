import test from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";
import { readFileSync } from "node:fs";
function compile(name, modules = {}) {
  const code = ts.transpileModule(readFileSync(new URL("../src/" + name + ".ts", import.meta.url), "utf8"), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  }).outputText;
  const exports = {};
  new Function("exports", "require", code)(exports, (id) => modules[id] || {});
  return exports;
}
const commands = compile("living-commands");
const { runtimeKind, parseMoves, afterWake } = commands;
const { spriteEvidence } = compile("living-runtime");
test("format selection distinguishes references, missing rigs, sheets and both real renderers", () => {
  assert.equal(runtimeKind({}, true), "reference");
  assert.equal(runtimeKind({ runtimeFormat: "3d" }, true), "missing");
  assert.equal(runtimeKind({ runtimeFormat: "2d", mesh: "yes", rig: "yes" }, false), "2d");
  assert.equal(runtimeKind({ runtimeFormat: "3d", modelKey: "asset" }, false), "3d");
  assert.equal(runtimeKind({ frames: "3" }, true), "sheet");
  assert.equal(runtimeKind({ mesh: "yes", rig: "yes" }, false), "3d");
});
test("sprites require different visible pixels and transparent space in every frame", () => {
  const testFrames = (...alpha) =>
    spriteEvidence(Uint8ClampedArray.from(alpha.flatMap((a) => [1, 2, 3, a])), 4, 1, 2);
  assert.equal(testFrames(255, 0, 0, 255), 2);
  assert.throws(() => testFrames(255, 255, 255, 255), /transparent/);
  assert.throws(() => testFrames(255, 0, 255, 0), /Identical/);
  assert.throws(() => testFrames(255, 0, 0, 0), /visible/);
});
test("addressed commands, localization and chained reactions use whole supported phrases", () => {
  assert.deepEqual(parseMoves("Hey Astro, come here.", "Astro"), ["return"]);
  assert.deepEqual(parseMoves("Make my dragon fly, breathe fire and roar.", "Astro"), ["fly", "fire", "roar"]);
  assert.deepEqual(parseMoves("Now breathe blue fire.", "Astro"), ["bluefire"]);
  assert.deepEqual(parseMoves("Sit on the bottom-right corner.", "Astro"), ["bottomRight"]);
  for (const [text, move] of [
    ["Stop.", "stop"],
    ["குதி", "jump"],
    ["inga vaa", "return"],
    ["नाचो", "dance"],
  ])
    assert.deepEqual(parseMoves(text, "Astro"), [move]);
  for (const s of [
    "Do not jump",
    "fly then delete files",
    "fly behind the active window",
    "jump; stop; wave",
    "Could we discuss dancing?",
  ])
    assert.equal(parseMoves(s, "Astro"), null);
  assert.equal(afterWake("Astrology, jump", "Astro"), "");
  assert.equal(afterWake("Hey Astro! Dance.", "Astro"), "Dance.");
});
test("follow-up memory is scoped to a session and unsupported commands never start a partial plan", async () => {
  const calls = [];
  const fake = {
    dataset: {},
    isConnected: true,
    classList: { toggle() {} },
    getAnimations() {
      return [];
    },
  };
  const { livingSession } = compile("living-session", {
    "./motion-score":compile("motion-score"),
    "./living-perch":compile("living-perch"),
    "./living-commands": commands,
    "./studio-effects": { stopSound() {} },
    "./agent-bridge": { resetAgentContext() {}, controlAgent: () => false, agentCommand: async () => null },
    "./living-runtime": {
      mountLiving(host, pet, action) {
        calls.push(action);
        host.dataset.proven = action;
        return { ready: Promise.resolve(action), dispose() {} };
      },
    },
  });
  const pet = { name: "Kit", id: "one", config: { species: "Animal" } };
  const live = livingSession(fake, pet, () => {});
  const run = (text) => live.command(text, new AbortController().signal);
  const initial = calls.length;
  await run("jump and launch an unknown tool");
  assert.equal(calls.length, initial);
  assert.match(await run("Dance"), /dance/);
  assert.match(await run("Again"), /dance/);
  live.reset();
  assert.match(await run("Again"), /no previous action/);
  assert.throws(() => live.update({ ...pet, id: "another" }), /identity/);
  const c = new AbortController();
  const loop = live.command("Jump then dance", c.signal);
  await new Promise((r) => setTimeout(r, 8));
  c.abort();
  await assert.rejects(loop, /abort/i);
  assert.equal(calls.at(-1), "stop");
  live.dispose();
});
