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
  load("studio-intent");
  load("studio-inspection");
  load("studio-verify");
  load("pet-studio").generate = image;
  const plan = load("studio-plan");
  const p = plan.fresh();
  const run = async (text, engines = [], signal = new AbortController().signal, attachment) => {
    const t = { id: crypto.randomUUID(), source: p.cursor, text, steps: [], attachment };
    p.turns.push(t);
    await plan.execute(p, { petId: null }, t, signal, new Set(engines), () => {});
    return t;
  };
  return {
    p,
    plan,
    run,
    mesh: modules["./studio-mesh"].mesh,
    bundle: load("studio-bundle").bundle,
    inspect: modules["./studio-verify"],
    art: modules["./pet-art"],
    intent: modules["./studio-intent"],
  };
}
test("a dragon revision reuses the concept and changes only the requested properties", async () => {
  let renders = 0;
  const { p, run, mesh } = setup(undefined, async () => ({ uri: "concept" + ++renders }));
  const first = await run("Create a cute purple 3D dragon named Ash that flies, breathes fire and roars", [
    "LAXII",
  ]);
  assert.deepEqual(
    first.steps.map((s) => s.engine),
    ["RIISHE", "LAXII", "JAZMII", "NIIKI", "GANGZII", "GIFTZ", "RIISHE"],
  );
  assert.ok(first.steps.every((s) => s.state === "done"));
  assert.deepEqual(
    first.intent.requirements.filter((r) => r.state === "FAILED"),
    [],
  );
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

test("the integrated dragon template validates its actual components before approval", async () => {
  const { run } = setup();
  const turn = await run(
    "Create a cute dragon named Cinder with purple scales that flies, roars and breathes fire when I click its head. Add a 3D skeleton.",
    ["LAXII"],
  );
  assert.deepEqual(
    turn.intent.requirements.filter((r) => ["FAILED", "NOT SUPPORTED"].includes(r.state)),
    [],
  );
  assert.equal(turn.result, 0);
  assert.equal(turn.intent.requirements.find((r) => r.key === "concept").state, "NEEDS USER INPUT");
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
  await run("Create a purple 3D dragon that flies");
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

const fox =
  "Create a small midnight-blue cosmic fox with cyan eyes, golden stars across its body and a galaxy-patterned tail.";
test("the complete cosmic fox brief is checked against the rendered parts, including negative instructions", async () => {
  const { p, run, art, plan } = setup();
  const t = await run(fox + " No kitten, no golden scarf, no headphones, no audio and no 3D.");
  const s = p.versions[0],
    c = s.config;
  assert.deepEqual(
    [c.subject, c.height, c.skin, c.eyeColor, c.bodyMarkings, c.markingColor, c.tail, c.tailPattern],
    ["Fox", "76", "#191970", "#00e6ff", "Stars", "#e9b754", "Fox", "Galaxy"],
  );
  const svg = art.petArt(plan.profile(p, {}, s));
  assert.match(svg, /data-subject="Fox"/);
  assert.match(svg, /fox-iris[^>]+#00e6ff/);
  assert.match(svg, /data-markings="Stars" fill="#e9b754"/);
  assert.match(svg, /data-pattern="Galaxy"/);
  assert.doesNotMatch(svg, /data-clothing|data-accessory/);
  assert.equal(c.mesh, undefined);
  assert.equal(c.sound, undefined);
  assert.ok(t.intent.requirements.some((r) => r.negative));
  assert.ok(
    t.intent.requirements.every((r) => r.state === "COMPLETED"),
    JSON.stringify(t.intent),
  );
});

test("rejection preserves approved assets, corrects eyes only and retains exclusions", async () => {
  const { p, run, plan } = setup();
  await run(fox + " No scarf. Play a two second roar.", ["LAXII"]);
  p.published = 0;
  const approved = structuredClone(p.versions[0]);
  await run("Change only the eyes to green");
  await run("Reject this");
  assert.ok(p.versions[1].rejected);
  const fixed = await run("Change only the eyes to gold", ["LAXII"]);
  const corrected = p.versions[fixed.result];
  assert.equal(fixed.intent.correction, 1);
  assert.deepEqual(corrected.config, { ...approved.config, eyeColor: "#e9b754" });
  assert.equal(corrected.appearance, approved.appearance);
  assert.equal(corrected.concept, approved.concept);
  assert.deepEqual(corrected.files["reaction.wav"], approved.files["reaction.wav"]);
  assert.deepEqual(p.versions[0], approved);
  assert.ok(corrected.intent.requirements.some((r) => r.negative && r.label === "Exclude scarf"));
  assert.deepEqual(
    fixed.steps.map((s) => s.engine),
    ["RIISHE", "RIISHE"],
  );
  assert.throws(() => plan.rejectDraft(p, 0));
});

test("explicit animation and accessories survive. Visual effects never silently add sound, motion or 3D", async () => {
  const { p, run } = setup();
  const t = await run("Create a blue robot with headphones that walks. No fire, no magic and no sound.");
  assert.equal(p.versions[0].config.motion, "walk");
  assert.equal(p.versions[0].config.accessory, "Headphones");
  assert.ok(!t.steps.some((s) => ["GANGZII", "NIIKI"].includes(s.engine)));
  assert.ok(t.intent.requirements.some((r) => r.key === "motion" && r.state === "COMPLETED"));
  await run("Make it run faster");
  assert.equal(p.versions[1].config.accessory, "Headphones");
  assert.equal(p.versions[1].config.motion, "run");
  assert.equal(p.versions[1].config.speed, "1.5");
  const dragon = setup();
  await dragon.run("A dragon that breathes fire");
  const c = dragon.p.versions[0].config;
  assert.equal(c.studioEffect, "fire");
  assert.equal(c.sound, undefined);
  assert.equal(c.mesh, undefined);
});

test("ambiguous, unsupported and reference-only pixel edits never publish a substitute", async () => {
  const { p, run } = setup();
  let t = await run("Make a quartz pangolin", ["LAXII"]);
  assert.equal(t.intent.requirements[0].state, "NOT SUPPORTED");
  assert.equal(p.versions.length, 0);
  t = await run("Create exactly this");
  assert.equal(t.intent.requirements[0].state, "NEEDS USER INPUT");
  p.images.art = "the exact bytes";
  await run("Use this reference", [], undefined, "art");
  assert.equal(p.versions[0].imageKey, "art");
  t = await run("Change only the eyes to green");
  assert.equal(t.intent.requirements[0].state, "NOT SUPPORTED");
  assert.equal(p.versions.length, 1);
  assert.equal(p.images.art, "the exact bytes");
  t = await run("Make it better");
  assert.equal(t.intent.requirements[0].state, "NEEDS USER INPUT");
  assert.equal(t.steps.length, 0);
  assert.equal(p.versions.length, 1);
});

test("identity mismatch, non-matching model and missing audio capabilities are reported", async () => {
  const { p, run, inspect, mesh, plan, intent } = setup();
  await run(fox);
  const s = p.versions[0];
  const invalid = plan.profile(p, {}, s);
  invalid.config.subject = "Cat";
  const test = structuredClone(s.intent);
  intent.assess(test, invalid);
  assert.equal(test.requirements.find((x) => x.key === "subject").state, "FAILED");
  const t = await run("Make a 3D model");
  assert.ok(t.intent.requirements.some((r) => r.engine === "NIIKI" && r.state === "NOT SUPPORTED"));
  assert.equal(p.versions.length, 1);
  assert.ok(!t.steps.some((step) => step.engine === "NIIKI"));
  const c = { skin: "#191970", eyeColor: "#00e6ff" };
  assert.throws(() => inspect.inspectModel(mesh(c), { ...c, subject: "Dragon" }));
  assert.throws(() => inspect.inspectModel(mesh(c), { ...c, eyeColor: "#00ff00" }));
  const audio = await run("Make it purr for 13 seconds");
  assert.ok(audio.intent.requirements.some((r) => r.engine === "GANGZII" && r.state === "NOT SUPPORTED"));
  assert.equal(p.versions.length, 1);
});

test("actual audio is inspected, stored and exported at the requested duration", async () => {
  const { p, run, bundle } = setup();
  const t = await run("Create a dragon with a 2.5-second deep roar");
  assert.equal(p.versions[0].config.soundSeconds, "2.5");
  assert.ok(t.intent.requirements.some((r) => r.key === "soundSeconds" && r.state === "COMPLETED"));
  const files = zip.unzipSync(new Uint8Array(await (await bundle(p)).arrayBuffer()));
  assert.equal(files["reaction.wav"].length, 44 + 24000 * 2.5 * 2);
  assert.equal(JSON.parse(zip.strFromU8(files["requirements.json"])).original, t.text);
});

test("unrequested model inventions are isolated, with creative choice only on opt-in", async () => {
  const { run, p } = setup(async (_, { method }) =>
    method.endsWith(".start")
      ? { status: "accepted", request_id: "a" }
      : {
          status: "completed",
          events: [
            {
              kind: "token",
              text: '{"skin":"#ba1122","eyeColor":"#acff34","name":"Nope","species":"Alien","motion":"jump","sound":"roar","studioEffect":"fire","personality":"Wild"}',
            },
          ],
        },
  );
  await run("A blue fox with cyan eyes", ["RIISHE"]);
  const s = p.versions[0];
  assert.equal(s.config.subject, "Fox");
  assert.equal(s.config.eyeColor, "#00e6ff");
  assert.equal(s.config.skin, "#518bea");
  assert.notEqual(s.name, "Nope");
  for (const k of ["motion", "sound", "studioEffect"]) assert.equal(s.config[k], undefined);
  await run("Surprise me", ["RIISHE"]);
  assert.equal(p.versions[1].config.motion, "jump");
  assert.equal(p.versions[1].config.subject, "Fox");
});

test("a failed eyes-only delta is repaired without asking any specialist to regenerate unrelated files", async () => {
  const { p, run, plan, inspect } = setup();
  await run(fox);
  const before = plan.profile(p, {}, p.versions[0]);
  const t = await run("Change only the eyes to gold");
  const candidate = plan.profile(p, {}, p.versions[t.result]);
  const expected = { ...candidate.config };
  candidate.config.accessory = "Crown";
  candidate.config.skin = "#ffffff";
  await inspect.verifyDraft(t.intent, candidate, expected, {}, true, before);
  assert.deepEqual(candidate.config, expected);
  assert.match(t.intent.requirements.find((r) => r.key === "delta").evidence, /Restored/);
});

test("unavailable LAXII reports a limitation and no engine success", async () => {
  const { p, run } = setup();
  await run("A dragon");
  const t = await run("Repaint the portrait");
  assert.equal(t.intent.requirements[0].state, "NOT SUPPORTED");
  assert.equal(t.intent.requirements[0].engine, "LAXII");
  assert.equal(
    t.steps.some((s) => s.engine === "LAXII"),
    false,
  );
  assert.equal(p.versions.length, 1);
});

test("the dragon renderer honors negative features and the rig cannot add them back", async () => {
  const { p, run, art, plan } = setup();
  await run("Create a blue dragon without horns, wings or a tail. No sound, no magic.");
  const s = p.versions[0];
  const markup = art.petArt(plan.profile(p, {}, s));
  assert.doesNotMatch(markup, /wyrm-horns|wyrm-wing|wyrm-tail/);
  assert.equal(s.config.sound, undefined);
  assert.ok((await run("Make a 3D rig")).intent.requirements.some((r) => r.state === "NOT SUPPORTED"));
});
