import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

function source(name, imports = {}) {
  const input = readFileSync(new URL("../src/" + name + ".ts", import.meta.url), "utf8");
  const code = ts.transpileModule(input, { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
  } }).outputText;
  const api = {};
  new Function("exports", "require", code)(api, name => {
    assert.ok(Object.hasOwn(imports, name), name);
    return imports[name];
  });
  return api;
}

const mesh = source("studio-mesh");
const { validateModel, supported3D, mount3D } = source("live-3d", {
  three: THREE, "three/addons/loaders/GLTFLoader.js": { GLTFLoader }, "./studio-mesh": mesh,
});
const pet = { config: { studioDragon: "yes", rig: "yes", mesh: "yes", skin: "#77d5bb" } };
const rig = () => JSON.parse(mesh.riggedGltf({ ...pet.config, motion: "walk" }, true));
const gltf = doc => "data:model/gltf+json;base64," + Buffer.from(JSON.stringify(doc)).toString("base64");

function glb(doc) {
  const bytes = Buffer.from(doc.buffers[0].uri.split(",")[1], "base64");
  delete doc.buffers[0].uri;
  const json = Buffer.from(JSON.stringify(doc));
  const start = 20 + Math.ceil(json.length / 4) * 4;
  const file = Buffer.alloc(start + 8 + Math.ceil(bytes.length / 4) * 4, 32);
  file.write("glTF");
  file.writeUInt32LE(2, 4);
  file.writeUInt32LE(file.length, 8);
  file.writeUInt32LE(start - 20, 12);
  file.write("JSON", 16);
  json.copy(file, 20);
  file.writeUInt32LE(file.length - start - 8, start);
  file.writeUInt32LE(0x004e4942, start + 4);
  bytes.copy(file, start + 8);
  return "data:model/gltf-binary;base64," + file.toString("base64");
}

test("embedded glTF and binary GLB load with real Three skinning and no network access", async t => {
  const network = t.mock.method(globalThis, "fetch", () => { throw Error("Unexpected request"); });
  for (const uri of [gltf(rig()), glb(rig())]) {
    await validateModel(uri);
    const supported = supported3D(uri);
    for (const name of ["walk", "blink", "talk", "wave", "glow"]) assert.ok(supported.includes(name), name);
    for (const name of ["fly", "fire", "run"]) assert.ok(!supported.includes(name), name);
  }
  assert.equal(network.mock.callCount(), 0);
});

test("non-embedded resources, cyclic skeletons, excessive geometry and missing rigs fail before drawing", async t => {
  const network = t.mock.method(globalThis, "fetch", () => { throw Error("Unexpected request"); });
  const doc = rig();
  doc.images = [{ uri: "https://invalid.example/texture.png" }];
  await assert.rejects(validateModel(gltf(doc)), /External/);
  await assert.rejects(validateModel(glb(structuredClone(doc))), /External/);
  delete doc.images;
  doc.nodes[1].children.push(1);
  await assert.rejects(validateModel(gltf(doc)), /hierarchy/);
  doc.nodes[1].children.pop();
  doc.buffers[0].uri = "file:///C:/outside.bin";
  await assert.rejects(validateModel(gltf(doc)), /External/);
  doc.accessors[0].count = 2 ** 31;
  await assert.rejects(validateModel(gltf(doc)), /oversized/);
  await assert.rejects(validateModel(gltf({ asset: { version: "2.0" } })), /skinned/);
  await assert.rejects(validateModel("data:image/png;base64,AA=="), /glTF/);
  await assert.rejects(validateModel("https://invalid.example/rig.glb"), /External/);
  await assert.rejects(validateModel(glb(rig()).slice(0, -8)), /header/);
  assert.equal(network.mock.callCount(), 0);
});

function surface(t) {
  const frames = new Map(), points = [], colors = new Set();
  let next = 0;
  const ctx = {
    clearRect() { points.length = 0; colors.clear(); },
    beginPath() {}, lineTo(x, y) { points.push(x, y); }, closePath() {}, stroke() {},
    fill() { colors.add(ctx.fillStyle); },
  };
  const canvas = Object.assign(new EventTarget(), {
    clientWidth: 440, clientHeight: 330, dataset: {}, isConnected: true,
    getContext: kind => kind === "2d" ? ctx : null, closest: () => null,
  });
  const globals = {
    document: { hidden: false, documentElement: { classList: { contains: () => false } } },
    requestAnimationFrame: fn => { frames.set(++next, fn); return next; },
    cancelAnimationFrame: key => frames.delete(key),
  };
  Object.assign(globalThis, globals);
  t.after(() => { for (const key of Object.keys(globals)) delete globalThis[key]; });
  const step = now => {
    assert.equal(frames.size, 1);
    const [id, run] = frames.entries().next().value;
    frames.delete(id);
    run(now);
  };
  return { canvas, frames, points, colors, step };
}

test("CPU projection draws changing skinned triangles on a clear surface and releases detached scenes", async t => {
  const { canvas, frames, points, colors, step } = surface(t);
  const errors = [];
  for (const config of [pet.config, { model3d: glb(rig()) }]) {
    canvas.isConnected = true;
    const close = mount3D(canvas, { config }, "walk", error => errors.push(error));
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(errors, []);
    assert.equal(canvas.dataset.rendered, "yes");
    assert.equal(canvas.dataset.renderer, "cpu");
    assert.equal(canvas.width, 440);
    assert.equal(canvas.height, 330);
    assert.ok(points.length > 500 && points.every(Number.isFinite));
    assert.ok(colors.size > 8);
    assert.ok(points.every((v, i) => v > 0 && v < (i % 2 ? canvas.height : canvas.width)));
    const initial = points.slice();
    step(performance.now() + 350);
    assert.notDeepEqual(points, initial);
    canvas.isConnected = false;
    step(performance.now() + 500);
    assert.equal(frames.size, 0);
    assert.equal(canvas.dataset.rendered, undefined);
    close();
  }
});

test("procedural portal projects additional rotating geometry and disposes it", async t => {
  const { canvas, frames, points, step } = surface(t);
  assert.ok(supported3D(glb(rig())).includes("portal"));
  const errors = [];
  const close = mount3D(canvas, pet, "portal", e => errors.push(e));
  await new Promise(resolve => setImmediate(resolve));
  const before = points.length;
  const now = performance.now();
  for (let i = 1; i <= 8; i++) step(now + i * 55);
  assert.deepEqual(errors, []);
  assert.ok(points.length > before);
  assert.ok(points.every(Number.isFinite));
  close();
  assert.equal(frames.size, 0);
});

test("missing or cancelled models cannot claim a successful frame", async t => {
  const { canvas, frames } = surface(t);
  const errors = [];
  mount3D(canvas, { config: { modelKey: "missing" } }, "idle", error => errors.push(error));
  mount3D(canvas, pet, "dance", error => errors.push(error))();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(errors.length, 1);
  assert.match(errors[0], /could not be loaded/);
  assert.equal(frames.size, 0);
  assert.equal(canvas.dataset.rendered, undefined);
});
