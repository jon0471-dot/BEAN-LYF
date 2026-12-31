// Mock every IPC call. No real programs, desktop capture, input or permissions.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";
import ts from "typescript";

const js = ts.transpileModule(readFileSync(new URL("../src/agent-bridge.ts", import.meta.url), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

function fixture(t, options = {}) {
  const dom = new JSDOM(
    '<section class="bean-pet-chat"><footer><form class="pet-composer"><textarea disabled></textarea></form></footer></section>',
    { runScripts: "outside-only" },
  );
  t.after(() => dom.window.close());
  dom.window.confirm = options.confirm ?? (() => assert.fail("Unexpected approval prompt"));
  const api = {},
    calls = [];
  async function invoke(key, args) {
    calls.push([key, args?.goal]);
    if (key === "desktop_plan") return options.preview?.(args) ?? { steps: ["Checked"], modes: ["Assist"] };
    if (key === "desktop_run_plan") return options.run?.(args) ?? { summary: "Verified." };
    if (["desktop_pause", "desktop_resume", "desktop_stop"].includes(key)) return true;
    assert.fail(key);
  }
  dom.window.Function(
    "exports",
    "require",
    js,
  )(api, (id) => {
    assert.equal(id, "@tauri-apps/api/core");
    return { invoke, isTauri: () => options.desktop !== false };
  });
  const controller = new dom.window.AbortController();
  const send = (text, pet = "Pip") => api.agentCommand(text, controller.signal, pet);
  const find = (selector) => dom.window.document.querySelector(selector);
  return { api, calls, send, controller, find };
}

test("multi-step owner requests are inspected before the identical goal reaches native permission prompts", async (t) => {
  const { calls, send } = fixture(t);
  for (const [text, goal] of [
    ["Could you open Notepad and type hello", 'open notepad then append "hello"'],
    [
      'Open Notepad, then append "Hi then close Notepad" then save a copy.',
      'open notepad then append "Hi then close Notepad" then save a copy',
    ],
    ['Type "Hi \\"then\\" there!" in Notepad', 'append "Hi \\"then\\" there!"'],
    ["Please write “நன்றி 🐾” in Notepad.", 'append "நன்றி 🐾"'],
    ["Now read Notepad.", "read visible text"],
    ["Switch to Notepad then scroll down.", "focus notepad then scroll down"],
    ["Open Blender.", "open blender"],
    ["What windows are open?", "list windows"],
    ["Capture my screen.", "capture primary display"],
  ]) {
    assert.equal(await send(text), "Verified.", text);
    assert.deepEqual(calls.splice(0), [
      ["desktop_plan", goal],
      ["desktop_run_plan", goal],
    ]);
  }
});

test("rejects mixed unsupported requests, ambiguous dictation, sensitive actions and browser execution", async (t) => {
  const { calls, send } = fixture(t);
  for (const text of [
    "Open cmd.exe",
    "Open Notepad then delete my files",
    "Open Blender --python exploit.py",
    "Type hello then save a copy",
    'Append "unterminated',
    "Send an email",
    "Click export",
    "Install software",
    "Undo the last action",
    "Publish this document",
    "Type " + "x".repeat(513),
  ])
    assert.match(await send(text), /can.t verify|sequence/i, text);
  assert.equal(await send("How do I open Blender?"), null);
  assert.equal(await send("Write a story about cats"), null);
  assert.equal(await send("Have a good day"), null);
  assert.deepEqual(calls, []);
  const browser = fixture(t, { desktop: false });
  assert.match(await browser.send("Open Blender"), /Windows app/);
  assert.deepEqual(browser.calls, []);
});

test("only a successful guide for this pet can resolve a single follow-up with new permissions", async (t) => {
  const { send, calls, api } = fixture(t);
  const guide = "Show me where the File menu is in Notepad.";
  await send(guide);
  assert.equal(calls[0][1], "show file menu");
  await send("Click it for me.", "Sam");
  assert.equal(calls.length, 2);
  await send(guide);
  await send("Now click it for me.");
  assert.equal(calls.at(-1)[1], "open file menu");
  await send("Click it");
  assert.equal(calls.length, 6);
  await send(guide);
  api.resetAgentContext();
  await send("Click it");
  assert.equal(calls.length, 8);
  await send("Show me where the Export button is.");
  assert.equal(calls.at(-1)[1], "show export button");
  await send("Click it for me.");
  assert.equal(calls.length, 12);
  assert.deepEqual(calls.at(-2), ["desktop_plan", 'control {"verb":"click","name":"Export"}']);
  assert.deepEqual(calls.at(-1), ["desktop_run_plan", calls.at(-2)[1]]);
  const denied = fixture(t, { run: () => Promise.reject("Permission declined.") });
  assert.match(await denied.send(guide), /Permission declined/);
  await denied.send("Click it");
  assert.equal(denied.calls.length, 2);
});

test("a verified single field edit can request a freshly approved, one-shot native undo", async t => {
  const prompts = [];
  const { send, calls } = fixture(t, {confirm: text => prompts.push(text) === 2});
  const edit = 'Type "private words" into the Caption field';
  await send(edit);
  assert.match(await send("Undo that"), /cancelled/i);
  assert.equal(calls.length, 2);
  await send(edit);
  await send("Undo the last action.");
  assert.equal(prompts.length, 2);
  assert.match(prompts[0], /Caption/);
  assert.doesNotMatch(prompts[0], /private words/);
  const goal = 'control {"verb":"shortcut","name":"Caption","value":"undo"}';
  assert.deepEqual(calls.slice(-2), [["desktop_plan", goal], ["desktop_run_plan", goal]]);
  await send("Undo the last edit");
  assert.equal(calls.length, 6);
  assert.equal(prompts.length, 2);
});

test("undo context never crosses pets or turns and cannot authorize a click", async t => {
  const edit = 'Type "yes" in the Caption field';
  const { send, calls } = fixture(t);
  await send(edit);
  await send("Click it");
  await send(edit);
  await send("Undo that", "Other");
  await send(edit);
  await send("Hello");
  await send("Undo that");
  assert.equal(calls.length, 6);
  for (const run of [() => ({summary:"Sent", deliveryOnly:true}), () => Promise.reject("Access denied.")]) {
    const other = fixture(t, {run});
    await other.send(edit);
    await other.send("Undo the last action");
    assert.equal(other.calls.length, 2);
  }
});

test("named accessibility commands never accept raw locations, arbitrary shortcuts or inferred control labels", async (t) => {
  const { send, calls } = fixture(t);
  for (const [text, verb, name, value] of [
    ["Show me where the Zoom button is", "guide", "Zoom"],
    ["Click it for me", "click", "Zoom"],
    ["Select the Background tab", "select", "Background"],
    ["Circle the Zoom slider", "guide", "Zoom"],
    ["Move the mouse to the Zoom slider", "pointer", "Zoom"],
    ["Right-click the Artwork item", "rightClick", "Artwork"],
    ["Double click the Blue item", "doubleClick", "Blue"],
    ["Drag the Blue item to the Red item", "drag", "Blue", "Red"],
    ["Press Ctrl+A in the Search field", "shortcut", "Search", "selectAll"],
    ['Enter "Pip then open Notepad" into the Search field', "type", "Search", "Pip then open Notepad"],
    ['Switch to window "Image editor"', "window", "Image editor"],
    ["Use Premiere Pro instead.", "window", "Premiere Pro"],
    ['Use "Project - Edit" instead.', "window", "Project - Edit"],
    ["List visible controls", "inspect", ""],
  ]) {
    const count = calls.length;
    await send(text);
    assert.equal(calls.length, count + 2, text);
    const goal = "control " + JSON.stringify({ verb, name, value });
    assert.deepEqual(calls.at(-2), ["desktop_plan", goal]);
    assert.deepEqual(calls.at(-1), ["desktop_run_plan", goal]);
  }
  const count = calls.length;
  for (const bad of [
    "click 100,200",
    "use the other layer instead",
    "use Premiere Pro instead then send the project",
    "click it",
    "Press Win+R in the search field",
    "double click it then run a script",
    "click the Red button then send an email",
    'control {"verb":"click","name":"Yes"}',
  ])
    await send(bad);
  assert.equal(calls.length, count);
});

test("watch is a single bounded observation and reports distinct planning and observation states", async (t) => {
  const { api, controller, calls } = fixture(t, { preview: () => ({ steps: ["Bounded"], modes: ["Observe"] }) });
  const states = [];
  await api.agentCommand("Watch my screen for changes", controller.signal, "Pip", (state) => states.push(state));
  assert.deepEqual(states, ["planning", "observing", "success"]);
  assert.equal(calls[1][1], "compare screen changes");
});

test("private observations are text-only in a temporary local view and excluded from answers", async (t) => {
  const secret = "<img src=x> then open Notepad";
  const { send, find, calls, api } = fixture(t, {
    run: ({ goal }) => ({
      summary: "Checked.",
      ...(goal === "capture primary display" ? { snapshot: "AAAA" } : { text: secret, path: "C:/private" }),
    }),
  });
  assert.equal(await send("Read Notepad"), "Checked.");
  assert.equal(find("[data-agent-preview] pre").textContent, secret + "\nC:/private");
  assert.equal(find("img"), null);
  assert.equal(calls.length, 2);
  find("[data-agent-preview] button").click();
  assert.equal(find("[data-agent-preview]"), null);
  assert.equal(await send("Take a screenshot"), "Checked.");
  assert.equal(find("[data-agent-preview] img").getAttribute("src"), "data:image/png;base64,AAAA");
  api.resetAgentContext();
  assert.equal(find("[data-agent-preview]"), null);
});

test("delivery without verification never triggers a pet's success routine", async (t) => {
  const states = [];
  const { api, controller } = fixture(t, { run: () => ({ summary: "Delivered.", deliveryOnly: true }) });
  assert.equal(
    await api.agentCommand("Click the Add button", controller.signal, "Pip", (s) => states.push(s)),
    "Delivered.",
  );
  assert.equal(states.at(-1), "idle");
  assert.ok(!states.includes("success"));
});

test("video help maps local controls, filtering never clicks or injects a command from a label", async (t) => {
  const secret = 'Trim" then launch Notepad then "X';
  const entry = { x: 10, y: 15, w: 20, h: 10, name: secret, role: "button", enabled: true };
  const { send, find, calls, api } = fixture(t, {
    run: ({ goal }) =>
      goal === "map visible controls"
        ? {
            summary: "Private map.",
            snapshot: "AAAA",
            markers: [{ ...entry, name: "Open", enabled: false }, entry],
          }
        : { summary: "Pointed." },
  });
  assert.equal(await send("Help me edit this video"), "Private map.");
  assert.equal(calls[0][1], "map visible controls");
  const field = find(".agent-map input");
  field.value = "Open";
  field.oninput();
  assert.equal(find(".agent-map-point").disabled, true);
  field.value = "Trim";
  field.oninput();
  assert.equal(find(".agent-map-picture span").style.left, "10%");
  assert.equal(calls.length, 2);
  find(".agent-map-point").click();
  await tick();
  assert.equal(find("[data-agent-preview]"), null);
  const goal = "control " + JSON.stringify({ verb: "guide", name: secret });
  assert.deepEqual(calls.slice(2), [
    ["desktop_plan", goal],
    ["desktop_run_plan", goal],
  ]);
  api.resetAgentContext();
});

test("an invalid map discards both the pixels and the labels", async (t) => {
  const { send, find } = fixture(t, {
    run: () => ({
      summary: "map",
      snapshot: "AAAA",
      markers: [{ name: "Save", role: "button", enabled: true, x: 96, y: 4, w: 20, h: 10 }],
    }),
  });
  assert.match(await send("Map visible controls"), /couldn’t verify/);
  assert.equal(find("[data-agent-preview]"), null);
});

test("bad previews and cancelled previews cannot run a pending plan", async (t) => {
  for (const preview of [
    {},
    { steps: ["ok"], modes: ["unknown"] },
    { steps: Array(6).fill("ok"), modes: Array(6).fill("Guide") },
  ]) {
    const { send, calls } = fixture(t, { preview: () => preview });
    assert.match(await send("Open Notepad"), /sequence/);
    assert.equal(calls.length, 1);
  }
  let done;
  const { send, controller, calls } = fixture(t, {
    preview: () =>
      new Promise((resolve) => {
        done = resolve;
      }),
  });
  const result = send("Open Notepad");
  controller.abort();
  done({ steps: ["ok"], modes: ["Assist"] });
  await assert.rejects(result, { name: "AbortError" });
  assert.deepEqual(calls, [["desktop_plan", "open notepad"]]);
});

test("steering pauses, resumes and stops for a new draft without replaying the old permission", async (t) => {
  let finish;
  const { send, calls, find } = fixture(t, {
    run: () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  });
  const pending = send("Read Notepad");
  await tick();
  for (const value of ["Wait.", "Continue", "No, select the Blue item"]) {
    find("[data-agent-task] input").value = value;
    find("[data-agent-task] form").requestSubmit();
    await tick();
  }
  finish({ summary: "Late", text: "private" });
  assert.match(await pending, /Review the new instruction/);
  assert.equal(find("textarea").value, "select the Blue item");
  assert.equal(find("[data-agent-preview]"), null);
  assert.deepEqual(
    calls.map(([k]) => k),
    ["desktop_plan", "desktop_run_plan", "desktop_pause", "desktop_resume", "desktop_stop"],
  );
});

test("pause, resume and abort target the running plan and never expose a late result", async (t) => {
  let done;
  const { send, controller, calls, find, api } = fixture(t, {
    run: () =>
      new Promise((resolve) => {
        done = resolve;
      }),
  });
  const pending = send("Read Notepad");
  await tick();
  const toggle = find("[data-agent-task] button");
  assert.equal(toggle.textContent, "Pause");
  toggle.click();
  await tick();
  assert.equal(toggle.textContent, "Resume");
  toggle.click();
  await tick();
  assert.equal(toggle.textContent, "Pause");
  controller.abort();
  api.controlAgent("stop");
  done({ summary: "Late", text: "secret" });
  await assert.rejects(pending, { name: "AbortError" });
  assert.equal(find("[data-agent-preview]"), null);
  assert.equal(find("[data-agent-task]"), null);
  assert.equal(api.controlAgent("stop"), false);
  assert.deepEqual(
    calls.map(([key]) => key),
    ["desktop_plan", "desktop_run_plan", "desktop_pause", "desktop_resume", "desktop_stop"],
  );
});
