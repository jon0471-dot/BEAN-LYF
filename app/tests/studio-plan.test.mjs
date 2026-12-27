import test from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";
import * as zip from "fflate";
import { readFileSync } from "node:fs";

function setup(api = async () => {}, image = async () => ({ uri: "concept" })) {
  const modules = { "@tauri-apps/api/core": { invoke: api }, fflate: zip };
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
  return { p, plan, run, mesh: modules["./studio-mesh"].mesh, bundle: load("studio-bundle").bundle };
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

test("rigging is independent of mesh generation and follows only relevant edits", async () => {
  const { p, run } = setup();
  await run("Create a purple dragon that flies");
  const obj = p.versions[0].files["companion.obj"];
  assert.equal(p.versions[0].files["companion.gltf"], undefined);
  const rig = await run("Rig the model");
  assert.equal(rig.steps.filter((s) => s.engine === "NIIKI").length, 1);
  assert.equal(p.versions[1].files["companion.obj"].task, obj.task);
  await run("Make it fly faster");
  assert.notEqual(p.versions[1].files["companion.gltf"].task, p.versions[2].files["companion.gltf"].task);
  const audio = await run("Make it roar");
  assert.ok(!audio.steps.some((step) => step.engine === "NIIKI"));
  await run("Remove the skeleton");
  assert.equal(p.versions.at(-1).files["companion.gltf"], undefined);
  assert.equal(p.versions.at(-1).files["companion.obj"].task, obj.task);
});

test("behavior requests compose and can be turned off without a model", async () => {
  const { p, run, plan } = setup();
  await run("Make the dragon breathe fire when I click its head");
  await run("Make it follow the mouse");
  await run("Let it sit on the edge of the screen");
  await run("Make it dance when I play music");
  const c = p.versions.at(-1).config;
  assert.equal(c.studioEffect, "fire");
  assert.equal(c.trigger, "head");
  assert.equal(c.follow, "yes");
  assert.equal(c.perch, "edge");
  assert.equal(c.motion, "idle");
  assert.equal(c.danceOnBeat, "yes");
  await run("Stop following the mouse and stop dancing to music");
  assert.equal(p.versions.at(-1).config.follow, "no");
  assert.equal(p.versions.at(-1).config.danceOnBeat, "no");
  assert.throws(() => plan.checkedRules('{"trigger":"eval"}'));
  assert.throws(() => plan.checkedRules('{"danceOnBeat":"capture"}'));
});

test("tap clips preserve looping motion and local GIFTZ can select a requested safe gesture", async () => {
  const { p, run } = setup(async (_, { method }) => {
    if (method.endsWith(".start")) return { status: "accepted", request_id: "local" };
    if (method === "chat.poll")
      return {
        status: "completed",
        events: [{ kind: "token", text: '{"onClick":"dance","follow":"yes","eval":"bad"}' }],
      };
  });
  await run("A dragon that flies");
  await run("Celebrate when I tap it", ["GIFTZ"]);
  const reaction = p.versions[1];
  assert.equal(reaction.config.onClick, "dance");
  assert.equal(reaction.config.follow, undefined);
  assert.equal(reaction.config.eval, undefined);
  assert.equal(reaction.files["motion.json"].engine, "GIFTZ");
  await run("Jump when I click it");
  assert.equal(p.versions[2].config.motion, "fly");
  assert.equal(p.versions[2].config.onClick, "jump");
});

test("GIFTZ receives scalar constraints for a dragon and never a list-valued schema", async () => {
  let prompt;
  const { run } = setup(async (_, { method, params }) => {
    if (method.endsWith(".start")) {
      prompt = params.prompt;
      return { status: "accepted", request_id: "local" };
    }
    if (method === "chat.poll")
      return { status: "completed", events: [{ kind: "token", text: '{"motion":"fly","studioEffect":"fire"}' }] };
  });
  const turn = await run("A dragon that flies and breathes fire when I click its head", ["GIFTZ"]);
  assert.doesNotMatch(prompt, /\[|For onClick/);
  assert.match(prompt, /"trigger":"head"/);
  assert.match(turn.steps.find((step) => step.engine === "GIFTZ").detail, /Local code model/);
});

test("private guided concepts need consent, leave the adopted image unchanged and reuse completed work", async () => {
  const calls = [];
  const { p, run, plan } = setup(undefined, async (_, __, ref) => {
    calls.push(ref);
    return { uri: "data:image/png;base64,Qg==" };
  });
  p.images.art = "previous";
  p.images.guide = "data:image/png;base64,QQ==";
  await run("Make a small frog", [], undefined, "art");
  const task = {
    id: "guided",
    text: "Repaint the portrait",
    source: 0,
    steps: [],
    guided: true,
    attachment: "guide",
  };
  p.turns.push(task);
  const abort = new AbortController();
  const models = new Set(["LAXII"]);
  await assert.rejects(
    plan.execute(
      p,
      {},
      task,
      abort.signal,
      models,
      () => {},
      async () => {
        if (task.conceptReady) abort.abort();
      },
    ),
  );
  assert.equal(p.versions.length, 1);
  const retry = { ...task, id: "retry", steps: [] };
  p.turns.push(retry);
  await plan.execute(p, {}, retry, new AbortController().signal, models, () => {});
  assert.deepEqual(calls, [p.images.guide]);
  assert.equal(p.versions[1].imageKey, "art");
  assert.equal(p.versions[1].files["concept.png"].input, "guided");
  assert.equal(p.images[p.versions[1].concept], "data:image/png;base64,Qg==");
});

test("project export materializes the chosen revision and preserves private history", async () => {
  const { p, run, bundle } = setup(undefined, async () => ({ uri: "data:image/png;base64,QQ==" }));
  await run("Rig a 3D dragon that flies and roars", ["LAXII"]);
  await run("Remove the mesh");
  p.cursor = 0;
  const files = zip.unzipSync(new Uint8Array(await (await bundle(p)).arrayBuffer()));
  const parsed = (name) => JSON.parse(zip.strFromU8(files[name]));
  assert.equal(parsed("companion-project.json").versions.length, 2);
  assert.equal(parsed("companion.json").config.rig, "yes");
  assert.equal(parsed("companion.gltf").skins[0].joints.length, 9);
  assert.ok(files["companion.obj"].length > 1000);
  assert.equal(parsed("motion.json").motion, "fly");
  assert.equal(parsed("behavior.json").sound, "roar");
  assert.equal(parsed("sources.json")["reaction.wav"].engine, "GANGZII");
  assert.equal(zip.strFromU8(files["reaction.wav"].slice(0, 4)), "RIFF");
  assert.deepEqual([...files["concept.png"]], [65]);
});
