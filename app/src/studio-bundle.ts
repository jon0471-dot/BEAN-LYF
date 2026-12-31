import { strToU8, zipSync } from "fflate";
import { behavior, type Project } from "./studio-plan";
import { mesh, riggedGltf } from "./studio-mesh";
import { makeSound } from "./studio-effects";
import { motionFile } from "./studio-verify";
import { petArt } from "./pet-art";
import { clips, face, runtimeKind } from "./living-commands";
import { readAbilities } from "./living-abilities";
import { decodeMotion } from "./motion-score";

export { motionFile };

const json = (value: unknown) => JSON.stringify(value, null, 2);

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
  const format = runtimeKind(config, !!imageKey);
  if (config.abilities !== undefined) {
    const saved = readAbilities(config.abilities);
    if (!saved) throw Error("The selected revision contains unreadable companion abilities.");
    entries["abilities.json"] = strToU8(
      json({
        schema: 1,
        source: "companion.json",
        revision: project.cursor + 1,
        playback: "BEAN LYF",
        approvalRequiredForAnotherPet: true,
        keyframes: {
          channels: ["slide", "lift", "leanDegrees", "headDegrees", "pawDegrees"],
          periodUnit: "ms",
          timing: "Equally spaced interior poses with neutral endpoints and smoothstep interpolation",
          requires: "Articulated vector or 3D rig with the requested joints",
        },
        routines: saved.map(({ name, steps }) => ({
          name,
          steps: steps.map((step) => decodeMotion(step) ?? { clip: step }),
        })),
      }),
    );
  }
  const supplied = config.modelKey && project.images[config.modelKey];
  if (config.modelKey && !supplied) throw Error("Selected model is unavailable.");
  let asset = "";
  if (format === "3d") {
    asset = supplied?.startsWith("data:model/gltf-binary;") ? "runtime.glb" : "runtime.gltf";
    entries[asset] = supplied
      ? Uint8Array.from(atob(supplied.split(",")[1]), (ch) => ch.charCodeAt(0))
      : strToU8(riggedGltf(config));
  } else if (format === "2d") {
    const markup = petArt({
      ...identity,
      config,
      image: null,
      id: "",
      revision: 0,
      hidden: false,
      isActive: false,
      archived: false,
    });
    const svg = markup.match(/<svg\b[\s\S]*<\/svg>/)?.[0];
    if (svg) {
      asset = "runtime.svg";
      entries[asset] = strToU8(svg);
    }
  } else if (format === "sheet") asset = "artwork.png";
  entries["runtime.json"] = strToU8(
    json({
      schema: 1,
      engine: "BEAN LYF",
      format,
      asset: asset || null,
      name: identity.name,
      revision: project.cursor + 1,
      subject: config.subject,
      expressions: face,
      controllers:
        format === "sheet"
          ? Object.keys(config).filter((k) => k.startsWith("frame_"))
          : format === "2d" || (format === "3d" && !supplied)
            ? clips
            : [],
      importedRig: !!supplied,
      behavior: "behavior.json",
      abilities: entries["abilities.json"] ? "abilities.json" : undefined,
      motion: "motion.json",
      sound: config.sound || "none",
      sources: "sources.json",
      frames: config.frames,
      fps: config.fps,
      requiresReview: !intent?.reviewed,
    }),
  );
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
