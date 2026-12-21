// UI fixtures exercise the native contracts only. They do not start Notepad,
// access a microphone, read user files, train weights or prove model inference.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";
import ts from "typescript";

function fixture() {
  const dom = new JSDOM('<!doctype html><body><div id="app"></div></body>', {
    url: "http://localhost/", runScripts: "outside-only",
  });
  const root = dom.window.document.querySelector("#app");
  const get = (selector) => root.querySelector(selector);
  function load(file, imports = {}) {
    const source = readFileSync(new URL("../src/" + file, import.meta.url), "utf8");
    const { outputText } = ts.transpileModule(source, { compilerOptions: {
      module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
    } });
    const mod = { exports: {} };
    const require = (name) => {
      if (name in imports) return imports[name];
      throw new Error("Unexpected module " + name);
    };
    new dom.window.Function("module", "exports", "require", outputText)(mod, mod.exports, require);
    return mod.exports;
  }
  const tool = (invoke) => load("native-tools.ts", { "@tauri-apps/api/core": { invoke } });
  return { dom, root, get, load, tool };
}
const tick = () => new Promise(resolve => setTimeout(resolve, 1));
const plain = (obj) => JSON.parse(JSON.stringify(obj));

test("desktop actions stay opt-in, are single-flight and expose a working Stop", async () => {
  const { dom, root, get, tool } = fixture();
  const calls = [];
  let finish;
  const tools = tool(async (command, args) => {
    calls.push({ command, args });
    if (command === "desktop_stop") return true;
    return new Promise(resolve => { finish = resolve; });
  });
  root.innerHTML = tools.desktopPageMarkup();
  tools.bindDesktop(root, true);
  const run = get("button[type=submit]");
  assert.equal(calls.length, 0);
  const changeTo = (action) => {
    get("[name=action]").value = action;
    get("[name=action]").dispatchEvent(new dom.window.Event("change"));
  };
  changeTo("append");
  const input = get("textarea");
  assert.equal(input.maxLength, 512);
  input.value = "Local only";
  run.click();
  run.click();
  assert.equal(calls.length, 1);
  assert.deepEqual(plain(calls[0]), { command: "desktop_action", args: { request: {
    app: "notepad", action: "append", text: "Local only",
  } } });
  get("[data-stop]").click();
  assert.equal(calls.at(-1).command, "desktop_stop");
  finish({ summary: "Stopped." });
  await tick();
  assert.equal(get("[role=status]").textContent, "Stopped.");
  changeTo("observe");
  run.click();
  assert.deepEqual(plain(calls.at(-1).args.request), { app: "notepad", action: "observe" });
  finish({ summary: "Read", text: "<img src=x onerror=alert(1)>" });
  await tick();
  assert.equal(get("pre").textContent, "<img src=x onerror=alert(1)>");
  assert.equal(get("img"), null);
  get("[data-clear]").click();
  assert.equal(get("pre").textContent, "");
  dom.window.close();
});

test("knowledge search retains the audio wire id and treats every record as untrusted text", async () => {
  const { dom, root, get, tool } = fixture();
  const calls = [];
  const tools = tool(async (command, args) => {
    calls.push({ command, args });
    return [{ title: "<img src=x>", content: "<script>bad()</script>", id: "record", source: "local" }];
  });
  root.innerHTML = tools.knowledgeMarkup();
  tools.bindKnowledge(root, true);
  const audio = get("option[value=GANGZII]");
  assert.equal(audio.textContent, "GANZII");
  audio.selected = true;
  get("input").value = "  speech  ";
  get("button").click();
  await tick();
  assert.deepEqual(plain(calls), [{ command: "knowledge_search", args: { query: "speech", specialist: "GANGZII" } }]);
  assert.equal(get("article img, article script"), null);
  assert.match(get("article").textContent, /<script>bad/);
  dom.window.close();
});

test("recovery requires confirmation again after changing the selected snapshot", async () => {
  const { dom, root, get, tool } = fixture();
  const calls = [];
  const tools = tool(async (command, args) => {
    calls.push({ command, args });
    return command === "list_backups" ? ["one.sqlite3", "two.sqlite3"] : "recovery/<img src=x>";
  });
  root.innerHTML = tools.recoveryMarkup();
  tools.bindRecovery(root, true);
  get("[data-list]").click();
  await tick();
  const recover = get("[data-recover]");
  assert.equal(recover.disabled, true);
  get("[data-confirm]").click();
  get("select").value = "two.sqlite3";
  get("select").dispatchEvent(new dom.window.Event("change"));
  recover.click();
  assert.equal(calls.length, 1);
  get("[data-confirm]").click();
  recover.click();
  await tick();
  assert.deepEqual(plain(calls[1]), { command: "restore_backup", args: { filename: "two.sqlite3" } });
  assert.equal(get("img"), null);
  assert.equal(recover.disabled, true);
  dom.window.close();
});

