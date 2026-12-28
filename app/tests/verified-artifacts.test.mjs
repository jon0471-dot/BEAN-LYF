import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";

const modules = {};
function load(name) {
  if (name.endsWith(".css")) return {};
  if (modules[name]) return modules[name];
  const source = readFileSync(new URL("../src/" + name + ".ts", import.meta.url), "utf8");
  const js = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports = (modules[name] = {});
  new Function("exports", "require", js)(exports, load);
  return exports;
}

const { mesh, riggedGltf } = load("./studio-mesh");
const { inspectModel, inspectRig, inspectMotion, motionFile, verifyDraft } = load("./studio-verify");
const dragon = {
  subject: "Dragon",
  studioDragon: "yes",
  skin: "#191970",
  eyeColor: "#00e6ff",
  mesh: "yes",
  rig: "yes",
  motion: "fly",
  speed: "1.5",
  animation: "Still",
  trigger: "head",
  onClick: "jump",
  studioEffect: "none",
  danceOnBeat: "no",
};
const creature = { ...dragon, subject: "Creature", studioDragon: "no", motion: "walk" };

test("OBJ comparison rejects altered proportions, colors outside the eyes, and rewired triangles", () => {
  for (const c of [dragon, creature]) {
    const obj = mesh(c);
    assert.match(inspectModel(obj, c), new RegExp(c.subject));
    const lastVertex = obj
      .trimEnd()
      .split("\n")
      .findLast((line) => line.startsWith("v "));
    for (const changed of [
      obj.replace(/^v \S+/m, "v 5.00000"),
      obj.replace(/^f .+$/m, "f 1 1 2"),
      obj.replace(lastVertex, lastVertex.replace(/( \S+){3}$/, " 1.000 1.000 1.000")),
      obj + "usemtl Unplanned\n",
    ]) {
      assert.notEqual(changed, obj);
      assert.throws(() => inspectModel(changed, c), /NIIKI/);
    }
  }
  assert.throws(() => inspectModel(mesh(creature), { ...creature, subject: "Fox" }), /template/);
  assert.throws(() => inspectModel(mesh(creature), dragon), /NIIKI/);
});

test("glTF validation covers the scene, joint bindings, materials and playback targets", () => {
  assert.match(inspectRig(riggedGltf(creature), creature), /6 joints.*walk/);
  const original = riggedGltf(dragon);
  assert.match(inspectRig(original, dragon), /9 joints.*fly.*keyframes/);
  for (const change of [
    (doc) => doc.scenes[0].nodes.pop(),
    (doc) => doc.nodes[2].translation[1]++,
    (doc) => doc.skins[0].joints.reverse(),
    (doc) => (doc.materials[0].pbrMetallicRoughness.baseColorFactor = [1, 0, 0, 1]),
    (doc) => (doc.animations[0].channels[1].target.node = 1),
    (doc) => (doc.animations[0].samplers[2].interpolation = "STEP"),
    (doc) => doc.animations.push(doc.animations[0]),
    (doc) => doc.bufferViews[0].byteOffset++,
    (doc) => (doc.buffers[0].uri = "unexpected.bin"),
  ]) {
    const doc = JSON.parse(original);
    change(doc);
    assert.throws(() => inspectRig(JSON.stringify(doc), dragon), /NIIKI/);
  }
  assert.throws(() => inspectRig(original, { ...dragon, speed: "1" }), /NIIKI/);
  assert.throws(() => inspectRig(original, { ...dragon, eyeColor: "#ff0000" }), /COLOR_0/);
});

test("one changed byte fails the corresponding glTF data check even with all labels intact", () => {
  const doc = JSON.parse(riggedGltf(dragon));
  const [primitive] = doc.meshes[0].primitives;
  const [clip] = doc.animations;
  const [prefix, payload] = doc.buffers[0].uri.split(",");
  const wing = clip.channels.find((channel) => doc.nodes[channel.target.node].name === "Wing.L");
  for (const [label, accessor] of [
    ...Object.entries(primitive.attributes),
    ["triangles", primitive.indices],
    ["inverse bind matrices", doc.skins[0].inverseBindMatrices],
    ["animation timing", clip.samplers[0].input],
    ["Torso keyframes", clip.samplers[0].output],
    ["Wing.L keyframes", clip.samplers[wing.sampler].output],
  ]) {
    const bytes = Buffer.from(payload, "base64");
    const view = doc.bufferViews[doc.accessors[accessor].bufferView];
    bytes[view.byteOffset + Math.floor(view.byteLength / 2)] ^= 1;
    doc.buffers[0].uri = prefix + "," + bytes.toString("base64");
    assert.throws(() => inspectRig(JSON.stringify(doc), dragon), new RegExp(label));
  }
});

