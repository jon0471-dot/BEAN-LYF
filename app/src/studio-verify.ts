import { assess, instructions, protectedField, type Intent } from "./studio-intent";
import { mesh, riggedGltf } from "./studio-mesh";
import { makeSound, verifySound } from "./studio-effects";
import type { PetProfile } from "./pet-types";
type Config = Record<string, string>;

// Compare the finite structures emitted by the studio. Object member order and
// JSON indentation are immaterial, but extra tracks, controls or assets fail.
function compareData(actual: unknown, expected: unknown, path: string): void {
  if (actual === expected) return;
  if (
    !actual ||
    !expected ||
    typeof actual !== "object" ||
    typeof expected !== "object" ||
    Array.isArray(actual) !== Array.isArray(expected) ||
    Object.keys(actual).length !== Object.keys(expected).length
  )
    throw Error(`${path} does not match the planned design.`);
  for (const [key, value] of Object.entries(expected))
    compareData((actual as Record<string, unknown>)[key], value, path + "." + key);
}

function motionSettings(c: Config) {
  return {
    motion: c.motion || "idle",
    speed: Number(c.speed || 1),
    ...(c.animation !== undefined && { animation: c.animation }),
    reaction: c.studioEffect || "none",
    trigger: c.trigger || "body",
    onClick: c.onClick || "none",
    perch: c.perch || "free",
    danceOnBeat: c.danceOnBeat === "yes",
  };
}

export function motionFile(c: Config) {
  return JSON.stringify(motionSettings(c), null, 2);
}

function checkPlayback(c: Config) {
  const { motion, speed } = motionSettings(c);
  if (!["idle", "walk", "run", "jump", "fly", "sleep", "dance"].includes(motion))
    throw Error("JAZMII has no playback controller for " + motion + ".");
  if (!Number.isFinite(speed) || speed < 0.3 || speed > 3)
    throw Error("JAZMII playback speed must be between 0.3 and 3.");
}

export function inspectMotion(json: string, c: Config) {
  checkPlayback(c);
  const actual = JSON.parse(json);
  compareData(actual, motionSettings(c), "JAZMII motion.json");
  return `Checked motion.json · ${actual.motion} at ${actual.speed}× · triggers, reactions and effects checked`;
}

