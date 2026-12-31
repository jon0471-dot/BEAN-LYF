import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";

function compile(name) {
  const code = ts.transpileModule(readFileSync(new URL("../src/" + name + ".ts", import.meta.url), "utf8"), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  }).outputText;
  const run = new Function("exports", "require", "confirm", "setTimeout", code);
  return (modules = {}, confirm, delay) => {
    const exports = {};
    run(exports, (id) => modules[id] || {}, confirm, delay);
    return exports;
  };
}
const commands = compile("living-commands")();
const motion = compile("motion-score")();
const perch = compile("living-perch")();
const abilities = compile("living-abilities")({ "./living-commands": commands, "./motion-score": motion });
const session = compile("living-session");
const profile = (id) => ({ name: "Kit", id, revision: 7, config: { species: "Animal", greeting: "Hi!" } });

function fixture(initial = profile("one"), options = {}) {
  let saved = initial;
  const prompts = [],
    actions = [],
    activities = [];
  const host = { dataset: {}, isConnected: true, classList: { toggle() {} } };
  const { livingSession } = session(
    {
      "./living-commands": commands,
      "./living-abilities": abilities,
      "./living-perch": perch,
      "./motion-score": options.motion || motion,
      "./studio-effects": { stopSound() {} },
      "./agent-bridge": {
        resetAgentContext() {},
        controlAgent: () => false,
        agentCommand: options.agent || (async () => null),
      },
      "./living-runtime": {
        mountLiving(host, pet, action) {
          actions.push(action);
          activities.push(host.dataset.activity);
          if (action !== options.failed) host.dataset.proven = action;
          return { ready: Promise.resolve(action), dispose() {} };
        },
      },
    },
    (msg) => {
      prompts.push(msg);
      return options.approve !== false;
    },
    options.delay || queueMicrotask,
  );
  const live = livingSession(host, initial, () => {}, options.desktop ? { dataset: {} } : undefined);
  const save = async (draft) => {
    assert.equal(draft.id, saved.id);
    assert.equal(draft.revision, saved.revision);
    return (saved = { ...draft, revision: draft.revision + 1 });
  };
  const run = (text, persist = save) => live.command(text, new AbortController().signal, persist);
  return { run, saved: () => saved, live, prompts, actions, activities, host };
}

test("new motion is previewed before saving, can be refused, and only numeric joints survive reopening", async () => {
  const declined = fixture(undefined, { approve: false });
  assert.match(await declined.run("Teach me flutter: sway while nodding twice"), /No abilities/);
  assert.ok(declined.actions.some(motion.decodeMotion));
  assert.equal(declined.saved().revision, 7);
  const f = fixture();
  assert.match(await f.run("Design a move called ripple: sway while nodding twice"), /Saved.*ripple.*head/);
  const stored = JSON.parse(f.saved().config.abilities).items[0].steps[0];
  const score = motion.decodeMotion(stored);
  assert.equal(score.count, 2);
  assert.equal(score.frames.length, 3);
  const reopened = fixture(f.saved());
  assert.match(await reopened.run("ripple"), /Rendered/);
  assert.ok(reopened.actions.includes(stored));
  assert.match(await reopened.run("Please bounce while raising a paw twice then wave"), /Rendered.*wave/);
  assert.match(await reopened.run("Stay beside this window"), /floating chat/);
  assert.equal(await reopened.run("sway and send mail"), null);
});

test("invalid proposals, non-canonical values and unsupported actions cannot be saved", async () => {
  const valid = {
    period: 1200,
    count: 2,
    frames: [
      [0, 12, -7, 0, 68],
      [0, 4, 10, -20, 0],
    ],
  };
  const propose = async (value) =>
    compile("motion-score")({ "./studio-plan": { reason: async () => value } }).designMotion(
      "cheer",
      new AbortController().signal,
    );
  const encoded = await propose(valid);
  const design = compile("motion-score")({ "./studio-plan": { reason: async () => valid } });
  const anchored = motion.decodeMotion(
    await design.designMotion("a gentle slow dip to the left, head lowered twice", new AbortController().signal),
  );
  assert.ok(anchored.frames.every(([x, y, lean, head]) => x <= 0 && y <= 0 && lean <= 0 && head >= 0));
  assert.equal(anchored.period, 2000);
  assert.equal(anchored.count, 2);
  assert.deepEqual(motion.decodeMotion(encoded), valid);
  for (const bad of [
    { ...valid, command: "click" },
    { ...valid, period: 50 },
    { ...valid, count: 6 },
    { ...valid, frames: [[0, 0, 0, 0, 0]] },
    { ...valid, frames: [[0, 0, 180, 0, 0]] },
    { ...valid, frames: [["script", 0, 1, 3, 0]] },
    { ...valid, frames: [[0, NaN, 0, 9, 0]] },
  ])
    assert.equal(await propose(bad), null);
  for (const bad of [null, {}, encoded + ",", encoded + "\n", encoded.replace("1200", "01200"), "@1/1200,1,3,4,5"])
    assert.equal(motion.decodeMotion(bad), null);
  const track = motion.poseTrack(valid);
  assert.deepEqual(track(400), valid.frames[0]);
  assert.deepEqual(track(1600), valid.frames[0]);
  assert.deepEqual(track(2400), [0, 0, 0, 0, 0]);
  assert.ok(track(200)[1] > 0 && track(200)[1] < 12);
  const f = fixture({ ...profile("sheet"), image: "sheet", config: { frames: "2" } });
  assert.match(await f.run("Teach me shim: bounce twice"), /vector or 3D/);
  assert.equal(f.saved().revision, 7);
});