test("motion.json preserves the requested loop, click reaction, timing and prohibited additions", () => {
  const file = motionFile(dragon);
  const expected = {
    motion: "fly",
    speed: 1.5,
    animation: "Still",
    reaction: "none",
    trigger: "head",
    onClick: "jump",
    perch: "free",
    danceOnBeat: false,
  };
  assert.deepEqual(JSON.parse(file), expected);
  assert.match(inspectMotion(file, dragon), /fly at 1.5/);
  for (const patch of [
    { motion: "jump" },
    { speed: 1 },
    { reaction: "fire" },
    { trigger: "body" },
    { onClick: "dance" },
    { danceOnBeat: true },
    { animation: undefined },
    { extra: "teleport" },
  ])
    assert.throws(() => inspectMotion(JSON.stringify({ ...expected, ...patch }), dragon), /motion.json/);
  for (const invalid of [{ speed: "NaN" }, { speed: "4" }, { motion: "swim" }]) {
    assert.throws(() => inspectMotion(motionFile(invalid), invalid), /JAZMII/);
    assert.throws(() => inspectRig(riggedGltf(invalid), invalid), /JAZMII/);
  }
});

test("a stale success cannot approve a changed draft or a newly introduced feature", async () => {
  const spec = {
    original: "Fly at the approved speed.",
    requirements: [
      { key: "speed", state: "COMPLETED" },
      { key: "delta", state: "COMPLETED" },
    ],
  };
  const candidate = { config: { ...dragon, speed: "2", accessory: "Crown" } };
  const proof = { motion: "verified", rig: "verified", delta: "verified" };
  await assert.rejects(verifyDraft(spec, candidate, dragon, proof, true), /speed.*accessory/);
  for (const requirement of spec.requirements) {
    assert.equal(requirement.state, "FAILED");
    assert.match(requirement.evidence, /speed.*accessory/);
  }
});

test("verification restores protected settings while retaining approved changes to speed and color", async () => {
  const before = { name: "Ash", image: null, config: { ...dragon } };
  for (const [original, edit, drift] of [
    ["Only change the speed.", { speed: "2" }, { skin: "#000000", accessory: "Crown", onClick: "dance" }],
    [
      "Keep the eyes and motion unchanged. Change the body color.",
      { skin: "#fb95b9" },
      { eyeColor: "#000000", motion: "walk" },
    ],
  ]) {
    const planned = { ...dragon, ...edit };
    const candidate = { ...before, config: { ...planned, ...drift } };
    const spec = {
      original,
      requirements: [
        { key: "delta", expected: "unchanged" },
        { key: "rig", expected: "yes" },
        { key: "motion", expected: "fly" },
      ],
    };
    await verifyDraft(spec, candidate, planned, {}, true, before);
    assert.deepEqual(candidate.config, planned);
    assert.deepEqual(before.config, dragon);
    assert.ok(spec.requirements.every((item) => item.state === "COMPLETED"));
    assert.match(spec.requirements[0].evidence, /Restored/);
    assert.match(spec.requirements[1].evidence, /keyframes/);
    assert.match(spec.requirements[2].evidence, new RegExp("fly at " + planned.speed));
  }
});

test("a name-only edit can update the name and cannot silently replace approved artwork", async () => {
  const before = { name: "Ash", image: "data:image/png;base64,QQ==", config: { animation: "Still" } };
  const spec = {
    original: "Change only the name to Ember",
    requirements: [{ key: "delta", expected: "unchanged" }],
  };
  const candidate = { ...before, name: "Ember", config: { ...before.config } };
  await verifyDraft(spec, candidate, before.config, {}, true, before);
  assert.equal(spec.requirements[0].state, "COMPLETED");
  candidate.image = "data:image/png;base64,Qg==";
  await assert.rejects(verifyDraft(spec, candidate, before.config, {}, true, before), /protected image/);
  assert.equal(spec.requirements[0].state, "FAILED");
  assert.equal(before.image, "data:image/png;base64,QQ==");
});
