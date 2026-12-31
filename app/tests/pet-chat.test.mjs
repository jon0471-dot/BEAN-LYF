import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";
import ts from "typescript";

const script = ts.transpileModule(
  readFileSync(new URL("../src/pet-chat.ts", import.meta.url), "utf8"),
  { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } },
).outputText;
const tick = () => new Promise((resolve) => setTimeout(resolve, 2));
const plain = (data) => JSON.parse(JSON.stringify(data));

async function chat(t, { config = {}, voice = false, audio, turn, history, installed = true, discoveryError, channel, live } = {}) {
  const dom = new JSDOM('<main></main>', { url: "http://localhost", runScripts: "outside-only" });
  t.after(() => dom.window.close());
  if (channel) dom.window.BroadcastChannel = channel;
  const host = dom.window.document.querySelector("main");
  const get = (selector) => host.querySelector(selector);
  const calls = [], states = [], saved = [], copies = [];
  Object.defineProperty(dom.window.navigator, "clipboard", { value: { writeText: async (text) => copies.push(text) } });
  const invoke = async (cmd, args) => {
    calls.push({ cmd, args });
    if (cmd === "riishe_request" && discoveryError) throw Error(discoveryError);
    if (cmd === "riishe_request") return {
      specialists: ["RIISHE", "GIFTZ", "GANGZII"].map((id) => ({
        id, reason: "Install " + id, route_available: installed, chat_available: id !== "GANGZII" && installed,
      })),
      speech_available: installed,
    };
    if (cmd === "pet_chat_history") return history?.(args) || [];
    if (cmd === "pet_chat_turn") return turn?.(args) || "Hi";
    if (cmd === "pet_chat_clear") return 2;
    if (cmd.endsWith("_stop")) return true;
    throw Error(cmd);
  };
  const modules = {
    "@tauri-apps/api/core": {
      invoke,
      Channel: class { constructor(callback) { this.onmessage = callback; } },
    },
    "./voice": audio ?? {},
    "./pet-chat.css": {},
  };
  const exports = {};
  new dom.window.Function("exports", "require", script)(exports, (key) => modules[key]);
  const pet = { id: "meadow", revision: 7, name: "Pip <script>", config };
  const dispose = exports.mountPetChat(host, pet, voice, (state) => states.push(state), async (updated) => {
    saved.push(updated);
    return { ...updated, revision: updated.revision + 1 };
  }, () => {}, live);
  await tick();
  const send = (value) => { get("textarea").value = value; get("[data-send]").click(); };
  return { get, send, host, calls, states, saved, copies, dispose };
}

test("typed and final voice instructions use the same local handler and never dispatch provisional speech", async t=>{
  const accepted=[];
  const live={command:async text=>{accepted.push(text);return "Rendered."},reset(){},cancel(){}};
  const audio={dictate:async(lang,signal,ui)=>{ui.ready(()=>{});ui.partial("Delete this");ui.processing();return {language:"en",text:"Jump."}},speak:async()=>{}};
  const {send,get,calls}=await chat(t,{voice:true,live,audio});
  send("Wave at me");
  await tick();
  get("[data-mic]").click();
  await tick();
  assert.deepEqual(accepted,["Wave at me","Jump."]);
  assert.ok(!calls.some(x=>x.cmd==="pet_chat_turn"));
});

test("offline command mode stays available when language model discovery fails",async t=>{
  const accepted=[];
  const live={command:async text=>{accepted.push(text);return "Stopped."},reset(){},cancel(){}};
  const {send,get}=await chat(t,{live,installed:false});
  assert.equal(get("[data-send]").disabled,false);
  send("Stop.");
  await tick();
  assert.deepEqual(accepted,["Stop."]);
});