test("speech follows audio time, skips stale mouth shapes and resets on stop or completion", async () => {
  const { dom, root, get, load } = fixture();
  root.innerHTML = '<button id="floating-creature"><span class="creature-avatar"><span class="creature-mouth"></span></span></button>';
  const mouth = get(".creature-mouth");
  let frame, source, context;
  dom.window.requestAnimationFrame = (callback) => { frame = callback; return 1; };
  dom.window.cancelAnimationFrame = () => { frame = undefined; };
  dom.window.AudioContext = class {
    currentTime = 11;
    constructor() { context = this; }
    async resume() {}
    async decodeAudioData() { return {}; }
    createBufferSource() {
      return source = { connect() {}, start(t) { assert.equal(t, 11); } };
    }
    close() { this.state = "closed"; }
  };
  const { speak } = load("voice.ts", {
    "./voice-capture.js?url&no-inline": { default: "capture.js" },
    "@tauri-apps/api/core": { invoke: async (command) => {
      assert.equal(command, "voice_synthesize");
      return { wav_base64: "AA==", visemes: [
        { ms: 20, shape: "wide" }, { ms: 55, shape: "open" },
        { ms: 100, shape: "round" }, { ms: 260, shape: "closed" },
      ] };
    } },
  });
  for (const mode of ["stop", "complete", "reduced", "portrait"]) {
    if (mode === "portrait") root.innerHTML = '<button id="floating-creature"><img class="approved-portrait"></button>';
    dom.window.matchMedia = () => ({ matches: mode === "reduced" });
    const controller = new dom.window.AbortController();
    const done = speak("Moon", "en", controller.signal, () => {});
    await tick();
    if (mode === "stop" || mode === "complete") {
      assert.equal(mouth.dataset.viseme, "closed");
      context.currentTime = 11.027;
      frame();
      assert.equal(mouth.dataset.viseme, "wide");
      context.currentTime = 11.174;
      frame();
      assert.equal(mouth.dataset.viseme, "round");
    } else {
      assert.equal(frame, undefined);
      assert.equal(mouth.dataset.viseme, undefined);
    }
    if (mode === "stop") controller.abort();
    else source.onended();
    await done;
    assert.equal(frame, undefined);
    assert.equal(mouth.dataset.viseme, undefined);
    assert.equal(context.state, "closed");
  }
  dom.window.close();
});

test("worklet emits clipped mono PCM16 little-endian and keeps silence", () => {
  let processor;
  class AudioWorkletProcessor { port = {}; }
  const src = readFileSync(new URL("../src/voice-capture.js", import.meta.url), "utf8");
  new Function("registerProcessor", "AudioWorkletProcessor", src)((name, cls) => {
    assert.equal(name, "bean-mono-pcm");
    processor = new cls();
  }, AudioWorkletProcessor);
  let bytes;
  processor.port.postMessage = data => { bytes = [...new Uint8Array(data)]; };
  assert.equal(processor.process([[new Float32Array([-2, -.5, 0, 1.1])]]), true);
  assert.deepEqual(bytes, [0, 128, 0, 192, 0, 0, 255, 127]);
});

test("dictation closes the microphone before native processing and abort discards audio", async () => {
  const { dom, load } = fixture();
  let node, releases = 0, calls = 0;
  const track = { addEventListener() {}, stop() { releases++; } };
  dom.window.navigator.mediaDevices = { getUserMedia: async () => ({
    getTracks: () => [track], getAudioTracks: () => [track],
  }) };
  dom.window.AudioWorkletNode = class {
    constructor() { node = this; }
    port = { close() {} };
    disconnect() {}
  };
  dom.window.AudioContext = class {
    constructor({ sampleRate }) { assert.equal(sampleRate, 16000); }
    audioWorklet = { addModule: async () => {} };
    async resume() {}
    createMediaStreamSource() { return { connect() {} }; }
    close() { this.state = "closed"; }
  };
  const { dictate } = load("voice.ts", {
    "./voice-capture.js?url&no-inline": { default: "capture.js" },
    "@tauri-apps/api/core": { invoke: async (command, args) => {
      assert.equal(command, "voice_transcribe");
      assert.equal(releases, 1);
      assert.equal(args.language, "ta");
      assert.equal(Buffer.from(args.pcmBase64, "base64").length, 3200);
      calls++;
      return { text: "வணக்கம்", language: "ta" };
    } },
  });
  const ui = { ready(done) { node.port.onmessage({ data: new ArrayBuffer(3200) }); done(); }, processing() {}, progress() {} };
  const result = await dictate("ta", new dom.window.AbortController().signal, ui);
  assert.equal(result.text, "வணக்கம்");
  const controller = new dom.window.AbortController();
  await assert.rejects(dictate("en", controller.signal, { ...ui, ready() { controller.abort(); } }));
  assert.equal(calls, 1);
  assert.equal(releases, 2);
  dom.window.close();
});