test("a named sequence survives reopening, replacement and forgetting without touching another pet", async () => {
  const first = fixture();
  assert.match(await first.run("Hey Kit, teach me victory: jump then wave."), /Saved.*jump.*wave/);
  assert.deepEqual(first.actions, ["idle"]);
  assert.equal(first.saved().revision, 8);
  assert.equal(first.saved().config.greeting, "Hi!");
  const second = fixture(first.saved());
  assert.match(await second.run("Do victory"), /Rendered.*jump.*wave/);
  assert.match(await second.run("again"), /Rendered.*jump.*wave/);
  assert.match(await second.run("call that cheer"), /Saved.*cheer/);
  assert.match(await second.run("teach me victory dance"), /Saved.*dance/);
  assert.match(second.prompts.at(-1), /Replace.*jump.*wave.*dance/);
  const other = fixture(profile("two"));
  assert.equal(await other.run("victory"), null);
  assert.match(await other.run("list abilities"), /No custom/);
  assert.match(await second.run("forget ability victory"), /Forgot/);
  assert.equal(await second.run("victory"), null);
  assert.match(await second.run("forget cheer"), /Forgot/);
  assert.ok(!("abilities" in second.saved().config));
});

test("a declined change or an unverified save cannot install a new ability", async () => {
  const declined = fixture(profile("a"), { approve: false });
  assert.match(await declined.run("teach me victory: wave"), /No abilities changed/);
  assert.equal(declined.saved().revision, 7);
  const failed = fixture();
  for (const patch of [{ id: "other" }, { revision: 7 }, { config: {} }]) {
    await assert.rejects(
      failed.run("teach me victory: wave", async (draft) => ({ ...draft, revision: 8, ...patch })),
      /verify/,
    );
  }
  assert.equal(await failed.run("victory"), null);
});

test("unknown steps, nested controls, automatic travel and untrusted config never execute", async () => {
  const f = fixture();
  for (const text of [
    "teach me victory: dance then open Notepad",
    "teach me stop: wave",
    "teach me trick: repeat",
    "teach me cheer: jump and stop",
    "teach me trick: click it",
    "follow me whenever someone opens the app",
    "walk whenever I finish a task",
    "teach me trick: wave, dance, dance, jump, dance, jump, dance",
  ])
    assert.doesNotMatch(await f.run(text), /Saved/);
  assert.deepEqual(f.prompts, []);
  assert.deepEqual(f.actions, ["idle"]);
  const entry = { name: "on launch", steps: ["wave"] };
  for (const data of [
    { version: 2, items: [entry] },
    { version: 1, items: [entry, entry] },
    { version: 1, items: [entry, { name: "inject", steps: ["open notepad"] }] },
    { version: 1, items: [{ name: "on launch", steps: ["follow"] }] },
  ])
    assert.equal(abilities.triggerSteps(JSON.stringify(data), "on launch"), undefined);
});

test("automatic reactions run once per launch or verified completion and leave manual repeat intact", async () => {
  const f = fixture();
  await f.run("Make it wave whenever someone opens the app.");
  await f.run("Let it celebrate whenever I finish a task.");
  assert.equal(f.prompts.length, 2);
  const reopened = fixture(f.saved(), {
    desktop: true,
    agent: async (text, _signal, _id, state) => {
      state("planning");
      state("executing");
      state(text === "complete" ? "success" : "error");
      return "Result";
    },
  });
  await reopened.live.launch();
  await reopened.live.launch();
  assert.equal(reopened.actions.filter((a) => a === "wave").length, 1);
  await reopened.run("dance");
  await reopened.run("failed");
  assert.equal(reopened.actions.includes("celebrate"), false);
  assert.equal(await reopened.run("complete"), "Result");
  assert.ok(reopened.activities.includes("planning"));
  assert.ok(reopened.activities.includes("executing"));
  assert.equal(reopened.host.dataset.lastAction, "celebrate");
  await reopened.run("I finished a task.");
  assert.equal(reopened.host.dataset.lastAction, "celebrate");
  assert.match(await reopened.run("again"), /dance/);
  assert.match(await reopened.run("forget on launch"), /Forgot/);
  assert.equal(abilities.triggerSteps(reopened.saved().config.abilities, "on launch"), undefined);
});

test("pause and stop during a saved chain suppress later gestures and late agent callbacks", async () => {
  let tick, callback;
  const f = fixture(profile("one"), {
    delay: (resolve) => {
      tick = resolve;
    },
    agent: async (_text, _signal, _id, state) => {
      callback = state;
      return "Result";
    },
  });
  await f.run("teach me flourish: wave then dance");
  const running = f.run("flourish");
  await new Promise((resolve) => setImmediate(resolve));
  await f.run("pause");
  tick();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(f.live.isPaused(), true);
  await f.run("stop");
  tick();
  assert.match(await running, /Interrupted/);
  assert.equal(f.actions.includes("dance"), false);
  await f.run("check status");
  f.live.dispose();
  const count = f.actions.length;
  callback("success");
  assert.equal(f.actions.length, count);
});

test("unavailable or unrendered gestures cannot earn a completion message", async () => {
  const sheet = fixture({ ...profile("sheet"), image: "sheet", config: { frames: "2", frame_happy: "1" } });
  assert.match(await sheet.run("teach me hello: wave"), /no frame mapping/);
  assert.equal(sheet.prompts.length, 0);
  const f = fixture(profile("a"), { failed: "wave" });
  assert.match(await f.run("teach me shine: tail glow"), /no tail/);
  assert.equal(f.prompts.length, 0);
  await f.run("teach me flourish: wave then dance");
  assert.match(await f.run("flourish"), /did not render/);
  assert.equal(f.actions.includes("dance"), false);
});
