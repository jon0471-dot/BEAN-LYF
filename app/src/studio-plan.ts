import { invoke } from "@tauri-apps/api/core";
import { baseLook, species } from "./pet-art";
import {
  type Intent,
  blocked,
  constrainDesign,
  dispatch,
  expectedFields,
  instructions,
  issue,
  missingInput,
  specify,
  startRequirements,
  unknownSubject,
} from "./studio-intent";
import { inspectModel, inspectRig, inspectMotion, motionFile, verifyDraft } from "./studio-verify";
import { inspectPicture, comparePictures, type VisualEvidence } from "./studio-inspection";
import { describePet, generate } from "./pet-studio";
import { mesh, riggedGltf } from "./studio-mesh";
import { makeSound, verifySound } from "./studio-effects";
import type { PetProfile } from "./pet-types";

export type Engine = "RIISHE" | "LAXII" | "JAZMII" | "NIIKI" | "GIFTZ" | "GANGZII";
export type Step = {
  id: string;
  engine: Engine;
  label: string;
  state: "waiting" | "running" | "done" | "failed" | "stopped";
  detail?: string;
  requirements?: string;
  attempts?: number;
  correction?: string;
};
export type Turn = {
  format?: "auto" | "2d" | "3d";
  id: string;
  text: string;
  source: number;
  steps: Step[];
  note: string;
  attachment?: string;
  guided?: boolean;
  conceptReady?: string;
  result?: number;
  retry?: boolean;
  intent?: Intent;
  correction?: number;
  rejected?: boolean;
};
export type Artifact = { engine: Engine | "Import" | "Editor"; task: string; input: string; version: number };
export type Snapshot = {
  name: string;
  appearance: string;
  personality: string;
  accent: string;
  config: Record<string, string>;
  imageKey?: string;
  concept?: string;
  files?: Record<string, Artifact>;
  intent?: Intent;
  rejected?: boolean;
};
export type Project = {
  turns: Turn[];
  versions: Snapshot[];
  images: Record<string, string>;
  cursor: number;
  published?: number;
  petRevision: number;
};
export type Row = { id: string; petId: string | null; revision: number; title: string; data?: string };
export const fresh = (): Project => ({ turns: [], versions: [], images: {}, cursor: -1, petRevision: 0 });
export function rejectDraft(project: Project, revision = project.cursor) {
  const s = project.versions[revision];
  if (!s || project.published === revision) throw Error("Only an unpublished draft can be rejected.");
  s.rejected = true;
  const turn = project.turns.find((x) => x.result === revision);
  if (turn) turn.rejected = true;
}
export function profile(p: Project, row: Row, s: Snapshot): PetProfile {
  return {
    id: row.petId || "",
    revision: p.petRevision,
    name: s.name,
    appearance: s.appearance,
    personality: s.personality,
    accent: s.accent,
    config: { ...s.config },
    image: s.imageKey ? p.images[s.imageKey] : null,
    hidden: false,
    isActive: false,
    archived: false,
  };
}
export function snapshot(pet: PetProfile, imageKey?: string, concept?: string): Snapshot {
  const { name, appearance, personality, accent, config } = pet;
  return { name, appearance, personality, accent, config: { ...config }, imageKey, concept };
}
export const actions: Record<string, string[]> = {
  motion: ["fly", "walk", "dance", "idle", "jump", "sleep", "run"],
  studioEffect: ["fire", "lightning", "magic", "water", "none"],
  sound: ["roar", "deep", "fire", "wings", "magic", "steps", "laugh", "breath", "landing", "none"],
  follow: ["yes", "no"],
  trigger: ["head", "body"],
  onClick: ["dance", "jump", "none"],
  perch: ["edge", "free"],
  danceOnBeat: ["yes", "no"],
};
export function behavior(config: Record<string, string>) {
  return Object.fromEntries(
    [...Object.keys(actions), "speed", "soundSeconds"].filter((k) => config[k]).map((k) => [k, config[k]]),
  );
}
export function checkedRules(raw: string): Record<string, string> {
  const value = JSON.parse(raw);
  if (!value || typeof value !== "object" || Array.isArray(value)) throw Error("Expected a rule object.");
  for (const [k, v] of Object.entries(value)) {
    if (
      typeof v !== "string" ||
      !(k === "soundSeconds"
        ? /^\d(?:\.\d+)?$/.test(v) &&
          +v >= 0.2 &&
          +v <= 5 &&
          actions.sound.includes(value.sound) &&
          value.sound !== "none"
        : k === "speed"
          ? /^\d(?:\.\d+)?$/.test(v) && Number(v) >= 0.3 && Number(v) <= 3
          : Object.hasOwn(actions, k) && actions[k].includes(v))
    )
      throw Error(
        "Unsupported rule " + k + ". Use the listed values, speed 0.3–3 or soundSeconds 0.2–5 with an effect.",
      );
  }
  return value;
}

