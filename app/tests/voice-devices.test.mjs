// Deterministic browser and IPC inputs. No microphone, speaker or model needed.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";

const code = ts.transpileModule(
  readFileSync(new URL("../src/voice.ts", import.meta.url), "utf8"),
  { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } },
).outputText;
const tick = () => new Promise(resolve => setImmediate(resolve));

function devices(t, invoke = assert.fail) {
  const controller = new AbortController();
  const track = new EventTarget();
  track.readyState = "live";
  track.stop = () => { track.readyState = "ended"; };
  const device = { track, controller, contexts: [], calls: [], requests: 0 };
  const stream = { getTracks: () => [track], getAudioTracks: () => [track] };
  const timers = new Map();
  let id = 0;
  const clock = {
    setTimeout(callback, ms) { timers.set(++id, { callback, ms }); return id; },
    setInterval(callback, ms) { timers.set(++id, { callback, ms }); return id; },
    clearTimeout(key) { timers.delete(key); },
    clearInterval(key) { timers.delete(key); },
  };
  device.checkClock = () => {
    const timer = [...timers.values()].find(timer => timer.ms < 30_000);
    assert.ok(timer, "No progress check is scheduled");
    timer.callback();
  };
  const navigator = { mediaDevices: { async getUserMedia({ audio, video }) {
    device.requests++;
    assert.equal(audio.channelCount, 1);
    assert.equal(video, false);
    return stream;
  } } };
  class AudioWorkletNode {
    constructor(_, name, options) {
      assert.equal(name, "bean-mono-pcm");
      assert.equal(options.channelCount, 1);
      assert.equal(options.channelCountMode, "explicit");
      device.capture = this;
    }
    port = { close() {} };
    disconnect() {}
  }
  class AudioContext {
    currentTime = 0;
    audioWorklet = { async addModule() {} };
    constructor(options) {
      if (options) assert.equal(options.sampleRate, 16000);
      this.sampleRate = device.rate ?? options?.sampleRate;
      device.contexts.push(this);
    }
    async resume() { this.state = "running"; }
    async close() { this.state = "closed"; }
    createMediaStreamSource() { return { connect() {} }; }
    createBufferSource() { return device.player = { connect() {}, start() {} }; }
    async decodeAudioData() { return { duration: 2 }; }
  }
  const modules = {
    "@tauri-apps/api/core": { invoke: async (cmd, args) => {
      device.calls.push(cmd);
      return invoke(cmd, args);
    } },
    "./voice-capture.js?url&no-inline": { default: "voice-capture.js" },
  };
  const voice = {};
  new Function("exports", "require", "window", "navigator", "document", "AudioContext", "AudioWorkletNode", code)(
    voice, key => modules[key], { ...clock, AudioWorkletNode }, navigator,
    { querySelector: () => null }, AudioContext, AudioWorkletNode,
  );
  device.record = options => voice.dictate("ta", controller.signal, {
    ready() {}, progress() {}, processing: assert.fail, ...options,
  });
  device.speak = (playing = assert.fail) => voice.speak("test", "en", controller.signal, playing);
  device.packet = (value, count = 128) => {
    const data = new ArrayBuffer(2 * count);
    const samples = new DataView(data);
    for (let i = 0; i < count; i++) samples.setInt16(2 * i, value, true);
    device.capture.port.onmessage({ data });
  };
  t.after(() => {
    assert.equal(timers.size, 0, "All recording timers and progress checks must be removed");
    assert.ok(device.contexts.every(context => context.state === "closed"));
    if (device.capture) {
      assert.equal(device.capture.port.onmessage, null);
      assert.equal(track.readyState, "ended");
    }
  });
  return device;
}

test("meter-only capture reports bounded peaks at 80 ms and uses only local pause detection", async t => {
  const levels = [];
  const device = devices(t, (cmd, args) => {
    assert.equal(cmd, "voice_activity");
    assert.equal(Buffer.from(args.pcmBase64, "base64").length, 6400);
    return { started: true, done: !!args.previous };
  });
  const reply = await device.record({
    meterOnly: true,
    level: peak => levels.push(peak),
    ready() {
      // One nonzero packet in each 80 ms window exercises both signed limits.
      for (const value of [0, -16384, 16384, -32768, 32767]) {
        device.packet(value);
        for (let i = 0; i < 9; i++) device.packet(0);
      }
    },
  });
  assert.deepEqual(levels, [0, .5, 16384 / 32767, 1, 1]);
  assert.deepEqual(reply, { language: "ta", text: "" });
  assert.deepEqual(device.calls, ["voice_activity", "voice_activity"]);
});

test("only an opted-in final recording asks for an acoustic gesture correction", async t => {
  const device = devices(t, (cmd, args) => {
    assert.equal(cmd, "voice_transcribe");
    assert.equal(args.gestureHints, true);
    assert.equal(device.track.readyState, "ended");
    return { language: "ta", text: "", gestureSuggestion: "குதி" };
  });
  const result = await device.record({
    gestureHints: true, processing() {},
    ready(finish) { device.packet(1280, 2560); finish(); },
  });
  assert.deepEqual(result, { language: "ta", text: "", gestureSuggestion: "குதி" });
});

