import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";

const js = ts.transpileModule(readFileSync(new URL("../src/living-perch.ts", import.meta.url), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;

// Mock IPC and timers. Never inspect a real application or move a window here.
function fixture(run) {
  const api = {},
    calls = [],
    stopped = [],
    controller = new AbortController();
  let tick;
  const invoke = async (name, args) => {
    assert.equal(name, "pet_desktop_perch");
    assert.equal(args.id, "a");
    assert.equal(args.token, "session");
    calls.push(args.action);
    return run?.(args.action);
  };
  const browser = {
    setTimeout: (fn) => {
      tick = fn;
    },
  };
  Function(
    "exports",
    "require",
    "window",
    "crypto",
    "document",
    js,
  )(
    api,
    () => ({ invoke }),
    browser,
    { randomUUID: () => "session" },
    { documentElement: { classList: { contains: () => false } } },
  );
  const start = (paused = () => false) => api.startPerch("a", controller.signal, paused, (m) => stopped.push(m));
  return {
    api,
    start,
    calls,
    stopped,
    controller,
    tick: async () => {
      tick();
      await new Promise(setImmediate);
    },
  };
}

test("perch only matches a direct instruction", () => {
  const { isPerchRequest: match } = fixture().api;
  assert.ok(match("Stay beside this window."));
  assert.ok(match("Can you sit next to the active application?"));
  assert.equal(match("Explain how to stay beside this window"), false);
  assert.equal(match("Sit by this app then click Save"), false);
});

test("late approval cannot override a stop, and a denial never moves the pet", async () => {
  const f = fixture();
  const pending = f.start();
  f.controller.abort();
  assert.match(await pending, /stopped/);
  assert.deepEqual(f.calls, ["start", "stop"]);
  const denied = fixture((action) => {
    if (action === "start") throw "Permission declined";
  });
  assert.match(await denied.start(), /declined/);
  assert.deepEqual(denied.calls, ["start", "stop"]);
});

test("pause suspends movement and loss of the selected window ends tracking", async () => {
  let paused = true,
    gone = false;
  const f = fixture((action) => {
    if (gone && action === "step") throw "Window closed";
  });
  assert.match(await f.start(() => paused), /Resume/);
  assert.deepEqual(f.calls, ["start"]);
  paused = false;
  await f.tick();
  gone = true;
  await f.tick();
  assert.deepEqual(f.calls, ["start", "step", "step", "stop"]);
  assert.deepEqual(f.stopped, ["Window closed"]);
});