type Response = {
  status: string;
  error?: string;
  request_id?: string;
  has_more?: boolean;
  events?: { kind: string; text: string }[];
};
// Manual changes use the same revision and artifact history as chat edits.
export function editBehavior(source: Snapshot, raw: string, version: number): Snapshot {
  const rules = checkedRules(raw);
  const prior = source.config;
  const changed = (key: string) => prior[key] !== rules[key];
  const keys = [...Object.keys(actions), "speed", "soundSeconds"];
  if (!keys.some(changed)) throw Error("The behavior is unchanged.");
  const next = structuredClone(source);
  const manual: Artifact = { engine: "Editor", task: crypto.randomUUID(), input: "behavior.json", version };
  const files: Record<string, Artifact> = (next.files = { ...next.files, "behavior.json": manual });
  for (const key of keys) delete next.config[key];
  Object.assign(next.config, rules);
  if (rules.motion && rules.motion !== "idle") delete next.config.staticRig;
  if (motionFile(prior) !== motionFile(next.config)) files["motion.json"] = manual;
  if (prior.rig === "yes" && (changed("motion") || changed("speed"))) files["companion.gltf"] = manual;
  if (!rules.sound || rules.sound === "none") delete files["reaction.wav"];
  else if (changed("sound") || changed("soundSeconds")) files["reaction.wav"] = manual;
  return next;
}
const ask = (method: string, params: object) => invoke<Response>("riishe_request", { method, params });
export async function reason(engine: "RIISHE" | "GIFTZ", prompt: string, signal: AbortSignal, motion = false) {
  const start = await ask("specialist.chat.start", {
    specialist_id: engine,
    conversation_id: crypto.randomUUID(),
    prompt,
    creation_mode: engine === "RIISHE",
    ...(motion ? {motion_mode:true} : {}),
    proposal_mode: false,
    history_consent: false,
  });
  if (!start.request_id || start.status !== "accepted") throw Error(start.error || "Local model unavailable");
  const args = { request_id: start.request_id };
  const cancel = () => void ask("chat.cancel", args).catch(() => {});
  signal.addEventListener("abort", cancel, { once: true });
  let text = "";
  try {
    const until = Date.now() + 240000;
    while (Date.now() < until) {
      if (signal.aborted) {
        cancel();
        signal.throwIfAborted();
      }
      const r = await ask("chat.poll", args);
      for (const event of r.events || []) if (event.kind === "token") text += event.text;
      if (r.status !== "running" && !r.has_more) {
        if (r.status !== "completed") throw Error(r.error || r.status);
        const object = text.match(/\{[^{}]*\}/)?.[0];
        if (!object) throw Error("Model returned no structured plan");
        return JSON.parse(object) as Record<string, unknown>;
      }
      await new Promise((r) => setTimeout(r, 180));
    }
    cancel();
    throw Error("Local planning timed out");
  } finally {
    signal.removeEventListener("abort", cancel);
    await ask("chat.close", args).catch(() => {});
  }
}
export function revise(previous: PetProfile, text: string, hints: Record<string, unknown> = {}) {
  const raw = text;
  const request = instructions(raw);
  text = request.positive;
  if (!request.freedom) hints = {};
  const first = !previous.config.species;
  const desc = describePet(previous, raw);
  const c = desc.config;
  const dragon = /\bdragon\b/i.test(text);
  if (!c.species)
    Object.assign(c, {
      ...baseLook(species.includes(String(hints.species)) ? String(hints.species) : "Creature"),
      ...c,
    });
  if (dragon) {
    c.studioDragon = "yes";
    c.wings = "Bat";
    c.horns = "Pointed";
  } else if (c.species !== "Fantasy") delete c.studioDragon;
  const name = request.name;
  const hint = (k: string) => (typeof hints[k] === "string" ? String(hints[k]).trim() : "");
  desc.name = name || previous.name || hint("name").slice(0, 40) || c.subject || "Companion";
  desc.appearance = first ? raw.slice(0, 1200) : previous.appearance;
  if (!first) {
    if (previous.config.appearanceBrief) c.appearanceBrief = previous.config.appearanceBrief;
    else delete c.appearanceBrief;
  }
  if (first && hint("personality") && desc.personality === "Friendly")
    desc.personality = hint("personality").slice(0, 180);
  if (/\b(fly|flies|flying|flight)\b/i.test(text)) c.motion = "fly";
  for (const move of ["sleep", "jump", "walk", "run", "dance", "idle"])
    if (new RegExp("\\b" + move.slice(0, move === "dance" ? 4 : move.length) + "(s|n?ing|e)?\\b", "i").test(text))
      c.motion = move;
  if (/\b(faster|speed up)\b/i.test(text)) c.speed = String(Math.min(3, Number(c.speed || 1) * 1.5));
  if (/\b(slower|slow down)\b/i.test(text)) c.speed = String(Math.max(0.3, Number(c.speed || 1) / 1.5));
  if (/follow.*(mouse|cursor|pointer)/i.test(text)) c.follow = /stop|don't|remove/i.test(text) ? "no" : "yes";
  if (/\b(click|tap|touch)\b.*\bhead\b|\bhead\b.*\b(click|tap|touch)\b|\bpet (?:my |its |the )?head\b/i.test(text))
    c.trigger = "head";
  if (/\b(click|tap|touch)\b.*\b(anywhere|body)\b/i.test(text)) c.trigger = "body";
  // A reaction is a finite clip, separate from the companion's looping motion.
  const gesture = /\b(?:click|tap|touch)(?:s|ed|ing)?\b/i.test(text);
  if (gesture && /\b(?:dance|dances|dancing|jump|jumps|jumping|hop|hops|hopping)\b/i.test(text)) {
    c.onClick = /\b(?:stop|disable|remove|don't)\b/i.test(text) ? "none" : /danc/i.test(text) ? "dance" : "jump";
    if (c.motion === "dance" || c.motion === "jump") c.motion = previous.config.motion || "idle";
  }
  if (/\b(edge|perch)\b/i.test(text) && /screen|desktop|sit|perch/i.test(text)) {
    c.perch = /stop|remove|leave|away from|don't/i.test(text) ? "free" : "edge";
    if (c.perch === "edge") c.motion = "idle";
  }
  const music = /\b(music|beats?|songs?|track)\b/i.test(text) && /danc|groov|react|bounce/i.test(text);
  if (music) {
    c.danceOnBeat = /\b(stop|remove|disable|don't)\b/i.test(text) ? "no" : "yes";
    c.motion = c.perch === "edge" || previous.config.motion === "dance" ? "idle" : previous.config.motion || "idle";
  }
  const effect = text
    .match(
      /\b(fire|flames?|lightning|water|magic)\b(?![ -](?:sound|sfx|colou?red|blue|red|orange|eyes|fur|hair)\b)/i,
    )?.[1]
    ?.toLowerCase();
  if (effect) c.studioEffect = effect.startsWith("flame") ? "fire" : effect;
  if (/remove (?:the )?(?:effect|attack)|no effects/i.test(text)) c.studioEffect = "none";
  if (/roar/i.test(text)) c.sound = "roar";
  if (/footsteps|walking sound/i.test(text)) c.sound = "steps";
  if (/laugh|giggle/i.test(text)) c.sound = "laugh";
  if (/breathing sound/i.test(text)) c.sound = "breath";
  if (/landing sound/i.test(text)) c.sound = "landing";
  if (
    /deep(?:er)? (?:dragon )?roar/i.test(text) ||
    (/deeper/i.test(text) && (c.sound === "roar" || previous.config.sound === "roar"))
  )
    c.sound = "deep";
  else if (/mute|silent|remove.*(roar|sound)/i.test(text)) c.sound = "none";
  else if (/wing.*sound/i.test(text)) c.sound = "wings";
  else if (/\b(fire|magic) (?:sound|sfx)/i.test(text)) c.sound = /fire/i.test(text) ? "fire" : "magic";
  const seconds = expectedFields(text).soundSeconds;
  if (seconds && c.sound && c.sound !== "none" && +seconds >= 0.2 && +seconds <= 5) c.soundSeconds = seconds;
  if (c.sound === "none") delete c.soundSeconds;
  if (/3d|mesh|obj\b/i.test(text)) c.mesh = "yes";
  if (/\b(rig|rigged|rigging|skeleton|skeletal|bones?|gltf)\b/i.test(text)) {
    if (/\b(no|disable|remove|without)\b.*\b(rig|rigging|skeleton|bones?)\b/i.test(text)) delete c.rig;
    else c.mesh = c.rig = "yes";
  }
  if (/no 3d|remove.*(?:mesh|3d model)/i.test(text)) {
    delete c.mesh;
    delete c.rig;
  }
  // Restrict model choices to supported data, never commands or expressions.
  // Explicitly requested changes and existing choices take precedence.
  for (const k of ["motion", "studioEffect", "sound"]) {
    const v = hint(k);
    if (!c[k] && actions[k].includes(v) && v !== "none" && v !== "idle" && request.freedom) c[k] = v;
  }
  if (first)
    for (const k of ["skin", "eyeColor"])
      if (/^#[a-f\d]{6}$/i.test(hint(k)) && c[k] === baseLook(c.species)[k]) c[k] = hint(k);
  if (gesture && c.onClick && (c.motion === "dance" || c.motion === "jump") && !previous.config.motion)
    c.motion = "idle";
  return constrainDesign(previous, desc, raw, first);
}

export async function execute(
  p: Project,
  row: Row,
  t: Turn,
  signal: AbortSignal,
  available: Set<string>,
  render: () => void,
  checkpoint?: () => Promise<void>,
) {
  const base = p.versions[t.source];
  if (base?.rejected) t.correction = t.source;
  if (
    base &&
    /^(?:reject(?: (?:it|this|the draft))?|wrong|not what i (?:asked for|wanted)|i (?:reject|don't like) (?:this|it))[.! ]*$/i.test(
      t.text.trim(),
    )
  ) {
    rejectDraft(p, t.source);
    t.note = "Draft rejected. The saved companion is unchanged. What should I correct?";
    t.intent = issue(t.text, t.id, t.source, t.note, "NEEDS USER INPUT");
    t.retry = false;
    render();
    return;
  }
  const input = base
    ? profile(p, row, base)
    : {
        id: "",
        name: "",
        config: {},
        revision: 0,
        appearance: "",
        accent: "#c99b52",
        personality: "Friendly",
        image: null,
        isActive: false,
        hidden: false,
        archived: false,
      };
  function plan(engine: Engine, label: string) {
    const task: Step = { id: crypto.randomUUID(), engine, label, state: "waiting" };
    if (t.intent) task.requirements = dispatch(t.intent, engine);
    t.steps.push(task);
    return task;
  }
  async function run<T>(step: Step, work: () => Promise<T> | T) {
    signal.throwIfAborted();
    step.state = "running";
    if (t.intent) startRequirements(t.intent, step.engine);
    render();
    try {
      const result = await work();
      signal.throwIfAborted();
      step.state = "done";
      return result;
    } catch (err) {
      step.state = signal.aborted ? "stopped" : "failed";
      step.detail = String(err);
      for (const r of t.intent?.requirements || [])
        if (r.engine === step.engine && r.state !== "COMPLETED") {
          r.state = signal.aborted ? "REQUIRED" : "FAILED";
          r.evidence = step.detail;
        }
      throw err;
    } finally {
      render();
    }
  }
  const stop = (message: string, state: "NOT SUPPORTED" | "NEEDS USER INPUT", engine: Engine = "RIISHE") => {
    t.intent = issue(t.text, t.id, t.source, message, state, engine);
    t.note = message;
    t.retry = false;
    render();
  };
  const question = missingInput(t.text, base ? input : undefined, !!t.attachment);
  if (question) return stop(question, "NEEDS USER INPUT");
  const unsupported = unknownSubject(t.text, base ? input : undefined, !!t.attachment);
  if (unsupported) return stop(unsupported, "NOT SUPPORTED", "LAXII");
  const request = instructions(t.text);
  if (base && request.scope.length && t.attachment && t.attachment !== base.imageKey && !t.guided)
    return stop(
      "This limited edit would replace the current artwork. Remove the attachment or request a new image.",
      "NEEDS USER INPUT",
      "LAXII",
    );
  const anchor = t.attachment || base?.imageKey;
  let evidence: VisualEvidence | undefined;
  if (anchor && p.images[anchor]?.startsWith("data:image/") && typeof Image !== "undefined") {
    try {
      evidence = await inspectPicture(p.images[anchor]);
    } catch (error) {
      return stop("Cannot inspect this reference. " + String(error), "NEEDS USER INPUT", "LAXII");
    }
  }
  if (
    anchor &&
    !t.guided &&
    (request.exactEyes ||
      /\b(repaint|redraw|recolor|change|replace|transform)\b.*\b(eyes?|fur|tail|colou?r|appearance|body|scales|skin|image|portrait|outfit)\b/i.test(
        t.text,
      ))
  )
    return stop(
      "A flat image has no editable parts. The original is preserved. Attach a PNG and enable one-time guidance for a variation. Exact local pixel edits are unavailable.",
      "NOT SUPPORTED",
      "LAXII",
    );
  const failed = p.turns.find(
    (item) =>
      item.result === t.source &&
      item.retry &&
      item.steps.some((x) => x.engine === "LAXII" && x.state === "failed"),
  );
  const guide = t.guided && t.attachment ? p.images[t.attachment] : undefined;
  if (t.guided && !guide?.startsWith("data:image/png;base64,")) throw Error("Attach a PNG to guide LAXII.");
  if (guide && !t.conceptReady && !available.has("LAXII"))
    throw Error("Enable the installed local image model before retrying this guided concept.");
  if (
    base &&
    failed &&
    t.text === failed.text &&
    t.attachment === failed.attachment &&
    !!t.guided === !!failed.guided
  ) {
    if (!available.has("LAXII")) throw Error("Enable the local image model before retrying this concept.");
    t.intent = base.intent ? structuredClone(base.intent) : specify(input, input, t.text, t.id, t.source);
    t.intent.turn = t.id;
    t.intent.base = t.source;
    t.intent.reviewed = false;
    t.intent.requirements = t.intent.requirements.filter((r) => r.key !== "concept");
    const task = plan("LAXII", "Retry the missing concept");
    const art = await run(task, () =>
      generate(
        { ...input, config: { ...input.config, appearanceBrief: input.appearance } },
        () => signal.aborted,
        guide,
      ),
    );
    signal.throwIfAborted();
    p.images[task.id] = art.uri;
    t.intent.requirements.push({
      key: "concept",
      engine: "LAXII",
      source: t.id,
      label: "Review regenerated concept",
      expected: t.text,
      state: "NEEDS USER INPUT",
    });
    if (typeof Image !== "undefined") {
      const preview = await inspectPicture(art.uri);
      t.intent.candidateNotes = evidence
        ? comparePictures(evidence, preview)
        : preview.palette.join(" · ") + " · " + preview.note;
    }
    const file = { engine: task.engine, task: task.id, input: t.id, version: p.versions.length + 1 };
    t.result = p.cursor =
      p.versions.push({
        ...base,
        intent: structuredClone(t.intent),
        concept: task.id,
        files: { ...base.files, "concept.png": file },
      }) - 1;
    t.retry = false;
    t.note = "Concept ready. Kept the existing controller, mesh and audio.";
    return;
  }
  const planning = plan("RIISHE", "Interpret the brief");
  const hints: Record<string, unknown> = await run(planning, async () => {
    if (available.has("RIISHE")) {
      try {
        return await reason(
          "RIISHE",
          `Extract only explicit requirements. Preserve existing design and exclusions. Creative additions ${request.freedom ? "permitted" : "forbidden"}. Return one JSON object with explicitly requested name, species, personality, skin (hex), eyeColor (hex), plan and abilities: motion, studioEffect or sound chosen from ${JSON.stringify(actions)}. No tool actions. Existing: ${JSON.stringify(base?.config || {}).slice(0, 800)}. Recent: ${p.turns
            .slice(-4, -1)
            .map((item) => item.text.slice(0, 180))
            .join(" / ")}. Request: ${t.text}`,
          signal,
        );
      } catch (e) {
        signal.throwIfAborted();
        planning.detail = String(e) + ". Used local phrase matching.";
      }
    } else planning.detail = "Local phrase matching. RIISHE weights unavailable.";
    return {};
  });
  // A proposal to recolor a concept must not also repaint the active vector
  // model, rig or an approved bitmap. Adoption remains a separate action.
  const conceptOnly =
    base &&
    /\b(concept|portrait|illustration)\b/i.test(request.positive) &&
    /\b(repaint|redraw|generate|redo|create|recolor)\b/i.test(request.positive);
  const pet = conceptOnly ? { ...input, config: { ...input.config } } : revise(input, t.text, hints);
  if (base && request.freedom && !conceptOnly) {
    // Creative freedom cannot revoke an existing exclusion. Only an explicit
    // later instruction can replace the user's earlier decision.
    const explicit = expectedFields(request.positive);
    for (const r of base.intent?.requirements || []) {
      if (!r.negative || explicit[r.key] || r.key === "subject" || r.key === "unresolved") continue;
      const value = pet.config[r.key];
      if (
        value !== undefined &&
        (r.expected === "*" || value === r.expected || (r.expected === "roar" && value === "deep"))
      ) {
        if (r.key in input.config) pet.config[r.key] = input.config[r.key];
        else delete pet.config[r.key];
      }
    }
  }
  if (t.attachment && !guide && !base && !request.subject) {
    // An imported subject has no known vector equivalent.
    pet.config.subject = "Reference";
    pet.config.species = "Custom";
  }
  const c = pet.config;
  if (t.format && !conceptOnly) {
    const wants3D = /\b(?:3d|rig|rigged|gltf|skeleton)\b/i.test(request.positive);
    const wants2D = /\b2d\b/i.test(request.positive);
    if ((wants3D && t.format === "2d") || (wants2D && t.format === "3d") || (wants2D && wants3D))
      return stop("The selected format and instruction disagree. Choose 2D or 3D.", "NEEDS USER INPUT");
    const explicit = t.format === "auto" ? (wants3D ? "3d" : wants2D ? "2d" : undefined) : t.format;
    if (explicit === "3d" && !c.modelKey) {
      if (request.banned.some((r) => ["rig", "mesh"].includes(r.key)) || (t.attachment && !guide) || base?.imageKey)
        return stop(
          "A live 3D pet needs a matching rig. Import a skinned GLB or select 2D.",
          "NOT SUPPORTED",
          "NIIKI",
        );
      c.rig = c.mesh = "yes";
    }
    if (explicit) c.runtimeFormat = explicit;
    if (c.runtimeFormat === "3d" && !c.modelKey && c.rig !== "yes")
      return stop(
        "Removing the rig would disable this 3D companion. Choose 2D first.",
        "NEEDS USER INPUT",
        "NIIKI",
      );
    if (
      c.modelKey &&
      c.runtimeFormat === "3d" &&
      ["skin", "eyeColor", "tail", "wings", "horns", "subject", "accessory", "clothing", "height"].some(
        (k) => c[k] !== input.config[k],
      )
    )
      return stop(
        "The imported rig cannot be remodeled here. Attach a revised model or edit the 2D design.",
        "NOT SUPPORTED",
        "NIIKI",
      );
  }
  const intent = specify(
    input,
    pet,
    conceptOnly ? "" : t.text,
    t.id,
    t.source,
    base?.intent,
    t.attachment,
    t.guided,
  );
  intent.original = t.text;
  if (base?.intent && !t.attachment) intent.candidateNotes = base.intent.candidateNotes;
  t.intent = intent;
  if (t.correction !== undefined) intent.correction = t.correction;
  if (evidence)
    intent.referenceNotes = `${evidence.width} × ${evidence.height} · ${evidence.palette.join(" · ")}. ${evidence.note}`;
  const proof: Record<string, string> = {};
  if (blocked(intent)) {
    t.note = intent.requirements
      .filter((r) => r.state === "NOT SUPPORTED")
      .map((r) => r.engine + " · " + r.evidence)
      .join(" ");
    t.retry = false;
    render();
    return;
  }
  const planned = { ...c };
  const prev = input.config as Record<string, string>;
  const imported = !guide && t.attachment;
  const recovered = t.conceptReady && p.images[t.conceptReady] ? t.conceptReady : undefined;
  const imageKey = imported || base?.imageKey;
  let concept = recovered || base?.concept;
  const changed = (...keys: string[]) => keys.some((key) => prev[key] !== c[key]);
  const wantsConcept =
    !!conceptOnly ||
    /concept art|generate.*(?:image|art|portrait)|redraw|repaint|new portrait/i.test(request.positive);
  const artwork =
    !recovered &&
    available.has("LAXII") &&
    !/no (?:image|concept)|vector only|only vector/i.test(t.text) &&
    (!!guide || (!t.attachment && (!base || wantsConcept)));
  if (wantsConcept && !artwork && !recovered && !t.attachment)
    return stop(
      "LAXII image generation is unavailable in the current routing mode. Enable an installed image model or attach the artwork.",
      "NOT SUPPORTED",
      "LAXII",
    );
  if (artwork || recovered)
    intent.requirements.push({
      key: "concept",
      engine: "LAXII",
      source: t.id,
      label: "Visual fidelity of proposed PNG",
      expected: t.text,
      state: "REQUIRED",
    });
  if (
    base &&
    !t.attachment &&
    !artwork &&
    !recovered &&
    !request.freedom &&
    pet.name === input.name &&
    pet.personality === input.personality &&
    pet.accent === input.accent &&
    [...new Set([...Object.keys(prev), ...Object.keys(c)])].every((k) => prev[k] === c[k]) &&
    !request.banned.length &&
    !/\b(click|tap)\b/i.test(t.text)
  )
    return stop("No supported change was identified. Which feature should change, and how?", "NEEDS USER INPUT");
  const image = artwork
    ? plan("LAXII", guide ? "Create a private PNG from this reference" : "Render a private concept PNG")
    : undefined;
  const motion = changed(
    "motion",
    "studioEffect",
    "speed",
    "animation",
    "danceOnBeat",
    "perch",
    "onClick",
    "trigger",
  )
    ? plan("JAZMII", "Build motion and action cues")
    : undefined;
  const model =
    c.mesh === "yes" && changed("mesh", "skin", "eyeColor", "species", "studioDragon")
      ? plan("NIIKI", "Build a procedural 3D mesh")
      : undefined;
  const sound =
    c.sound && c.sound !== "none" && changed("sound", "soundSeconds")
      ? plan("GANGZII", "Synthesize a reaction sound")
      : undefined;
  const code =
    changed(...Object.keys(actions), "speed", "soundSeconds") || /behaviou?r|click|tap|when i/i.test(t.text)
      ? plan("GIFTZ", "Compile safe interaction rules")
      : undefined;
  const rig =
    c.rig === "yes" && (model || changed("rig", "motion", "speed", "staticRig"))
      ? plan("NIIKI", "Bind the skeleton and animate the glTF model")
      : undefined;
  const final = plan("RIISHE", "Check and assemble the draft");
  render();
  await checkpoint?.();
  signal.throwIfAborted();
  const workers: Promise<unknown>[] = [];
  // Only deterministic, local artifact builders can be retried automatically.
  // A reference-guided generation always needs its own consent.
  async function checkedArtifact(step: Step, key: string, build: () => string | Promise<string>) {
    for (let attempt = 1; attempt <= 2; attempt++) {
      signal.throwIfAborted();
      step.attempts = attempt;
      try {
        const result = await build();
        proof[key] = result;
        step.detail = step.correction ? "Corrected after " + step.correction + " · " + result : result;
        return;
      } catch (error) {
        signal.throwIfAborted();
        if (attempt === 2) throw error;
        step.correction = String(error);
        step.detail = "Rebuilding only this asset. " + step.correction;
        render();
      }
    }
  }
  if (image)
    workers.push(
      run(image, async () => {
        const art = await generate(
          {
            ...pet,
            config: {
              ...c,
              appearanceBrief: [t.text, base?.appearance, dispatch(intent, "LAXII")]
                .filter(Boolean)
                .join(" · ")
                .slice(0, 1200),
            },
          },
          () => signal.aborted,
          guide,
        );
        signal.throwIfAborted();
        if (typeof Image !== "undefined") {
          const preview = await inspectPicture(art.uri);
          intent.candidateNotes = evidence
            ? comparePictures(evidence, preview)
            : preview.palette.join(" · ") + " · " + preview.note;
          proof.concept = intent.candidateNotes;
        }
        p.images[image.id] = art.uri;
        concept = image.id;
        t.conceptReady = image.id;
      }),
    );
  if (model)
    workers.push(
      run(model, () => checkedArtifact(model, "mesh", () => inspectModel(mesh({ ...planned }), planned))),
    );
  if (sound)
    workers.push(
      run(sound, () =>
        checkedArtifact(sound, "sound", () =>
          verifySound(makeSound(planned.sound, planned.soundSeconds), planned.sound, planned.soundSeconds),
        ),
      ),
    );
  if (motion)
    workers.push(
      run(motion, () => {
        checkedRules(JSON.stringify(behavior(c)));
        return checkedArtifact(motion, "motion", () => inspectMotion(motionFile(planned), planned));
      }),
    );
  await Promise.allSettled(workers);
  signal.throwIfAborted();
  if (t.steps.some((step) => step.state === "failed" && step !== image))
    throw Error("A required asset failed. The last working draft is unchanged.");
  if (t.conceptReady && !recovered) await checkpoint?.();
  if (code)
    await run(code, async () => {
      const rules = behavior(c);
      if (available.has("GIFTZ")) {
        try {
          // A compact chat model can echo a schema instead of selecting one
          // value per key. Supply scalar choices and only the needed gesture.
          const wantsClip =
            !rules.onClick &&
            !request.scope.length &&
            !intent.requirements.some((r) => r.negative && ["onClick", "motion"].includes(r.key)) &&
            /\b(?:click|tap|touch)(?:s|ed|ing)?\b/i.test(t.text) &&
            /\b(?:move|motion|animate|react|bounce|leap|celebrate|groove)\b/i.test(t.text);
          const clip = wantsClip ? "For onClick choose jump or dance. " : "";
          const suggestion = await reason(
            "GIFTZ",
            `Compile this pet request to a flat JSON controller. Request: ${t.text}
Constraints: ${dispatch(intent, "GIFTZ")}. Output one JSON object only. Use one string per key. No arrays or functions. For motion choose fly, walk, run, jump, dance, idle or sleep. For studioEffect choose fire, lightning, magic, water or none. For sound choose roar, deep, fire, magic, wings or none. For follow choose yes or no. ${clip}Preserve these required values: ${JSON.stringify(rules)}`,
            signal,
          );
          // Extract the controller only. Model descriptions, names and extra
          // fields never get copied into the pet or interpreted as instructions.
          const patch: Record<string, string> = {};
          for (const k of [...Object.keys(actions), "speed"]) {
            const raw = suggestion[k];
            if (typeof raw !== "string" && typeof raw !== "number") continue;
            const v = String(raw).trim().toLowerCase();
            const requestedClip = k === "onClick" && wantsClip && (v === "jump" || v === "dance");
            if (rules[k] === v || requestedClip) patch[k] = v;
          }
          if (!Object.keys(patch).length) throw Error("No compatible generated rule");
          Object.assign(c, checkedRules(JSON.stringify(patch)));
          if (patch.onClick && !planned.onClick) {
            planned.onClick = patch.onClick;
            intent.requirements.push({
              key: "onClick",
              engine: "GIFTZ",
              source: t.id,
              label: "Click reaction",
              expected: patch.onClick,
              state: "REQUIRED",
            });
          }
          code.detail = "Local code model · " + JSON.stringify(patch);
        } catch (err) {
          signal.throwIfAborted();
          code.detail = String(err) + ". Using the built-in rule compiler.";
        }
      } else code.detail = "Built-in rule compiler";
      checkedRules(JSON.stringify(behavior(c)));
    });
  if (rig) await run(rig, () => checkedArtifact(rig, "rig", () => inspectRig(riggedGltf({ ...planned }), planned)));
  await run(final, async () => {
    if (imported) {
      c.source = "Imported";
      for (const key of Object.keys(c)) if (key.startsWith("frame_") || key === "frames") delete c[key];
      const uri = p.images[imported];
      if (uri?.startsWith("data:image/")) {
        const pic = new Image();
        pic.src = uri;
        await pic.decode();
        c.pixelWidth = String(pic.naturalWidth);
        c.pixelHeight = String(pic.naturalHeight);
      }
    }
    if (!pet.name.trim() || !pet.appearance.trim() || (imageKey && !p.images[imageKey]))
      throw Error("Incomplete companion.");
    const s = snapshot(pet, imageKey, concept);
    if (imported) {
      for (const k of Object.keys(planned)) if (k.startsWith("frame_") || k === "frames") delete planned[k];
      for (const k of ["source", "pixelWidth", "pixelHeight"]) if (c[k]) planned[k] = c[k];
    }
    const approvedImage = base?.imageKey;
    const preserved = guide
      ? imageKey === approvedImage && !!p.images[t.attachment!]
      : imageKey === (t.attachment || approvedImage);
    if (intent.reference)
      proof.reference = guide
        ? "Source retained separately. Guided variation requires review."
        : "Original artwork retained in this project.";
    const candidate = profile(p, row, s);
    await verifyDraft(intent, candidate, planned, proof, preserved, base ? input : undefined);
    s.config = candidate.config;
    signal.throwIfAborted();
    if (image?.state === "failed") {
      const r = intent.requirements.find((r) => r.key === "concept")!;
      r.state = "FAILED";
      r.evidence = image.detail;
    }
    s.intent = structuredClone(intent);
    const files = (s.files = { ...base?.files });
    const record = (key: string, step: Step | undefined) => {
      if (step?.state === "done")
        files[key] = { engine: step.engine, task: step.id, input: t.id, version: p.versions.length + 1 };
    };
    record("concept.png", image);
    if (recovered) {
      const original = p.turns.find((turn) => turn.steps.some((step) => step.id === recovered));
      files["concept.png"] = {
        engine: "LAXII",
        task: recovered,
        input: original?.id || t.id,
        version: p.versions.length + 1,
      };
    }
    record("motion.json", motion);
    if (!motion && changed("onClick")) record("motion.json", code);
    record("companion.obj", model);
    record("companion.gltf", rig);
    record("reaction.wav", sound);
    record("behavior.json", code);
    files["companion.json"] = { engine: "RIISHE", task: final.id, input: t.id, version: p.versions.length + 1 };
    if (t.attachment)
      files["reference"] = { engine: "Import", task: planning.id, input: t.id, version: p.versions.length + 1 };
    if (c.mesh !== "yes") delete files["companion.obj"];
    if (c.rig !== "yes") delete files["companion.gltf"];
    if (c.sound === "none") delete files["reaction.wav"];
    p.cursor = p.versions.push(s) - 1;
    t.result = p.cursor;
    t.retry = t.steps.some((x) => x.state === "failed");
    t.conceptReady = undefined;
    t.note = [
      request.freedom && typeof hints.plan === "string" ? "Suggestion · " + hints.plan.slice(0, 250) : "",
      blocked(intent)
        ? "Some requirements failed. The saved version is unchanged."
        : pet.name + " is ready for review.",
      c.danceOnBeat === "yes" ? "Choose a local track in the preview or desktop menu to dance to its beat." : "",
      c.perch === "edge" ? "The desktop pet sits along the bottom of the work area." : "",
      c.trigger === "head"
        ? imageKey
          ? "Use vector artwork for head targeting, or press Test."
          : "Click the head to test its reaction."
        : "",
      !available.has("LAXII") && wantsConcept && !recovered
        ? "Image generation is unavailable in the current routing mode. No concept was generated."
        : "",
      /arbitrary code|run (?:a )?(?:script|command)/i.test(t.text) ? "Only validated pet rules can run." : "",
      t.retry ? "Some assets failed. Inspect the tasks or retry." : "",
    ]
      .filter(Boolean)
      .join(" ");
  });
}