test("the optional level callback leaves recognition samples unchanged and releases the mic first", async t => {
  const levels = [];
  const device = devices(t, (cmd, args) => {
    assert.equal(cmd, "voice_transcribe");
    assert.equal("gestureHints" in args, false);
    assert.equal(device.track.readyState, "ended");
    const bytes = Buffer.from(args.pcmBase64, "base64");
    assert.equal(bytes.length, 5120);
    assert.equal(bytes.readInt16LE(0), -8192);
    assert.equal(bytes.readInt16LE(5118), -16384);
    return { language: "ta", text: "வணக்கம்" };
  });
  const result = await device.record({
    level: peak => levels.push(peak), processing() {},
    ready(finish) {
      device.packet(-8192, 1280);
      device.packet(-16384, 1280);
      finish();
    },
  });
  assert.deepEqual(levels, [.25, .5]);
  assert.equal(result.text, "வணக்கம்");
});

for (const event of ["mute", "ended", "stalled"]) {
  test("an interrupted microphone discards partial speech on " + event, async t => {
    const device = devices(t, () => ({ started: true, done: false }));
    const pending = device.record({ handsFree: true, ready() { device.packet(1234, 3200); } });
    await tick();
    if (event === "stalled") {
      device.checkClock(); // previous audio advanced the counter
      device.checkClock(); // no further frames
    } else {
      device.track.dispatchEvent(new Event(event));
    }
    await assert.rejects(pending, /muted|disconnected|No audio/);
    assert.deepEqual(device.calls, ["voice_activity"]);
  });
}

test("a microphone can start muted, then deliver audio without the muted frames", async t => {
  const levels = [];
  const device = devices(t);
  device.track.muted = true;
  await device.record({
    meterOnly: true, level: value => levels.push(value),
    ready(finish) {
      device.packet(0, 3200);
      device.track.muted = false;
      device.packet(32767, 1600);
      finish();
    },
  });
  assert.deepEqual(levels, [1]);
  assert.deepEqual(device.calls, []);
});

test("a mismatched worklet rate never opens the microphone or labels high-rate PCM as 16 kHz", async t => {
  const device = devices(t);
  device.rate = 48000;
  await assert.rejects(device.record({ ready: assert.fail }), /16 kHz/);
  assert.equal(device.requests, 0);
  assert.equal(device.capture, undefined);
  assert.deepEqual(device.calls, []);
});

test("manually finishing silent meter input reports silence instead of successful audio", async t => {
  const device = devices(t);
  await assert.rejects(device.record({
    meterOnly: true,
    ready(finish) { device.packet(0, 1600); finish(); },
  }), /silence/);
  assert.deepEqual(device.calls, []);
});

test("a paused microphone cannot send a partial utterance if Finish beats the mute event", async t => {
  const device = devices(t);
  await assert.rejects(device.record({
    ready(finish) { device.packet(8192, 1600); device.track.muted = true; finish(); },
  }), /muted/);
  assert.deepEqual(device.calls, []);
});

test("Stop during a meter test cancels activity checks and discards late results", async t => {
  let deliver;
  const device = devices(t, () => new Promise(resolve => { deliver = resolve; }));
  const pending = device.record({ meterOnly: true, ready() { device.packet(8192, 6400); } });
  await tick();
  device.controller.abort();
  await assert.rejects(pending, { name: "AbortError" });
  deliver({ started: true, done: false });
  await tick();
  assert.deepEqual(device.calls, ["voice_activity"]);
});

test("missing audio frames and flowing silence use distinct microphone diagnostics", async t => {
  const stalled = devices(t);
  const waiting = stalled.record({ meterOnly: true });
  await tick();
  stalled.checkClock();
  await assert.rejects(waiting, /No audio is arriving/);
  assert.deepEqual(stalled.calls, []);
  const device = devices(t, () => ({ started: false, done: true }));
  const silent = device.record({ meterOnly: true, ready() { device.packet(0, 3200); } });
  await assert.rejects(silent, /No speech/);
  assert.deepEqual(device.calls, ["voice_activity"]);
});

for (const command of ["voice_synthesize", "voice_transcribe"]) {
  test("Stop releases the UI while " + command + " still has a pending IPC response", { timeout: 1000 }, async t => {
    let deliver;
    const device = devices(t, () => new Promise(resolve => { deliver = resolve; }));
    const action = command === "voice_synthesize" ? device.speak() : device.record({
      ready(finish) { device.packet(2048, 1600); finish(); }, processing() {},
    });
    await tick();
    assert.deepEqual(device.calls, [command]);
    device.controller.abort();
    await assert.rejects(action, { name: "AbortError" });
    deliver({ wav_base64: "AA==", text: "late" });
    await tick();
    assert.equal(device.player, undefined);
  });
}

test("an output clock that stops without an ended event releases the speaking state", async t => {
  const device = devices(t, () => ({ wav_base64: "AA==" }));
  let playing = false;
  const action = device.speak(() => { playing = true; });
  await tick();
  assert.ok(playing);
  device.checkClock();
  await assert.rejects(action, /Playback stalled/);
});

test("a moving output clock can complete and release its progress check", async t => {
  const device = devices(t, () => ({ wav_base64: "AA==" }));
  const action = device.speak(() => {});
  await tick();
  device.contexts[0].currentTime = 1.5;
  device.checkClock();
  await tick();
  assert.equal(device.contexts[0].state, "running");
  device.player.onended();
  await action;
});
