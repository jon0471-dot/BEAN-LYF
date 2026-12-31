import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";
import ts from "typescript";

const scripts = ["pet-art", "live-2d", "living-commands"].map((name) =>
  ts.transpileModule(readFileSync(new URL(`../src/${name}.ts`, import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText);

function scene(t) {
  const { window } = new JSDOM("<button></button>", { runScripts: "outside-only", pretendToBeVisual: true });
  t.after(() => window.close());
  const host = window.document.querySelector("button");
  const api = {};
  for (const code of scripts) window.Function("exports", "require", code)(api, () => ({}));
  const frames = new Map();
  let next = 0;
  window.requestAnimationFrame = (fn) => { frames.set(++next, fn); return next; };
  window.cancelAnimationFrame = (id) => frames.delete(id);
  const media = { matches: false };
  window.matchMedia = () => media;
  function tick(time) {
    const callbacks = Array.from(frames.values());
    frames.clear();
    callbacks.forEach((fn) => fn(time));
  }
  function start(config, action, id = "astra", image = null, track) {
    const pet = { id, config, image, personality: "curious", accent: "#d1ae59" };
    host.innerHTML = api.petArt(pet, api.face[action] || action);
    const original = host.innerHTML;
    const dispose = api.mount2D(host, pet, action,track);
    tick(0);
    return { dispose, original, pet };
  }
  const pose = (name, i = 0) => host.querySelectorAll(`[data-joint="${name}"]`)[i]?.getAttribute("transform");
  return { ...api, host, tick, frames, media, start, pose, window };
}

const fox = { species: "Animal", subject: "Fox", tailPattern: "Galaxy", tail: "Fox", skin: "#191970" };
const dragon = { studioDragon: "yes" };

test("custom vectors independently drive the head, root and arm before releasing them", t=>{
  const {start,tick,pose,host,frames}=scene(t);
  const {dispose,original}=start(dragon,"custom","cinder",null,t=>t?[11,9,18,19,85]:[0,0,0,0,0]);
  const joints=["root","head","arm"];
  const before=joints.map(name=>pose(name,name==="arm"?1:0));
  tick(300);
  joints.forEach((name,i)=>assert.notEqual(pose(name,name==="arm"?1:0),before[i]));
  assert.doesNotMatch(host.innerHTML,/NaN|Infinity/);
  dispose();
  assert.equal(host.innerHTML,original);
  assert.equal(frames.size,0);
});

test("every vector clip binds the approved anatomy and unmounts reversibly", (t) => {
  const { start, clips, host, frames, tick } = scene(t);
  for (const config of [dragon, fox, { species: "Fantasy" }]) {
    for (const action of clips) {
      const { dispose, original } = start(config, action);
      tick(440);
      assert.equal(host.querySelectorAll('[data-joint="arm"]').length, 2);
      assert.equal(host.querySelectorAll('[data-joint="head"] [data-joint="eye"]').length, 2);
      assert.equal(host.querySelector(".pet-art").getAttribute("data-live-2d"), action);
      assert.doesNotMatch(host.innerHTML, /NaN|Infinity|<img/);
      if (action === "stop") assert.equal(frames.size, 0);
      dispose();
      assert.equal(host.innerHTML, original, action);
      assert.equal(frames.size, 0);
    }
  }
});

test("idle layers breathe independently, retain authored details and respond to the pet's identity", (t) => {
  const { host, start, tick, pose } = scene(t);
  start(fox, "idle");
  const joints = ["head", "ear", "tail", "root"];
  const idle = joints.map(name => pose(name));
  tick(620);
  joints.forEach((name, i) => assert.notEqual(pose(name), idle[i]));
  assert.equal(host.querySelector(".fox-torso").getAttribute("fill"), fox.skin);
  assert.ok(host.querySelector('[data-joint="tail"] [data-pattern="Galaxy"]'));
  start(fox, "idle", "river");
  assert.notEqual(pose("head"), idle[0]);
  start(fox, "blink");
  tick(320);
  assert.match(pose("eye"), /scale\(1 0\.06\)/);
  tick(670);
  assert.match(pose("eye"), /scale\(1 1\)/);
});

test("wings, paws and feet move around their own pivots and a jump settles in 1600 ms", (t) => {
  const { start, tick, pose, host } = scene(t);
  start(dragon, "fly");
  const wing = pose("wing");
  tick(220);
  assert.notEqual(pose("wing"), wing);
  assert.equal(host.querySelectorAll('[data-joint="wing"]').length, 2);
  start(fox, "wave");
  tick(520);
  assert.notEqual(pose("arm", 0), pose("arm", 1));
  start({ species: "Human" }, "run");
  tick(220);
  assert.notEqual(pose("foot", 0), pose("foot", 1));
  start({ species: "Human" }, "jump");
  tick(720);
  assert.match(pose("root"), /translate\(130 204\)/);
  tick(1600);
  assert.match(pose("root"), /translate\(130 236\)/);
  start({ ...dragon, perch: "edge" }, "backflip");
  tick(720);
  assert.match(pose("root"), /rotate\(-180\)/);
  assert.equal(host.querySelector(".studio-ledge").getAttribute("visibility"), "hidden");
});

test("speech uses a fallback jaw until the existing audio clock supplies visemes", (t) => {
  const { start, tick, pose, host } = scene(t);
  start(dragon, "talk");
  const startShape = pose("mouth");
  tick(160);
  assert.notEqual(pose("mouth"), startShape);
  host.dataset.viseme = "closed";
  tick(320);
  assert.match(pose("mouth"), /scale\(1 1\)/);
  assert.equal(host.dataset.viseme, "closed");
  delete host.dataset.viseme;
  tick(480);
  assert.doesNotMatch(pose("mouth"), /scale\(1 1\)/);
});

test("magic portal opens behind the pet, turns, closes and releases the effect", t => {
  const { parseMoves, oneShots, host, start, tick } = scene(t);
  assert.deepEqual(Array.from(parseMoves("Make a little magic portal.", "Kit")), ["portal"]);
  assert.ok(oneShots.has("portal"));
  const { dispose } = start(fox, "portal");
  const layer = host.querySelector('[data-particles="portal"]');
  tick(400);
  assert.equal(layer.getAttribute("opacity"), "1");
  const frame = layer.outerHTML;
  tick(800);
  assert.notEqual(layer.outerHTML, frame);
  tick(1600);
  assert.equal(layer.getAttribute("opacity"), "0");
  dispose();
  assert.equal(layer.isConnected, false);
});

test("mouth effects stay anchored, change over time and disappear after each gesture", (t) => {
  const { host, start, tick } = scene(t);
  for (const action of ["fire", "bluefire", "roar"]) {
    start(dragon, action);
    const layer = host.querySelector(`.wyrm-head [data-particles="${action}"]`);
    assert.equal(layer.getAttribute("transform"), "translate(110 116)");
    assert.equal(layer.getAttribute("opacity"), "0");
    tick(400);
    assert.equal(layer.getAttribute("opacity"), "1");
    const first = layer.innerHTML;
    if (action === "bluefire") assert.match(first, /#217dff/);
    tick(900);
    assert.notEqual(layer.innerHTML, first);
    tick(1600);
    assert.equal(layer.getAttribute("opacity"), "0");
  }
});

test("pause, low resource and reduced motion freeze the clock, detached and replaced hosts release it", (t) => {
  const { start, frames, host, tick, media, pose } = scene(t);
  const old = start(fox, "wave");
  tick(200);
  const before = pose("arm");
  host.className = "studio-paused";
  tick(600);
  host.className = "low-resource";
  tick(820);
  host.className = "";
  media.matches = true;
  tick(1200);
  assert.equal(pose("arm"), before);
  media.matches = false;
  tick(1300);
  assert.notEqual(pose("arm"), before);
  start(dragon, "follow");
  old.dispose();
  assert.equal(frames.size, 1);
  host.remove();
  tick(1600);
  assert.equal(frames.size, 0);
});

test("flat source images never acquire a vector rig", (t) => {
  const { host, start, frames } = scene(t);
  start({}, "wave", "still", "data:image/png;base64,AAAA");
  assert.ok(host.querySelector("img"));
  assert.equal(host.querySelector("[data-live-2d], [data-joint]"), null);
  assert.equal(frames.size, 0);
});
