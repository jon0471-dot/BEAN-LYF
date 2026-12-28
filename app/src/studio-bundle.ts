import { strToU8, zipSync } from "fflate";
import { behavior, type Project } from "./studio-plan";
import { mesh, riggedGltf } from "./studio-mesh";
import { makeSound } from "./studio-effects";

const json = (value: unknown) => JSON.stringify(value, null, 2);

export function motionFile(c: Record<string, string>) {
  return json({
    motion: c.motion || "idle",
    speed: Number(c.speed || 1),
    animation: c.animation,
    reaction: c.studioEffect || "none",
    trigger: c.trigger || "body",
    onClick: c.onClick || "none",
    perch: c.perch || "free",
    danceOnBeat: c.danceOnBeat === "yes",
  });
}

// Store the session plus the selected revision's usable outputs. All paths are
// fixed here, never derived from a model response or a user-provided filename.
export async function bundle(project: Project) {
  const version = project.versions[project.cursor];
  const { config, files, imageKey, concept, intent, ...identity } = version;
  const entries: Record<string, Uint8Array> = {
    "companion-project.json": strToU8(JSON.stringify(project)),
    "companion.json": strToU8(json({ ...identity, config })),
    "sources.json": strToU8(json(files || {})),
    "behavior.json": strToU8(json(behavior(config))),
    "motion.json": strToU8(motionFile(config)),
  };
  const picture = (key: string | undefined, name: string) => {
    if (!key) return;
    const uri = project.images[key];
    const type = /^data:image\/(png|gif);base64,/.exec(uri);
    if (!type) throw Error("A project image is missing or invalid.");
    entries[name + "." + type[1]] = Uint8Array.from(atob(uri.slice(type[0].length)), (v) => v.charCodeAt(0));
  };
  if (intent) entries["requirements.json"] = strToU8(json(intent));
  picture(imageKey, "artwork");
  picture(concept, "concept");
  const origin = files?.reference?.input;
  if (origin) picture(project.turns.find((turn) => turn.id === origin)?.attachment, "reference");
  if (config.mesh === "yes") entries["companion.obj"] = strToU8(mesh(config));
  if (config.rig === "yes") entries["companion.gltf"] = strToU8(riggedGltf(config));
  if (config.sound && config.sound !== "none")
    entries["reaction.wav"] = new Uint8Array(await makeSound(config.sound, config.soundSeconds).arrayBuffer());
  // No recompression of PNGs or large base64 attachments on the UI thread.
  return new Blob([new Uint8Array(zipSync(entries, { level: 0 }))], { type: "application/zip" });
}