test("chat streams untrusted text, copies the finished answer and keeps only this session’s context", async (t) => {
  let release;
  const turn = ({ tokens }) => {
    tokens.onmessage("<svg onload=alert(1)>");
    return new Promise((resolve) => { release = resolve; });
  };
  const { get, send, calls, states, copies } = await chat(t, { turn, config: { greeting: "<script>x</script>" } });
  assert.equal(get("script"), null);
  send("Hello");
  assert.match(get("[data-turns]").textContent, /<svg onload/);
  assert.equal(get(".pc-reply svg"), null);
  assert.equal(get("[data-stop-chat]").hidden, false);
  release("<b>Hello</b>");
  await tick();
  assert.equal(get(".pc-reply b"), null);
  get(".pc-reply:last-child button").click();
  assert.deepEqual(copies, ["<b>Hello</b>"]);
  assert.deepEqual(states, ["thinking", "idle"]);
  send("Next");
  const request = calls.at(-1).args.input;
  assert.equal(request.companionId, "meadow");
  assert.equal(request.revision, 7);
  assert.deepEqual(plain(request.recent), [{ question: "Hello", answer: "<b>Hello</b>" }]);
  assert.equal(calls.some((c) => c.cmd === "pet_chat_history"), false);
  release("Bye");
  await tick();
});

test("stop and disposal cancel only the matching chat and audio request and discard late output", async (t) => {
  let release;
  const turn = () => new Promise((resolve) => { release = resolve; });
  const { get, send, calls, dispose } = await chat(t, { turn });
  send("Try again");
  const { requestId } = calls.at(-1).args.input;
  get("[data-stop-chat]").click();
  assert.equal(calls.at(-2).cmd, "pet_chat_stop");
  assert.equal(calls.at(-2).args.requestId, requestId);
  assert.equal(calls.at(-1).cmd, "voice_stop");
  assert.equal(calls.at(-1).args.requestId, requestId);
  release("late");
  await tick();
  assert.equal(get("textarea").value, "Try again");
  assert.equal(get(".pc-reply"), null);
  send("Again");
  dispose();
  release("late");
  await tick();
  assert.equal(get(".bean-pet-chat"), null);
  assert.equal(calls.filter((c) => c.cmd === "pet_chat_stop").length, 2);
});

test("saved history pages by pet and changing assistant preferences preserves unrelated profile fields", async (t) => {
  const history = ({ before }) => before ? [{ id: 1, question: "Old", answer: "Good" }] :
    Array.from({ length: 24 }, (_, i) => ({ id: i + 2, question: "Q" + i, answer: "A" + i }));
  const { get, calls, saved, send } = await chat(t, { history, config: { memory: "local", skin: "amber" } });
  assert.equal(get(".pc-user div").textContent, "Q0");
  get("[data-earlier]").click();
  await tick();
  assert.deepEqual(plain(calls.at(-1).args), { companionId: "meadow", revision: 7, before: 2 });
  assert.equal(get(".pc-user div").textContent, "Old");
  get("[data-options]").click();
  get("[name=language]").value = "ta";
  get("[name=engine]").value = "GIFTZ";
  get("[name=voice]").value = "m3";
  get("[name=pitch]").value = "67";
  assert.equal(get("[name=voiceSend]").value, "smart");
  get("[name=voiceSend]").value = "review";
  get(".pet-preferences [type=submit]").click();
  await tick();
  assert.deepEqual(plain(saved[0].config), {
    memory: "local", skin: "amber", language: "ta", engine: "GIFTZ", voice: "m3", pitch: "67", rate: "175", voiceSend: "review",
  });
  send("testing");
  assert.equal(calls.at(-1).args.input.revision, 8);
  await tick();
  get("[data-options]").click();
  get("[data-erase]").click();
  get("[data-cancel-clear]").click();
  assert.equal(calls.some((c) => c.cmd === "pet_chat_clear"), false);
  get("[data-erase]").click();
  get("[data-clear-chat]").click();
  await tick();
  assert.equal(calls.at(-1).cmd, "pet_chat_clear");
  assert.deepEqual(plain(calls.at(-1).args), { companionId: "meadow", revision: 8, confirmed: true });
  assert.equal(get(".pc-reply"), null);
});