test("Stop releases pending audio setup or decoding even if WebView2 never settles it", { timeout: 2000 }, async (t) => {
  const { dom, load } = fixture();
  t.after(() => dom.window.close());
  const stalled = new Promise(() => {});
  let phase, closed = 0, microphones = 0, syntheses = 0;
  dom.window.navigator.mediaDevices = { getUserMedia() { microphones++; } };
  dom.window.AudioWorkletNode = class {};
  dom.window.AudioContext = class {
    resume() { return phase.endsWith("resume") ? stalled : Promise.resolve(); }
    audioWorklet = { addModule: () => stalled };
    createBufferSource() { return {}; }
    decodeAudioData() { return stalled; }
    close() { closed++; this.state = "closed"; }
  };
  const { dictate, speak } = load("voice.ts", {
    "./voice-capture.js?url&no-inline": { default: "capture.js" },
    "@tauri-apps/api/core": { invoke: async () => { syntheses++; return { wav_base64: "AA==" }; } },
  });
  for (phase of ["capture resume", "capture worklet", "playback resume", "playback decode"]) {
    const controller = new dom.window.AbortController();
    const action = phase.startsWith("capture")
      ? dictate("en", controller.signal, {})
      : speak("hello", "en", controller.signal, assert.fail);
    await tick();
    controller.abort();
    await assert.rejects(action, { name: "AbortError" });
  }
  assert.equal(closed, 4);
  assert.equal(microphones, 0);
  assert.equal(syntheses, 1);
});

test("a missing or already disconnected microphone never starts the capture timer", async (t) => {
  const { dom, load } = fixture();
  t.after(() => dom.window.close());
  let closed = 0, releases = 0;
  const ended = { readyState: "ended", stop() { releases++; } };
  dom.window.AudioWorkletNode = class {};
  dom.window.AudioContext = class {
    async resume() {}
    audioWorklet = { addModule: async () => {} };
    close() { closed++; this.state = "closed"; }
  };
  const { dictate } = load("voice.ts", {
    "./voice-capture.js?url&no-inline": { default: "capture.js" },
    "@tauri-apps/api/core": { invoke: assert.fail },
  });
  for (const tracks of [[], [ended]]) {
    dom.window.navigator.mediaDevices = { getUserMedia: async () => ({
      getTracks: () => tracks, getAudioTracks: () => tracks,
    }) };
    await assert.rejects(dictate("en", new dom.window.AbortController().signal, { ready: assert.fail }), /Microphone disconnected/);
  }
  assert.equal(closed, 2);
  assert.equal(releases, 1);
});

test("resource information is opt-in and keeps nullable readings distinct from zero", async () => {
  const { dom, root, get, tool } = fixture();
  let calls = 0;
  const tools = tool(async command => {
    calls++;
    assert.equal(command, "hardware_status");
    return {
      cpuThreads: 8, cpuUsagePercent: 0, ramTotalBytes: 8 * 2 ** 30, ramAvailableBytes: 2 ** 30,
      diskTotalBytes: null, diskAvailableBytes: null, lowSpec: true, recommendation: "Use one model.",
      adapters: [{ name: "<img src=x>", dedicatedBytes: 4 * 2 ** 30, processLocalBytes: 0, processBudgetBytes: null }],
    };
  });
  root.innerHTML = tools.hardwareMarkup();
  tools.bindHardware(root, true);
  assert.equal(calls, 0);
  get("[data-sample]").click();
  get("[data-sample]").click();
  await tick();
  assert.equal(calls, 1);
  assert.match(get("dl").textContent, /0.0%/);
  assert.match(get("dl").textContent, /8.0 GiB/);
  assert.match(get("dl").textContent, /App usage 0.0 GiB · App budget unavailable/);
  assert.equal(get("img"), null);
  assert.match(get("[role=status]").textContent, /Use one model/);
  dom.window.close();
});