function checkTemplate(c: Config) {
  const dragon = c.studioDragon === "yes";
  const subject = c.subject || (dragon ? "Dragon" : c.species || "Creature");
  if (subject !== (dragon ? "Dragon" : "Creature"))
    throw Error("NIIKI has no matching 3D template for " + subject + ".");
  if ([c.skin, c.eyeColor].some((color) => color !== undefined && !/^#[a-f0-9]{6}$/i.test(color)))
    throw Error("NIIKI needs valid body and eye colors.");
  return dragon;
}

// The studio has two fixed templates. Check the requested colors on the
// named parts and compare every vertex and triangle against the planned OBJ.
export function inspectModel(obj: string, c: Config) {
  const dragon = checkTemplate(c);
  const lines = obj.trimEnd().split(/\r?\n/);
  const vertices = lines.filter((s) => s.startsWith("v "));
  const faces = lines.filter((s) => s.startsWith("f "));
  const parts = dragon ? 21 : 13;
  const hasColor = (hex: string, part: number) => {
    const rgb = hex
      .slice(1)
      .match(/../g)!
      .map((x) => (parseInt(x, 16) / 255).toFixed(3))
      .join(" ");
    return vertices.slice(part * 52, (part + 1) * 52).every((v) => v.endsWith(" " + rgb));
  };
  if (
    vertices.length !== parts * 52 ||
    faces.length !== parts * 100 ||
    !hasColor(c.skin || "#9774cd", 0) ||
    !hasColor(c.eyeColor || "#182022", dragon ? 6 : 4) ||
    !hasColor(c.eyeColor || "#182022", dragon ? 14 : 9) ||
    lines.join("\n") !== mesh(c).trimEnd()
  )
    throw Error("NIIKI mesh failed the shape or palette check.");
  return `${dragon ? "Dragon" : "Creature"} · ${parts} parts · ${faces.length} faces · geometry and colors checked`;
}

const bufferPrefix = "data:application/octet-stream;base64,";
function embeddedBytes(uri: string, size: number) {
  if (
    typeof uri !== "string" ||
    !uri.startsWith(bufferPrefix) ||
    uri.length !== bufferPrefix.length + Math.ceil(size / 3) * 4
  )
    throw Error("NIIKI glTF requires one embedded buffer of the planned length.");
  const bytes = atob(uri.slice(bufferPrefix.length));
  if (bytes.length !== size) throw Error("NIIKI glTF buffer is truncated.");
  return bytes;
}

export function inspectRig(json: string, c: Config) {
  const dragon = checkTemplate(c);
  checkPlayback(c);
  const { buffers, ...model } = JSON.parse(json);
  const { buffers: planned, ...template } = JSON.parse(riggedGltf(c));
  // Validate the entire graph before following its accessor indices, including
  // material, hierarchy, channel targets, interpolation and byte ranges.
  compareData(model, template, "NIIKI glTF");
  const size = planned[0].byteLength;
  const bytes = embeddedBytes(buffers?.[0]?.uri, size);
  compareData(buffers, [{ byteLength: size, uri: buffers[0].uri }], "NIIKI glTF buffers");
  const expected = embeddedBytes(planned[0].uri, size);
  const check = (index: number, label: string) => {
    const { byteOffset, byteLength } = model.bufferViews[model.accessors[index].bufferView];
    const end = byteOffset + byteLength;
    if (bytes.slice(byteOffset, end) !== expected.slice(byteOffset, end))
      throw Error(`NIIKI glTF ${label} does not match the planned design.`);
  };
  const primitive = model.meshes[0].primitives[0];
  for (const [name, index] of Object.entries<number>(primitive.attributes)) check(index, name);
  check(primitive.indices, "triangles");
  check(model.skins[0].inverseBindMatrices, "inverse bind matrices");
  const count = model.skins?.[0]?.joints?.length;
  const clip = model.animations?.[0];
  if (c.staticRig === "yes" && !clip && count === (dragon ? 9 : 6)) {
    if (c.motion && c.motion !== "idle") throw Error("A static skeleton cannot play the requested motion.");
    return count + " joints · static bind pose checked without animation tracks";
  }
  if (count !== (dragon ? 9 : 6) || clip?.channels?.length !== count || clip.name !== (c.motion || "idle"))
    throw Error("NIIKI skeleton or motion does not match the companion.");
  check(clip.samplers[0].input, "animation timing");
  for (const { sampler, target } of clip.channels)
    check(clip.samplers[sampler].output, model.nodes[target.node].name + " keyframes");
  const frames = model.accessors[clip.samplers[0].input].count;
  return `${count} joints · ${clip.name} loop · mesh, colors, skin and ${frames} keyframes per track checked`;
}

export async function verifyDraft(
  spec: Intent,
  pet: PetProfile,
  planned: Config,
  proof: Record<string, string>,
  referenceMatches: boolean,
  before?: PetProfile,
) {
  const c = pet.config;
  const fail = (keys: string[], error: unknown): never => {
    for (const r of spec.requirements)
      if (keys.includes(r.key) && r.state !== "NOT SUPPORTED") {
        r.state = "FAILED";
        r.evidence = String(error);
      }
    throw error;
  };
  if (before) {
    const request = instructions(spec.original);
    for (const key of ["name", "personality", "appearance", "accent", "image"] as const)
      if (protectedField(request, key) && before[key] !== pet[key])
        fail(["delta", key], Error("This edit would alter the protected " + key + "."));
    const restored: string[] = [];
    for (const k of new Set([...Object.keys(c), ...Object.keys(before.config)])) {
      if (!protectedField(request, k) || before.config[k] === c[k]) continue;
      if (Object.hasOwn(before.config, k)) c[k] = before.config[k];
      else delete c[k];
      restored.push(k);
    }
    if (restored.length) proof.delta = "Restored unrelated settings · " + restored.join(", ");
  }
  // Only reuse checks performed by this turn's workers if their inputs still
  // match the plan. This also catches additions with no explicit requirement.
  const changed = [...new Set([...Object.keys(planned), ...Object.keys(c)])].filter((k) => planned[k] !== c[k]);
  if (changed.length) fail(["delta", ...changed], Error("Unplanned changes to " + changed.join(", ") + "."));
  proof.delta ??= "No changes outside the planned fields.";

  // Check preserved artifacts too, without invoking image or chat inference.
  // The final controller may include an approved click cue added after motion.
  const check = async (keys: string[], inspect: () => string | Promise<string>) => {
    try {
      return await inspect();
    } catch (error) {
      return fail(keys, error);
    }
  };
  const cues = ["motion", "speed", "animation", "studioEffect", "trigger", "onClick", "perch", "danceOnBeat"];
  const controller = await check(cues, () => inspectMotion(motionFile(c), planned));
  for (const key of cues) if (c[key]) proof[key] = controller;
  if (c.mesh === "yes") proof.mesh ||= await check(["mesh"], () => inspectModel(mesh(c), planned));
  else delete proof.mesh;
  if (c.rig === "yes") proof.rig ||= await check(["rig"], () => inspectRig(riggedGltf(c), planned));
  else delete proof.rig;
  if (c.sound && c.sound !== "none") {
    proof.sound ||= await check(["sound", "soundSeconds"], () =>
      verifySound(makeSound(c.sound, c.soundSeconds), planned.sound, planned.soundSeconds),
    );
    proof.soundSeconds = proof.sound;
  } else {
    delete proof.sound;
    delete proof.soundSeconds;
  }
  assess(spec, pet, proof, referenceMatches);
}