test("mic and voice checks use unsaved settings without creating a turn or altering a draft", async (t) => {
  const played = [];
  const audio = {
    async dictate(language, signal, ui) {
      assert.equal(language, "ta");
      assert.equal(ui.handsFree, true);
      assert.equal(ui.meterOnly, false);
      await new Promise((resolve) => { ui.ready(resolve); ui.level(.25); });
      ui.processing();
      return { text: "வணக்கம் <script>test</script>", language };
    },
    async speak(text, language, signal, playing, options) {
      played.push({ text, language, options });
      playing();
    },
  };
  const { get, calls, states, saved } = await chat(t, { audio, config: { memory: "local", voiceSend: "send" } });
  get("textarea").value = "A private draft.";
  get("[data-options]").click();
  get("[name=language]").value = "ta";
  get("[name=rate]").value = "130";
  get("[name=pitch]").value = "26";
  get("[name=voice]").value = "m3";
  const mic = get("[data-test-mic]"), level = get("[data-level]");
  assert.equal(level.hidden, true);
  mic.click();
  assert.equal(states.at(-1), "listening");
  assert.equal(mic.textContent, "Finish");
  assert.equal(level.hidden, false);
  assert.equal(level.value, .5);
  assert.equal(get("[data-test-stop]").disabled, false);
  assert.equal(get("[name=language]").disabled, true);
  mic.click();
  await tick();
  assert.equal(level.hidden, true);
  assert.equal(level.value, 0);
  assert.equal(get("[data-test-result]").textContent, "வணக்கம் <script>test</script>");
  assert.equal(get("script"), null);
  const doc = mic.ownerDocument;
  Object.defineProperty(doc, "hidden", { value: true, configurable: true });
  doc.dispatchEvent(new doc.defaultView.Event("visibilitychange"));
  assert.equal(get("[data-test-result]").textContent, "");
  Object.defineProperty(doc, "hidden", { value: false });
  mic.click();
  mic.click();
  await tick();
  assert.equal(get("[data-test-clear]").hidden, false);
  get("[data-test-clear]").click();
  assert.equal(get("[data-test-result]").textContent, "");
  get("[data-test-voice]").click();
  await tick();
  assert.equal(played.length, 1);
  assert.match(played[0].text, /வணக்கம்/);
  assert.equal(played[0].language, "ta");
  assert.deepEqual(plain(played[0].options.voice), { variant: "m3", rate: 130, pitch: 26 });
  assert.deepEqual(states.slice(-3), ["thinking", "speaking", "idle"]);
  get("[data-options]").click();
  assert.equal(get("textarea").value, "A private draft.");
  assert.equal(get("[data-test-result]").textContent, "");
  get("[data-options]").click();
  assert.equal(get("[name=language]").value, "auto");
  assert.deepEqual(saved, []);
  assert.deepEqual(calls.map(c => c.cmd), ["riishe_request", "pet_chat_history"]);
});

test("speaker preview is disabled without eSpeak and mic level works without chat or Whisper", async (t) => {
  let checked = false;
  const audio = {
    async dictate(language, signal, ui) {
      assert.equal(ui.meterOnly, true);
      checked = true;
      return { text: "", language };
    },
  };
  const { get, calls } = await chat(t, { audio, installed: false });
  get("[data-options]").click();
  assert.equal(get("[data-test-voice]").disabled, true);
  assert.match(get("[data-test-help]").textContent, /Mic level only/);
  get("[data-test-mic]").click();
  await tick();
  assert.equal(checked, true);
  assert.match(get("[data-test-result]").textContent, /Transcription is off/);
  assert.deepEqual(calls.map(c => c.cmd), ["riishe_request"]);
});