test("expressions respect the active rig and ignore late responses for the replaced illustration", async () => {
  const { dom, root, get, load } = fixture();
  const calls = [];
  let resolveIllustration;
  const { bindExpressions } = load("companion-controls.ts", {
    "./voice": {}, "@tauri-apps/api/event": {},
    "@tauri-apps/api/core": { invoke: async (command, args) => {
      assert.equal(command, "expression_cues");
      calls.push(args.rig);
      if (args.rig === "illustration") return new Promise(resolve => { resolveIllustration = resolve; });
      return [{ key: "listening", label: args.rig, rise: 4, tilt: args.rig === "portrait" ? 5 : 9,
        duration: 600, face: args.rig === "avatar" ? { eyes: 110, mouth: 75, frown: false } : null }];
    } },
  });
  root.innerHTML = '<button id="floating-creature"><div class="creature-avatar"></div></button>' +
    '<details><summary>More</summary><label hidden><select data-expression></select></label></details>';
  bindExpressions(root);
  root.dataset.task = "listening";
  await tick();
  const pet = get("button");
  assert.equal(pet.dataset.cue, "listening");
  assert.equal(pet.style.getPropertyValue("--cue-eye-height"), "11%");
  assert.equal(get("select").disabled, true);
  pet.innerHTML = '<div class="built-in-art"></div>';
  await tick();
  pet.innerHTML = '<img class="approved-portrait">';
  await tick();
  resolveIllustration([]);
  await tick();
  assert.deepEqual(calls, ["avatar", "illustration", "portrait"]);
  assert.equal(get("option[value=listening]").textContent, "portrait");
  assert.equal(pet.style.getPropertyValue("--cue-tilt"), "5deg");
  root.dataset.task = "idle";
  await tick();
  assert.equal(pet.dataset.cue, undefined);
  get("details").open = true;
  get("select").value = "listening";
  get("select").dispatchEvent(new dom.window.Event("change"));
  assert.equal(get("details").open, false);
  assert.equal(pet.dataset.cue, "listening");
  dom.window.close();
});

test("local projects are explicit, single-flight, cancellable and render output as text", async () => {
  const { dom, root, get, load } = fixture();
  const calls = [];
  let finish;
  const project = load("projects.ts", {
    "@tauri-apps/api/core": { invoke(command, args) {
      calls.push({ command, args });
      if (command === "project_stop") return Promise.resolve(true);
      return new Promise(resolve => { finish = resolve; });
    } },
    "@tauri-apps/api/event": { listen: async () => () => {} },
  });
  root.innerHTML = project.projectsMarkup();
  project.bindProjects(root, true);
  assert.equal(calls.length, 0);
  get("textarea").value = "Square an integer";
  get("button[type=submit]").click();
  get("button[type=submit]").click();
  assert.equal(calls.length, 1);
  assert.deepEqual(plain(calls[0]), { command: "project_create", args: { request: {
    goal: "Square an integer", kind: "rust_function", language: "en"
  } } });
  get("[data-project-stop]").click();
  assert.equal(calls[1].command, "project_stop");
  finish({ path: "project", preview: "<img src=x>", manifest: { sha256: { "lib.rs": "hash" } } });
  await tick();
  assert.equal(get("pre").textContent, "<img src=x>");
  assert.equal(get("pre img"), null);
  assert.equal(get("[type=submit]").disabled, false);
  get("[name=kind]").value = "narration";
  get("[name=kind]").dispatchEvent(new dom.window.Event("change"));
  assert.equal(get("[name=language]").parentElement.hidden, false);
  dom.window.close();
});

