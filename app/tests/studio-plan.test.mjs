import test from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";
import { readFileSync } from "node:fs";

function setup(api = async () => {}, image = async () => ({ uri: "concept" })) {
  const modules = { "@tauri-apps/api/core": { invoke: api } };
  function load(name) {
    const src = readFileSync(new URL("../src/" + name + ".ts", import.meta.url), "utf8");
    const exports = {};
    const js = ts.transpileModule(src, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText;
    new Function("exports", "require", js)(exports, (key) => modules[key] || {});
    modules["./" + name] = exports;
    return exports;
  }
  load("pet-art");
  load("studio-effects");
  load("studio-mesh");
  load("pet-studio").generate = image;
  const plan = load("studio-plan");
  const p = plan.fresh();
  const run = async (text, engines = [], signal = new AbortController().signal, attachment) => {
    const t = { id: crypto.randomUUID(), source: p.cursor, text, steps: [], attachment };
    p.turns.push(t);
    await plan.execute(p, { petId: null }, t, signal, new Set(engines), () => {});
    return t;
  };
  return { p, plan, run, mesh: modules["./studio-mesh"].mesh };
}
test("a dragon revision reuses the concept and changes only the requested properties", async () => {
  let renders = 0;
  const { p, run, mesh } = setup(undefined, async () => ({ uri: "concept" + ++renders }));
  const first = await run("Create a cute purple dragon named Ash that flies, breathes fire and roars", ["LAXII"]);
  assert.deepEqual(
    first.steps.map((s) => s.engine),
    ["RIISHE", "LAXII", "JAZMII", "NIIKI", "GANGZII", "GIFTZ", "RIISHE"],
  );
  assert.ok(first.steps.every((s) => s.state === "done"));
  const edit = await run("Change the dragon's eyes to gold", ["LAXII"]);
  assert.deepEqual(
    edit.steps.map((s) => s.engine),
    ["RIISHE", "NIIKI", "RIISHE"],
  );
  await run("Make it fly faster");
  await run("Replace the roar with a deeper one");
  const next = await run("Add a lightning attack");
  assert.equal(renders, 1);
  const a = p.versions[0],
    b = p.versions.at(-1);
  assert.equal(a.name, "Ash");
  assert.equal(b.config.skin, a.config.skin);
  assert.equal(b.config.eyeColor, "#e9b754");
  assert.equal(b.config.sound, "deep");
  assert.equal(b.config.studioEffect, "lightning");
  assert.equal(b.config.speed, "1.5");
  assert.equal(a.config.speed, undefined);
  assert.equal(b.files["concept.png"].task, first.steps[1].id);
  assert.equal(b.files["behavior.json"].input, next.id);
  const obj = mesh(b.config);
  const size = obj.match(/^v /gm).length;
  assert.ok(size > 500);
  for (const face of obj.match(/^f .+$/gm))
    assert.ok(
      face
        .slice(2)
        .split(" ")
        .every((n) => +n > 0 && +n <= size),
    );
});
test("invalid or executable controller changes are rejected", () => {
  const { plan } = setup();
  for (const raw of [
    "null",
    "[]",
    '{"eval":"alert(1)"}',
    '{"constructor":"x"}',
    '{"speed":"99"}',
    '{"motion":"javascript"}',
    '{"sound":"file"}',
  ])
    assert.throws(() => plan.checkedRules(raw));
  assert.equal(plan.checkedRules('{"motion":"dance","speed":"1.5"}').motion, "dance");
});
test("failed concepts can be retried, imported art and snapshots remain separate", async () => {
  let retries = 0;
  const { p, run } = setup(undefined, async () => {
    if (!retries++) throw Error("Model missing");
    return { uri: "new" };
  });
  const failed = await run("Create a robot", ["LAXII"]);
  assert.equal(failed.retry, true);
  assert.equal(failed.steps[1].state, "failed");
  await run("Generate a new portrait", ["LAXII"]);
  p.images.original = "original";
  await run("Add an expression", ["LAXII"], undefined, "original");
  assert.equal(p.versions[0].concept, undefined);
  assert.equal(p.versions.at(-1).imageKey, "original");
  assert.equal(p.images[p.versions[1].concept], "new");
});
test("cancel propagates to the native job, closes it and never commits a version", async () => {
  const calls = [],
    controller = new AbortController();
  const { p, run } = setup(async (_, args) => {
    calls.push(args.method);
    if (args.method.endsWith(".start")) controller.abort();
    return { status: "accepted", request_id: "job" };
  });
  await assert.rejects(run("a gold dragon", ["RIISHE"], controller.signal));
  assert.deepEqual(calls, ["specialist.chat.start", "chat.cancel", "chat.close"]);
  assert.equal(p.versions.length, 0);
});