for (const action of ["Stop", "hide", "Escape", "close"]) {
  test(action + " cancels a mic test even with voice mode off and ignores late recognition", async (t) => {
    let release, current;
    const audio = {
      async dictate(language, signal, ui) {
        current = signal;
        ui.processing();
        await new Promise(resolve => { release = resolve; });
        return { text: "late", language };
      },
    };
    const { get, calls, host } = await chat(t, { audio });
    const result = get("[data-test-result]");
    get("[data-options]").click();
    get("[data-test-mic]").click();
    const doc = host.ownerDocument;
    if (action === "Stop") get("[data-test-stop]").click();
    if (action === "hide") {
      Object.defineProperty(doc, "hidden", { value: true });
      doc.dispatchEvent(new doc.defaultView.Event("visibilitychange"));
    }
    if (action === "Escape") get("form").dispatchEvent(new doc.defaultView.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    if (action === "close") get("[data-close-chat]").click();
    assert.equal(current.aborted, true);
    release();
    await tick();
    assert.equal(result.textContent, "");
    assert.deepEqual(calls.map(c => c.cmd), ["riishe_request", "voice_stop"]);
  });
}

test("a reviewed voice draft sends only the correction to this pet and protects typed drafts", async (t) => {
  const spoken = [];
  const audio = {
    async dictate() { return { text: "Namaskara", language: "en" }; },
    async speak(text) { spoken.push(text); },
  };
  const { get, calls, send } = await chat(t, { voice: true, audio, config: { language: "kn", memory: "local" } });
  const input = get("textarea");
  const mic = get("[data-mic]");
  input.value = "unsent";
  input.dispatchEvent(new input.ownerDocument.defaultView.Event("input"));
  assert.equal(mic.disabled, true);
  input.value = "";
  input.dispatchEvent(new input.ownerDocument.defaultView.Event("input"));
  mic.click();
  await tick();
  assert.equal(input.value, "Namaskara");
  assert.match(get("[data-chat-note]").textContent, /Review/);
  assert.equal(get(".pc-user"), null);
  assert.deepEqual(spoken, []);
  assert.equal(mic.disabled, true);
  assert.equal(get("[data-discard-voice]").hidden, false);
  get("[data-discard-voice]").click();
  assert.equal(input.value, "");
  assert.equal(mic.disabled, false);
  mic.click();
  await tick();
  assert.equal(calls.some((c) => c.cmd === "pet_chat_turn"), false);
  send("ನಮಸ್ಕಾರ");
  await tick();
  const exchanges = calls.filter((c) => c.cmd === "pet_chat_turn");
  assert.equal(exchanges.length, 1);
  assert.equal(exchanges[0].args.input.question, "ನಮಸ್ಕಾರ");
  assert.deepEqual(plain(exchanges[0].args.input.recent), []);
  assert.deepEqual(spoken, ["Hi"]);
  assert.equal(input.value, "");
  assert.equal(get("[data-discard-voice]").hidden, true);
});

for (const [language, text, gestureSuggestion, meaning] of [
  ["ta", "Wrong words", "கை அசை", "Wave"],
  ["hi", "", "कूदो", "Jump"],
  ["en", "done", "dance pannu", "Dance"],
  ["auto", "why", "wake up", "wake up"],
]) {
  test("a manual " + language + " gesture hint stays reversible and requires Send", async t => {
    const accepted = [];
    const live = { command: async value => { accepted.push(value); return "Rendered."; }, reset(){}, cancel(){} };
    const audio = {
      async dictate(_, signal, ui) {
        assert.equal(ui.gestureHints, true);
        return { language, text, gestureSuggestion };
      },
      async speak() {},
    };
    const { get } = await chat(t, { live, audio, voice:true, config:{language,voiceSend:"send"} });
    const hint = get("[data-gesture-hint]"), draft = get("textarea");
    get("[data-mic]").click();
    await tick();
    assert.equal(draft.value, text);
    assert.equal(hint.hidden, false);
    assert.ok(hint.textContent.includes(meaning));
    hint.click();
    assert.equal(draft.value, gestureSuggestion);
    hint.click();
    assert.equal(draft.value, text);
    hint.click();
    assert.deepEqual(accepted, []);
    get("[data-send]").click();
    await tick();
    assert.deepEqual(accepted, [gestureSuggestion]);
    assert.equal(hint.hidden, true);
    assert.equal(hint.textContent, "");
  });
}

test("edits and discard clear acoustic suggestions and arbitrary candidates are never offered", async t => {
  const accepted = [];
  const live = {command:async text => {accepted.push(text); return "Rendered.";}, reset(){}, cancel(){}};
  let gestureSuggestion = "open a file";
  const audio = {async dictate() {return {language:"en", text:"jump", gestureSuggestion};}, async speak(){}};
  const { get } = await chat(t, {live, audio, voice:true, config:{voiceSend:"send"}});
  const hint = get("[data-gesture-hint]");
  get("[data-mic]").click();
  await tick();
  assert.equal(hint.hidden, true);
  get("[data-discard-voice]").click();
  gestureSuggestion = "wave";
  get("[data-mic]").click();
  await tick();
  assert.equal(hint.hidden, false);
  get("textarea").value = "edited";
  get("textarea").oninput();
  assert.equal(hint.hidden, true);
  hint.click();
  assert.equal(get("textarea").value, "edited");
  get("[data-discard-voice]").click();
  assert.equal(hint.textContent, "");
  assert.equal(get("textarea").value, "");
  assert.deepEqual(accepted, []);
});

test("incompatible recognition stays editable even in immediate mode and corrections wait for Send", async t => {
  const accepted = [];
  const live = { command: async text => { accepted.push(text); return "Rendered."; }, reset(){}, cancel(){} };
  const audio = { async dictate() { return { language: "ta", text: "인게 ما" }; }, async speak() {} };
  const {get} = await chat(t, { live, audio, voice:true, config:{voiceSend:"send"} });
  get("[data-mic]").click();
  await tick();
  const picker=get("[data-voice-correction]");
  assert.equal(picker.hidden,false);
  picker.value="இங்கே வா";
  picker.onchange();
  assert.equal(get("textarea").value,"இங்கே வா");
  assert.deepEqual(accepted,[]);
  get("[data-send]").click();
  await tick();
  assert.deepEqual(accepted,["இங்கே வா"]);
  assert.equal(picker.hidden,true);
});

for (const [label, config, language, text, expected] of [
  ["Tanglish command", {}, "en", "Dance pannu", false],
  ["detected Telugu", {}, "te", "Namaskaram", false],
  ["detected Hindi", {}, "hi", "नमस्ते", false],
  ["mixed script", {}, "en", "Hello வணக்கம்", false],
  ["selected Malayalam", { language: "ml" }, "en", "Namaskaram", false],
  ["unrecognized language", {}, undefined, "Hello", false],
  ["English", {}, "en", "Hello", true],
  ["English with mandatory review", { voiceSend: "review" }, "en", "Hello", false],
  ["oversized dictation", { voiceSend: "send" }, "en", "x".repeat(2001), false],
]) {
  test("voice review policy handles " + label, async (t) => {
    const audio = { async dictate() { return { text, language }; }, async speak() {} };
    const { get, calls } = await chat(t, { voice: true, config, audio });
    get("[data-mic]").click();
    await tick();
    assert.equal(calls.some((c) => c.cmd === "pet_chat_turn"), expected);
    assert.equal(get("textarea").value, expected ? "" : text);
    assert.equal(get("[data-send]").disabled, text.length > 2000);
    if (!expected) {
      get("[data-options]").click();
      get("[data-erase]").click();
      get("[data-clear-chat]").click();
      await tick();
      assert.equal(get("textarea").value, "");
      assert.equal(get("[data-discard-voice]").hidden, true);
    }
  });
}

test("turn-based voice waits for a gesture and finishes recognition before generating and speaking", async (t) => {
  let done;
  const events = [];
  const audio = {
    async dictate(language, signal, ui) {
      assert.equal(language, "ta");
      assert.equal(ui.handsFree, true);
      events.push("record");
      await new Promise((resolve) => { done = resolve; ui.ready(resolve); });
      ui.processing();
      events.push("transcribed");
      return { text: "வணக்கம்" };
    },
    async speak(text, language, signal, playing, settings) {
      assert.equal(text, "Hello");
      assert.equal(language, "ta");
      assert.deepEqual(plain(settings.voice), { variant: "f3", rate: 145, pitch: 72 });
      playing();
      events.push("play");
    },
  };
  const turn = ({ input }) => {
    assert.equal(input.question, "வணக்கம்");
    assert.equal(input.spoken, true);
    events.push("reply");
    return "Hello";
  };
  const { get, states } = await chat(t, {
    voice: true, audio, turn, config: { language: "ta", voice: "f3", rate: "145", pitch: "72", voiceSend: "send" },
  });
  assert.deepEqual(events, []);
  get("[data-mic]").click();
  assert.equal(get("[data-mic]").textContent, "Finish");
  assert.equal(typeof done, "function");
  get("[data-mic]").click();
  await tick();
  assert.deepEqual(events, ["record", "transcribed", "reply", "play"]);
  assert.equal(states[0], "listening");
  assert.deepEqual(states.slice(-2), ["speaking", "idle"]);
});

test("missing models disable generation but preserve local history and clear controls", async (t) => {
  const { get, calls } = await chat(t, { config: { memory: "local" }, voice: true, installed: false });
  assert.equal(get("[data-send]").disabled, true);
  assert.equal(get("[data-mic]").disabled, true);
  assert.equal(get("[data-chat-note]").textContent, "Install RIISHE");
  get("[data-options]").click();
  assert.equal(get("[data-erase]").disabled, false);
  assert.equal(calls.some((c) => c.cmd === "pet_chat_history"), true);
});

test("local conversations remain readable and erasable when model discovery fails", async (t) => {
  const { get, calls } = await chat(t, {
    discoveryError: "Model service is unavailable", config: { memory: "local" },
    history: () => [{ id: 1, question: "Hello", answer: "Welcome" }],
  });
  assert.equal(get(".pc-reply div").textContent, "Welcome");
  assert.equal(get("[data-send]").disabled, true);
  get("[data-options]").click();
  get("[data-erase]").click();
  get("[data-clear-chat]").click();
  await tick();
  assert.equal(calls.at(-1).cmd, "pet_chat_clear");
  assert.equal(get(".pc-reply"), null);
});

test("clearing chat invalidates the same pet's other open panel without sending its text", async (t) => {
  const peers = new Set(), messages = [];
  class Channel {
    constructor(name) { this.name = name; peers.add(this); }
    postMessage(data) {
      messages.push(data);
      for (const peer of peers) {
        if (peer !== this && peer.name === this.name) peer.onmessage({ data });
      }
    }
    close() { peers.delete(this); }
  }
  const main = await chat(t, { channel: Channel });
  const floating = await chat(t, { channel: Channel });
  assert.ok([...peers].every(peer => peer.name === "bean-pet-chat:meadow"));
  floating.send("Private text");
  await tick();
  assert.equal(floating.get(".pc-user div").textContent,"Private text");
  main.get("[data-options]").click();
  main.get("[data-erase]").click();
  main.get("[data-clear-chat]").click();
  await tick();
  assert.equal(floating.get(".pc-user"), null);
  assert.deepEqual(messages, ["cleared"]);
  floating.send("Fresh");
  assert.deepEqual(plain(floating.calls.at(-1).args.input.recent), []);
  await tick();
  main.dispose();
  floating.dispose();
  assert.equal(peers.size, 0);
});

test("hiding a pet during microphone capture stops recording and prevents a late reply", async (t) => {
  let captured;
  const audio = {
    async dictate(_language, signal, ui) {
      captured = signal;
      await new Promise(resolve => {
        signal.addEventListener("abort", resolve);
        ui.ready(resolve);
      });
      return { text: "late" };
    },
  };
  const { get, host, calls } = await chat(t, { voice: true, audio });
  get("[data-mic]").click();
  assert.equal(captured.aborted, false);
  const doc = host.ownerDocument;
  Object.defineProperty(doc, "hidden", { value: true });
  doc.dispatchEvent(new doc.defaultView.Event("visibilitychange"));
  await tick();
  assert.equal(captured.aborted, true);
  assert.equal(calls.some(call => call.cmd === "pet_chat_turn"), false);
  assert.equal(get("[data-mic]").disabled, false);
});

test("Stop releases unanswered microphone permission and discards a late stream", async (t) => {
  const dom = new JSDOM("", { url: "http://localhost", runScripts: "outside-only" });
  t.after(() => dom.window.close());
  let grant, stopped = 0, closed = 0, calls = 0;
  dom.window.navigator.mediaDevices = {
    getUserMedia: () => new Promise(resolve => { grant = resolve; }),
  };
  dom.window.AudioWorkletNode = class {};
  dom.window.AudioContext = class {
    audioWorklet = { addModule: async () => {} };
    async resume() {}
    close() { closed++; this.state = "closed"; }
  };
  const script = ts.transpileModule(
    readFileSync(new URL("../src/voice.ts", import.meta.url), "utf8"),
    { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } },
  ).outputText;
  const modules = {
    "@tauri-apps/api/core": { invoke: async () => { calls++; } },
    "./voice-capture.js?url&no-inline": { default: "capture.js" },
  };
  const exports = {};
  new dom.window.Function("exports", "require", script)(exports, (key) => modules[key]);
  const controller = new dom.window.AbortController();
  const recording = exports.dictate("en",controller.signal,{});
  await tick();
  assert.equal(typeof grant, "function");
  controller.abort();
  await assert.rejects(recording, { name: "AbortError" });
  assert.equal(closed, 1);
  grant({ getTracks: () => [{ stop() { stopped++; } }] });
  await tick();
  assert.equal(stopped, 1);
  assert.equal(calls, 0);
});
