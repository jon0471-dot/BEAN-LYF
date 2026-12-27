import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import ts from "typescript";

const source = readFileSync(new URL("../src/studio-mesh.ts", import.meta.url), "utf8");
const js = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const api = {},
  frames = new Map();
let id = 0;
new Function("exports", "requestAnimationFrame", "cancelAnimationFrame", js)(
  api,
  (callback) => {
    frames.set(++id, callback);
    return id;
  },
  (key) => frames.delete(key),
);

function decode(config) {
  const doc = JSON.parse(api.riggedGltf(config));
  const [buffer] = doc.buffers;
  assert.match(buffer.uri, /^data:application\/octet-stream;base64,/);
  const bytes = Buffer.from(buffer.uri.split(",")[1], "base64");
  assert.equal(bytes.length, buffer.byteLength);
  const data = doc.accessors.map(({ bufferView, count, componentType, type }) => {
    const view = doc.bufferViews[bufferView];
    const width = { SCALAR: 1, VEC3: 3, VEC4: 4, MAT4: 16 }[type];
    const ArrayType = { 5121: Uint8Array, 5123: Uint16Array, 5126: Float32Array }[componentType];
    assert.equal(view.byteOffset % 4, 0);
    assert.equal(view.byteLength, count * width * ArrayType.BYTES_PER_ELEMENT);
    assert.ok(view.byteOffset + view.byteLength <= bytes.length);
    const values = new ArrayType(bytes.buffer, bytes.byteOffset + view.byteOffset, count * width);
    assert.ok(values.every(Number.isFinite));
    return Array.from({ length: count }, (_, i) => Array.from(values.subarray(i * width, (i + 1) * width)));
  });
  return { doc, data };
}

test("the skinned mesh preserves OBJ geometry, binds each part at rest and embeds its colors", () => {
  for (const studioDragon of ["no", "yes"]) {
    const config = { studioDragon, skin: "#00ff00", eyeColor: "#ff0000" };
    const { doc, data } = decode(config);
    assert.equal(doc.asset.version, "2.0");
    const [model] = doc.scenes[doc.scene].nodes;
    const node = doc.nodes[model];
    const skin = doc.skins[node.skin];
    assert.equal(skin.joints.length, studioDragon === "yes" ? 9 : 6);
    assert.deepEqual(doc.nodes[skin.skeleton].children, skin.joints.slice(1));
    for (const [i, index] of skin.joints.entries()) {
      const inverse = data[skin.inverseBindMatrices][i];
      assert.deepEqual(inverse.slice(0, 12), [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0]);
      doc.nodes[index].translation.forEach((v, k) => assert.ok(Math.abs(v + inverse[12 + k]) < 1e-6));
    }
    const [primitive] = doc.meshes[node.mesh].primitives;
    assert.ok(doc.materials[primitive.material]);
    const { POSITION, COLOR_0, JOINTS_0, WEIGHTS_0 } = primitive.attributes;
    const obj = api.mesh(config).trim().split("\n");
    assert.equal(api.mesh({ ...config, rig: "yes", motion: "dance" }), obj.join("\n") + "\n");
    const vertices = obj.filter((line) => line.startsWith("v "));
    const faces = obj.filter((line) => line.startsWith("f "));
    assert.equal(vertices.length, data[POSITION].length);
    vertices.forEach((line, i) => {
      const xyz = line.split(" ").slice(1, 4).map(Number);
      xyz.forEach((v, k) => assert.ok(Math.abs(v - data[POSITION][i][k]) < 0.000006));
      assert.deepEqual(data[WEIGHTS_0][i], [1, 0, 0, 0]);
      assert.ok(data[JOINTS_0][i][0] < skin.joints.length);
    });
    assert.deepEqual(
      data[primitive.indices].flat(),
      faces.flatMap((line) =>
        line
          .split(" ")
          .slice(1)
          .map((v) => +v - 1),
      ),
    );
    assert.equal(new Set(data[JOINTS_0].map(([joint]) => joint)).size, skin.joints.length);
    assert.deepEqual(data[COLOR_0][0], [0, 1, 0]);
    const eye = data[COLOR_0].findIndex(([r, g, b]) => r === 1 && !g && !b);
    assert.equal(doc.nodes[skin.joints[data[JOINTS_0][eye][0]]].name, "Head");
  }
});

test("all motion tracks close seamlessly, articulate joints and scale their timing with speed", () => {
  for (const motion of ["fly", "walk", "run", "dance", "jump", "sleep", "idle"]) {
    const config = { studioDragon: "yes", motion };
    const { doc, data } = decode(config);
    const [animation] = doc.animations;
    assert.equal(animation.name, motion);
    const times = data[animation.samplers[0].input].flat();
    assert.equal(times[0], 0);
    assert.ok(times.every((t, i) => !i || t > times[i - 1]));
    const fast = decode({ ...config, speed: "2" });
    assert.deepEqual(
      fast.data[fast.doc.animations[0].samplers[0].input].flat(),
      times.map((t) => t / 2),
    );
    const moving = new Set();
    for (const channel of animation.channels) {
      const track = data[animation.samplers[channel.sampler].output];
      assert.equal(track.length, times.length);
      assert.deepEqual(track[0], track.at(-1));
      if (channel.target.path === "rotation") for (const v of track) assert.ok(Math.abs(Math.hypot(...v) - 1) < 1e-6);
      if (track.some((v) => v.some((x, k) => Math.abs(x - track[0][k]) > 0.001)))
        moving.add(doc.nodes[channel.target.node].name);
    }
    assert.ok(moving.has("Torso") && moving.has("Head"));
    if (motion === "fly") assert.ok(moving.has("Wing.L") && moving.has("Wing.R"));
    if (motion === "run") assert.ok(moving.has("Foot.L") && moving.has("Foot.R"));
  }
});

test("the canvas only animates rigged models, freezes while paused and releases detached previews", () => {
  const draws = [];
  let paused = false;
  const ctx = {
    clearRect() {
      draws.push([]);
    },
    lineTo(x, y) {
      draws.at(-1).push(x, y);
    },
    beginPath() {},
    closePath() {},
    fill() {},
    stroke() {},
  };
  const canvas = {
    style: {},
    width: 320,
    height: 320,
    isConnected: true,
    getContext: () => ctx,
    closest: (selector) => paused && selector === ".studio-paused",
    hasPointerCapture: () => true,
  };
  function tick(now) {
    assert.equal(frames.size, 1);
    const [[key, callback]] = frames;
    frames.delete(key);
    callback(now);
  }
  const config = { rig: "yes", motion: "fly", studioDragon: "yes" };
  const obj = api.mesh(config);
  api.inspectMesh(canvas, obj);
  assert.equal(frames.size, 0);
  api.inspectMesh(canvas, obj, config);
  api.inspectMesh(canvas, obj, config);
  tick(0);
  tick(200);
  assert.ok(draws.at(-1).length && draws.at(-1).every(Number.isFinite));
  assert.notDeepEqual(draws.at(-1), draws.at(-2));
  const before = draws.length;
  paused = true;
  tick(600);
  assert.equal(draws.length, before);
  canvas.onpointermove({ pointerId: 1, movementX: 10, movementY: 0 });
  assert.equal(draws.length, before + 1);
  paused = false;
  tick(750);
  assert.equal(draws.length, before + 2);
  canvas.isConnected = false;
  tick(900);
  assert.equal(frames.size, 0);
});