test("Notepad preview displays plain text, binds the exact goal and needs an explicit run", async () => {
  const { dom, root, get, tool } = fixture();
  const calls = [];
  let finish;
  const tools = tool(async (command, args) => {
    calls.push({ command, args });
    if (command === "desktop_plan") return { steps: ["Open Notepad", 'Append "<img src=x>"', "Save a copy"] };
    if (command === "desktop_stop") return true;
    return new Promise(resolve => { finish = resolve; });
  });
  root.innerHTML = tools.desktopPageMarkup();
  tools.bindDesktop(root, true);
  const goal = get("[name=goal]");
  const preview = get("[data-preview]");
  const run = get("[data-run-plan]");
  assert.equal(goal.maxLength, 3072);
  assert.equal(preview.disabled, true);
  assert.equal(run.disabled, true);
  const setGoal = line => {
    goal.value = line;
    goal.dispatchEvent(new dom.window.Event("input"));
  };
  const line = 'Open Notepad then append "<img src=x>" then save a copy';
  setGoal(line);
  preview.click();
  await tick();
  assert.deepEqual(plain(calls), [{ command: "desktop_plan", args: { goal: line } }]);
  assert.equal(get("[data-steps]").children.length, 3);
  assert.match(get("[data-steps]").textContent, /<img src=x>/);
  assert.equal(get("img"), null);
  setGoal("Open Notepad");
  run.click();
  assert.equal(calls.length, 1);
  assert.equal(get("[data-preview-panel]").hidden, true);
  setGoal(line);
  preview.click();
  await tick();
  run.click();
  run.click();
  get("#desktop-tool [type=submit]").click();
  assert.equal(calls.length, 3);
  assert.deepEqual(plain(calls.at(-1)), { command: "desktop_run_plan", args: { goal: line } });
  assert.equal(goal.disabled, true);
  assert.equal(get("[data-busy]").hidden, false);
  get("[data-stop]").click();
  assert.equal(calls.at(-1).command, "desktop_stop");
  finish({ summary: "Stopped after one step.", text: "<script>bad()</script>" });
  await tick();
  assert.equal(get("[role=status]").textContent, "Stopped after one step.");
  assert.equal(get("pre").textContent, "<script>bad()</script>");
  assert.equal(get("script"), null);
  assert.equal(run.disabled, true);
  assert.equal(get("[data-busy]").hidden, true);
  dom.window.close();
});

test("changed, stale and oversized Notepad plans cannot run", async () => {
  const { dom, root, get, tool } = fixture();
  const calls = [];
  let complete;
  const tools = tool(async command => {
    calls.push(command);
    return new Promise(resolve => { complete = resolve; });
  });
  root.innerHTML = tools.desktopPageMarkup();
  tools.bindDesktop(root, true);
  const goal = get("[name=goal]");
  goal.value = "Read visible text";
  goal.dispatchEvent(new dom.window.Event("input"));
  get("[data-preview]").click();
  goal.value = "Open Notepad";
  goal.dispatchEvent(new dom.window.Event("input"));
  complete({ steps: ["Read visible text"] });
  await tick();
  get("[data-run-plan]").click();
  assert.equal(get("[data-steps]").children.length, 0);
  get("[data-preview]").click();
  complete({ steps: Array(6).fill("Open Notepad") });
  await tick();
  get("[data-run-plan]").click();
  assert.deepEqual(calls, ["desktop_plan", "desktop_plan"]);
  assert.equal(get("[data-run-plan]").disabled, true);
  assert.match(get("[role=status]").textContent, /one to five/);
  dom.window.close();
});

function conversationFixture({ available = true, reply = async () => "Local response" } = {}) {
  const { dom, root, get, load } = fixture();
  Object.defineProperty(dom.window.document, "hidden", { value: false, configurable: true });
  root.innerHTML = '<span data-task-label></span><progress data-task-progress></progress>' +
    '<details class="companion-menu"><label><select data-expression></select></label></details>' +
    '<div id="floating-creature"></div><textarea id="cloud-prompt">unsent</textarea>' +
    '<button data-chat></button><button data-through></button><button data-voice></button>' +
    '<button data-stop></button><button data-close></button><section id="voice-sheet" hidden>' +
    '<button data-voice-close></button><button data-record></button><button data-speak></button>' +
    '<select data-language><option value="auto">Auto</option></select><button data-converse></button>' +
    '<p data-voice-status></p></section>';
  const events = [];
  const contexts = [];
  let utterances = 0;
  const { bindCompanionControls } = load("companion-controls.ts", {
    "@tauri-apps/api/core": { invoke: async (command, args) => {
      if (command === "expression_cues") return [];
      events.push(command);
      if (command === "riishe_request") {
        assert.equal(args.method, "status");
        return { available, speech_available: true, specialists: [{ display_name: "GANZII", route_available: true }] };
      }
      if (command === "voice_stop") return true;
      assert.equal(command, "voice_reply");
      contexts.push(plain(args));
      return reply();
    } },
    "@tauri-apps/api/event": { listen: async () => () => {} },
    "./voice": {
      async dictate(lang, signal, ui) {
        assert.equal(lang, "auto");
        assert.equal(ui.handsFree, true);
        assert.equal(signal.aborted, false);
        events.push("listen");
        ui.ready();
        assert.equal(root.dataset.task, "listening");
        ui.processing();
        return { text: "Open Notepad " + ++utterances, language: utterances % 2 ? "ta" : "en" };
      },
      async speak(text, language, signal, playing) {
        playing();
        events.push("speak-" + language);
        assert.equal(signal.aborted, false);
        assert.equal(root.dataset.task, "speaking");
        assert.equal(text, "Local response");
      },
    },
  });
  bindCompanionControls(root, true);
  get("[data-voice]").click();
  assert.deepEqual(events, []);
  get("[data-converse]").click();
  return { dom, root, get, events, contexts };
}

