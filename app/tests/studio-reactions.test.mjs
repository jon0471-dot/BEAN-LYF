import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { JSDOM } from "jsdom";
import ts from "typescript";

const compile = (name) =>
  ts.transpileModule(readFileSync(new URL("../src/" + name + ".ts", import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
const scripts = ["studio-effects", "pet-art", "pet-toolbar"].map(compile);
const tick = () => new Promise((resolve) => setImmediate(resolve));
const dragon = { species: "Fantasy", studioDragon: "yes", trigger: "head", studioEffect: "fire", perch: "edge" };

function scene(t) {
  const { window } = new JSDOM(`<button id="floating-creature"></button><button data-studio-trigger></button>`, {
    runScripts: "outside-only",
    pretendToBeVisual: true,
  });
  t.after(() => window.close());
  const api = {};
  for (const script of scripts) window.Function("exports", "require", script)(api, () => api);
  const { document } = window;
  const pet = document.querySelector("#floating-creature");
  const preview = document.querySelector("[data-studio-trigger]");
  const dispose = api.installEffects(document.body);
  const click = (element, opts) =>
    element.dispatchEvent(new window.MouseEvent("click", { bubbles: true, cancelable: true, ...opts }));
  return { window, document, api, pet, preview, dispose, click };
}

test("a click clip repeats for a bounded interval and a second tap replaces it", (t) => {
  const { api, preview } = scene(t);
  preview.innerHTML = api.petArt({ config: { ...dragon, onClick: "dance", motion: "fly" } });
  const body = preview.querySelector(".studio-body");
  let cancelled = 0;
  body.animate = (frames, options) => {
    assert.equal(options.iterations, 3);
    assert.equal(frames.at(-1).transform, "none");
    return { cancel: () => cancelled++ };
  };
  api.triggerEffect(preview);
  api.triggerEffect(preview);
  assert.equal(cancelled, 1);
  assert.equal(body.dataset.move, "fly");
});

test("only the head fires, including pointer capture, while Test bypasses hit testing and respects Pause", (t) => {
  const { api, preview, pet, document, click } = scene(t);
  preview.innerHTML = api.petArt({ config: dragon });
  const burst = () => preview.querySelector(".studio-burst");
  click(preview.querySelector(".wyrm-wing"));
  click(preview.querySelector(".studio-ledge rect"));
  assert.equal(burst(), null);
  const face = preview.querySelector(".wyrm-head .wyrm-eye ellipse");
  click(face);
  assert.ok(burst().querySelector("path"));
  burst().remove();
  document.elementFromPoint = () => face;
  click(preview, { clientX: 60, clientY: 55 });
  assert.ok(burst());
  burst().remove();
  pet.innerHTML = api.petArt({ config: { ...dragon, studioDragon: "no" } });
  assert.ok(pet.querySelector(".studio-ledge"));
  document.elementFromPoint = () => pet.querySelector(".pet-head path");
  click(preview);
  assert.equal(burst(), null);
  api.triggerEffect(preview);
  assert.ok(burst());
  burst().remove();
  preview.classList.add("studio-paused");
  api.triggerEffect(preview);
  click(face);
  assert.equal(burst(), null);
  preview.classList.remove("studio-paused");
  face.addEventListener("click", (event) => event.preventDefault());
  click(face);
  assert.equal(burst(), null);
});

// No decoder, microphone, output device, real audio or wall-clock animation.
function fakeAudio(window) {
  const tracks = [],
    contexts = [],
    revoked = [],
    frames = new Map();
  let id = 0,
    energy = 0;
  window.URL.createObjectURL = (file) => {
    assert.ok(file instanceof window.File);
    return "blob:mock-" + tracks.length;
  };
  window.URL.revokeObjectURL = (url) => revoked.push(url);
  window.requestAnimationFrame = (fn) => {
    frames.set(++id, fn);
    return id;
  };
  window.cancelAnimationFrame = (key) => frames.delete(key);
  window.Audio = class {
    constructor() {
      tracks.push(this);
    }
    async play() {
      this.paused = false;
    }
    pause() {
      this.paused = true;
    }
    removeAttribute(name) {
      delete this[name];
    }
    load() {}
  };
  window.AudioContext = class {
    sampleRate = 48000;
    constructor() {
      contexts.push(this);
    }
    async resume() {
      this.state = "running";
    }
    async close() {
      this.state = "closed";
    }
    createAnalyser() {
      return {
        connect() {},
        getByteFrequencyData(bins) {
          bins.fill(energy);
        },
      };
    }
    createMediaElementSource(track) {
      assert.equal(track, tracks.at(-1));
      return { connect() {} };
    }
  };
  const file = new window.File(["dummy"], "private.mp3", { type: "audio/mpeg" });
  function frame(time, level) {
    energy = level;
    assert.equal(frames.size, 1);
    const [key, fn] = frames.entries().next().value;
    frames.delete(key);
    fn(time);
  }
  return { frame, frames, tracks, contexts, revoked, file };
}

test("the selected track drives alternating steps on rising beats only for active, enabled pets", async (t) => {
  const { window, api, preview, pet, document } = scene(t);
  const { frame, frames, tracks, contexts, revoked, file } = fakeAudio(window);
  const art = api.petArt({ config: { ...dragon, danceOnBeat: "yes", motion: "dance" } });
  pet.innerHTML = preview.innerHTML = art;
  document.body.insertAdjacentHTML(
    "beforeend",
    art + "<button data-studio-trigger>" + api.petArt({ config: dragon }) + "</button>",
  );
  const dancer = preview.querySelector(".studio-body");
  assert.equal(dancer.dataset.move, "idle");
  const playing = api.playTrack(file);
  await tick();
  frame(0, 0);
  assert.equal(document.querySelector("[data-step]"), null);
  frame(100, 210);
  assert.equal(document.querySelectorAll('[data-step="left"]').length, 2);
  frame(500, 210);
  assert.notEqual(dancer.dataset.step, "right");
  frame(600, 0);
  pet.classList.add("studio-paused");
  frame(730, 235);
  assert.equal(dancer.dataset.step, "right");
  assert.equal(pet.querySelector("[data-step]"), null);
  tracks[0].pause();
  frame(1000, 250);
  assert.equal(document.querySelector("[data-step]"), null);
  api.stopSound();
  await playing;
  assert.equal(frames.size, 0);
  assert.equal(contexts[0].state, "closed");
  assert.deepEqual(revoked, ["blob:mock-1"]);
  assert.doesNotMatch(document.body.innerHTML, /private\.mp3|blob:mock/);
});

test("bad files, playback errors, replacement, native completion and teardown release resources", async (t) => {
  const { window, api, dispose } = scene(t);
  const { frames, tracks, contexts, revoked, file } = fakeAudio(window);
  await assert.rejects(api.playTrack(new window.File(["bad"], "test.html", { type: "text/html" })), /audio/);
  assert.equal(tracks.length, 0);
  const first = api.playTrack(file);
  const second = api.playTrack(file);
  await first;
  await tick();
  assert.equal(tracks[0].paused, true);
  assert.equal(frames.size, 1);
  tracks[1].onended();
  await second;
  const failed = api.playTrack(file);
  tracks[2].onerror();
  await assert.rejects(failed, /could not be played/);
  const hidden = api.playTrack(file);
  await tick();
  Object.defineProperty(window.document, "hidden", { value: true });
  window.document.dispatchEvent(new window.Event("visibilitychange"));
  await hidden;
  assert.equal(frames.size, 0);
  const unloaded = api.playTrack(file);
  window.dispatchEvent(new window.Event("pagehide"));
  await unloaded;
  const last = api.playTrack(file);
  dispose();
  await last;
  await tick();
  assert.ok(contexts.every((c) => c.state === "closed"));
  assert.ok(tracks.every((a) => a.paused && !a.src));
  assert.equal(frames.size, 0);
  assert.equal(new Set(revoked).size, 6);
});

test("floating head click runs before chat but after the drag guard, and More plays and stops local music", async (t) => {
  const { api, click, document, pet, window } = scene(t);
  const { file, tracks } = fakeAudio(window);
  const root = document.body;
  root.insertAdjacentHTML(
    "beforeend",
    `<span id="companion-bubble"></span><span data-task-label></span><span data-art-source></span>
    <div class="agent-actions"><div class="window-controls"><div class="companion-menu-items">
    <button data-chat></button><button data-stop></button><button data-voice></button>
    <button data-cloud-toggle></button><button data-through></button></div></div></div>`,
  );
  api.readPet = async () => ({ isActive: true, config: { ...dragon, danceOnBeat: "yes" } });
  api.bindPetDrag = (button) =>
    button.addEventListener(
      "click",
      (e) => {
        if (e.detail === 2) {
          e.preventDefault();
          e.stopImmediatePropagation();
        }
      },
      true,
    );
  let chats = 0;
  pet.addEventListener("click", () => chats++);
  await api.bindPetToolbar(root, assert.fail);
  const head = pet.querySelector(".wyrm-eye ellipse");
  click(head, { detail: 2 });
  assert.equal(pet.querySelector(".studio-burst"), null);
  click(head);
  assert.ok(pet.querySelector(".studio-burst"));
  assert.equal(chats, 0);
  click(pet.querySelector(".wyrm-wing"));
  assert.equal(chats, 1);
  const input = document.querySelector('input[type="file"][accept="audio/*"]');
  Object.defineProperty(input, "files", { value: [file] });
  input.dispatchEvent(new window.Event("change"));
  await tick();
  const button = document.querySelector(".companion-menu-items button");
  assert.equal(button.textContent, "Stop music");
  click(button);
  await tick();
  assert.equal(tracks[0].paused, true);
  assert.match(button.textContent, /Play local music/);
});
