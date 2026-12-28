import { assess, instructions, type Intent } from "./studio-intent";
import { mesh, riggedGltf } from "./studio-mesh";
import { makeSound, verifySound } from "./studio-effects";
import type { PetProfile } from "./pet-types";
type Config = Record<string, string>;

// Verify geometry in the actual OBJ, including the separate eye and fur colors.
// The two builders have fixed topology. A generic body cannot pass as a dragon.
export function inspectModel(obj: string, c: Config) {
  const dragon = c.subject === "Dragon" || (!c.subject && c.studioDragon === "yes");
  const vertices = obj.split("\n").filter((s) => s.startsWith("v "));
  const faces = obj.split("\n").filter((s) => s.startsWith("f "));
  const parts = dragon ? 21 : 13;
  const hasColor = (hex: string, part: number) => {
    const rgb = hex
      ?.slice(1)
      .match(/../g)
      ?.map((x) => (parseInt(x, 16) / 255).toFixed(3))
      .join(" ");
    return rgb && vertices.slice(part * 52, (part + 1) * 52).every((v) => v.endsWith(" " + rgb));
  };
  if (
    vertices.length !== parts * 52 ||
    faces.length !== parts * 100 ||
    !hasColor(c.skin, 0) ||
    !hasColor(c.eyeColor, dragon ? 6 : 4) ||
    !hasColor(c.eyeColor, dragon ? 14 : 9) ||
    faces.some((f) =>
      f
        .split(" ")
        .slice(1)
        .some((x) => !(+x >= 1 && +x <= vertices.length)),
    )
  )
    throw Error("NIIKI mesh failed the shape or palette check.");
  return `${dragon ? "Dragon" : "Creature"} · ${parts} parts · ${faces.length} faces · body and eye colors checked`;
}
export function inspectRig(json: string, c: Config) {
  const model = JSON.parse(json);
  const count = model.skins?.[0]?.joints?.length;
  const clip = model.animations?.[0];
  if (
    count !== (c.studioDragon === "yes" ? 9 : 6) ||
    clip?.channels?.length !== count ||
    clip.name !== (c.motion || "idle")
  )
    throw Error("NIIKI skeleton or motion does not match the companion.");
  return count + " joints · " + clip.name + " loop";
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
  if (before && instructions(spec.original).exactEyes) {
    const restored: string[] = [];
    for (const k of new Set([...Object.keys(c), ...Object.keys(before.config)])) {
      if (k === "eyeColor" || before.config[k] === c[k]) continue;
      if (k in before.config) c[k] = before.config[k];
      else delete c[k];
      restored.push(k);
    }
    if (restored.length) proof.delta = "Restored unrelated settings · " + restored.join(", ");
    if (
      before.name !== pet.name ||
      before.personality !== pet.personality ||
      before.appearance !== pet.appearance ||
      before.accent !== pet.accent ||
      before.image !== pet.image
    )
      throw Error("An eyes-only edit would alter another approved asset.");
  }
  // Check preserved artifacts too. Reconstruct deterministic previews only,
  // never invoke image or chat inference during validation.
  if (c.mesh === "yes") proof.mesh ??= inspectModel(mesh(c), c);
  if (c.rig === "yes") proof.rig ??= inspectRig(riggedGltf(c), c);
  if (c.sound && c.sound !== "none") {
    proof.sound ??= await verifySound(makeSound(c.sound, c.soundSeconds), c.sound, c.soundSeconds);
    proof.soundSeconds = proof.sound;
  }
  if ([...new Set([...Object.keys(planned), ...Object.keys(c)])].every((k) => planned[k] === c[k]))
    proof.delta ??= "No changes outside the planned fields.";
  assess(spec, pet, proof, referenceMatches);
}