test("hands-free uses private turns, changes language, bounds context and leaves drafts alone", async () => {
  const { dom, get, root, events, contexts } = conversationFixture();
  await tick();
  assert.deepEqual(events, ["riishe_request", ...Array(3).fill([
    "listen", "voice_reply", "speak-ta", "listen", "voice_reply", "speak-en",
  ]).flat()]);
  assert.deepEqual(contexts.map(c => c.recent.length), [0, 1, 2, 2, 2, 2]);
  assert.equal(contexts.at(-1).recent[0].question, "Open Notepad 4");
  assert.equal(get("#cloud-prompt").value, "unsent");
  assert.equal(root.dataset.task, "idle");
  assert.match(get("[data-voice-status]").textContent, /Six replies/);
  dom.window.close();
});

test("missing speech runtimes stop hands-free before requesting microphone access", async () => {
  const { dom, root, events } = conversationFixture({ available: false });
  await tick();
  assert.deepEqual(events, ["riishe_request"]);
  assert.equal(root.dataset.task, "error");
  dom.window.close();
});

test("Stop, Escape or hiding during a reply prevents playback and microphone restart", async () => {
  for (const action of ["stop", "escape", "hidden"]) {
    let finish;
    const { dom, root, get, events } = conversationFixture({
      reply: () => new Promise(resolve => { finish = resolve; }),
    });
    await tick();
    assert.equal(root.dataset.task, "thinking");
    if (action === "stop") get("[data-stop]").click();
    if (action === "escape") dom.window.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Escape" }));
    if (action === "hidden") {
      Object.defineProperty(dom.window.document, "hidden", { value: true });
      dom.window.document.dispatchEvent(new dom.window.Event("visibilitychange"));
    }
    finish("Local response");
    await tick();
    assert.deepEqual(events, ["riishe_request", "listen", "voice_reply", "voice_stop"]);
    assert.equal(root.dataset.task, "idle");
    dom.window.close();
  }
});

test("hands-free capture serializes activity checks and shuts the microphone before transcription", async () => {
  for (const started of [true, false]) {
    const { dom, load } = fixture();
    const calls = [];
    let node;
    const track = { addEventListener() {}, stop() { calls.push("off"); } };
    dom.window.navigator.mediaDevices = { getUserMedia: async () => ({
      getTracks: () => [track], getAudioTracks: () => [track],
    }) };
    dom.window.AudioWorkletNode = class {
      constructor() { node = this; }
      port = { close() {} };
      disconnect() {}
    };
    dom.window.AudioContext = class {
      audioWorklet = { addModule: async () => {} };
      async resume() {}
      createMediaStreamSource() { return { connect() {} }; }
      close() { this.state = "closed"; }
    };
    const { dictate } = load("voice.ts", {
      "./voice-capture.js?url&no-inline": { default: "capture.js" },
      "@tauri-apps/api/core": { invoke: async (command, args) => {
        calls.push(command);
        if (command === "voice_activity") {
          assert.equal(Buffer.from(args.pcmBase64, "base64").length, 6400);
          await tick();
          return { started, done: !!args.previous };
        }
        assert.equal(Buffer.from(args.pcmBase64, "base64").length, 12800);
        return { text: "hello", language: "en" };
      } },
    });
    const pending = dictate("en", new dom.window.AbortController().signal, {
      handsFree: true, processing() {}, progress() {}, ready() {
        for (let i = 0; i < 75; i++) node.port.onmessage({ data: new ArrayBuffer(256) });
        assert.deepEqual(calls, ["voice_activity"]);
      },
    });
    if (started) assert.equal((await pending).text, "hello");
    else await assert.rejects(pending, /No speech/);
    assert.deepEqual(calls, ["voice_activity", "voice_activity", "off", ...(started ? ["voice_transcribe"] : [])]);
    dom.window.close();
  }
});
