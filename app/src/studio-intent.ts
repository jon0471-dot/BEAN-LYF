import { petArt } from "./pet-art";
import type { PetProfile } from "./pet-types";
import type { Engine } from "./studio-plan";

export const statuses = [
  "REQUIRED",
  "IN PROGRESS",
  "COMPLETED",
  "FAILED",
  "NEEDS USER INPUT",
  "NOT SUPPORTED",
] as const;
export type Requirement = {
  key: string;
  engine: Engine;
  label: string;
  expected: string;
  state: (typeof statuses)[number];
  evidence?: string;
  negative?: boolean;
  source: string;
};
export type Intent = {
  original: string;
  turn: string;
  base: number;
  freedom: boolean;
  requirements: Requirement[];
  reference?: string;
  referenceNotes?: string;
  candidateNotes?: string;
  correction?: number;
  reviewed?: boolean;
};
const subjects: Record<string, string> = {
  fox: "Fox",
  dragon: "Dragon",
  robot: "Robot",
  mech: "Robot",
  android: "Robot",
  bot: "Robot",
  cat: "Cat",
  kitten: "Cat",
  rabbit: "Rabbit",
  bunny: "Rabbit",
  bear: "Bear",
  creature: "Creature",
  alien: "Alien",
  monster: "Monster",
  human: "Human",
  person: "Human",
  animal: "Animal",
};
const subjectWord = new RegExp(
  "\\b(" + Object.keys(subjects).join("|") + ")\\b(?![- ](?:like|tail|ears?|eyes?|pattern|costume|wings?)\\b)",
  "gi",
);
const exclusions: Record<string, [string, string]> = {
  scarf: ["clothing", "Scarf"],
  dress: ["clothing", "Dress"],
  hoodie: ["clothing", "Hoodie"],
  crown: ["accessory", "Crown"],
  glasses: ["accessory", "Glasses"],
  headphones: ["accessory", "Headphones"],
  bow: ["accessory", "Bow"],
  walk: ["motion", "walk"],
  walking: ["motion", "walk"],
  jump: ["motion", "jump"],
  jumping: ["motion", "jump"],
  running: ["motion", "run"],
  run: ["motion", "run"],
  fire: ["studioEffect", "fire"],
  flames: ["studioEffect", "fire"],
  lightning: ["studioEffect", "lightning"],
  water: ["studioEffect", "water"],
  magic: ["studioEffect", "magic"],
  roar: ["sound", "roar"],
  fly: ["motion", "fly"],
  flying: ["motion", "fly"],
  dance: ["motion", "dance"],
  dancing: ["motion", "dance"],
  stars: ["bodyMarkings", "Stars"],
  galaxy: ["tailPattern", "Galaxy"],
};
const categories: Record<string, string> = {
  accessories: "accessory",
  accessory: "accessory",
  clothes: "clothing",
  clothing: "clothing",
  hat: "accessory",
  sound: "sound",
  sounds: "sound",
  audio: "sound",
  noise: "sound",
  sfx: "sound",
  music: "danceOnBeat",
  effects: "studioEffect",
  wings: "wings",
  horns: "horns",
  tail: "tail",
  animation: "motion",
  animations: "motion",
  movement: "motion",
  "3d": "mesh",
  mesh: "mesh",
  rig: "rig",
  skeleton: "rig",
  rigging: "rig",
  glow: "effect",
  sparkles: "effect",
};
export type Rule = { key: string; value: string; term: string };

// Match protected fields before interpreting colors, subjects or effects.
// "Keep the blue scarf" is a constraint, not a request to add a scarf.
const features: [RegExp, string[]][] = [
  [/\b(?:eyes?|irises)\b/i, ["eyeColor", "eyes"]],
  [/\b(?:body colou?r|skin|fur|scales?)\b/i, ["skin"]],
  [/\b(?:size|height)\b/i, ["height"]],
  [/\b(?:tail)\b/i, ["tail", "tailPattern", "tailColor", "suppressTail"]],
  [/\b(?:stars?|markings?)\b/i, ["bodyMarkings", "markingColor"]],
  [/\b(?:scarf|dress|hoodie|clothing|outfit)\b/i, ["clothing", "accent"]],
  [/\b(?:accessor(?:y|ies)|glasses|crown|headphones|bow)\b/i, ["accessory"]],
  [/\b(?:sound|sfx|audio|roar)\b/i, ["sound", "soundSeconds"]],
  [/\b(?:motion|animation|movement)\b/i, ["motion", "animation", "speed"]],
  [/\b(?:speed|tempo)\b/i, ["speed"]],
  [/\b(?:name)\b/i, ["name"]],
  [/\bpersonality\b/i, ["personality"]],
  [/\b(?:species|identity|subject)\b/i, ["subject", "species"]],
  [/\b(?:body|build|proportions?)\b/i, ["skin", "height", "body", "proportion"]],
  [/\b(?:wings?|horns?|ears?|hair)\b/i, []],
];
function fieldsIn(phrase: string) {
  const fields = new Set<string>();
  for (const [pattern, keys] of features) {
    const hit = phrase.match(pattern);
    if (!hit) continue;
    if (keys.length) for (const key of keys) fields.add(key);
    else
      for (const part of phrase.toLowerCase().match(/\b(?:wings?|horns?|ears?|hair)\b/g) || [])
        fields.add(part === "hair" ? part : part.replace(/s?$/, "s"));
  }
  if (!fields.size && /\b(?:colou?rs?|palette)\b/i.test(phrase))
    for (const key of ["skin", "eyeColor", "hairColor", "accent", "markingColor"]) fields.add(key);
  return [...fields];
}
const numberWords: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
};
export function instructions(text: string) {
  const banned: Rule[] = [];
  const locked = new Set<string>();
  const unresolved: string[] = [];
  const normalized = text
    .replace(/’/g, "'")
    .replace(/\b(one|two|three|four|five|six|seven|eight|nine|ten)(?=[ -]seconds?\b)/gi, (w) =>
      String(numberWords[w.toLowerCase()]),
    )
    .replace(
      /\b(?:do not|don't|never|without)\s+(?:chang(?:e|ing)|alter(?:ing)?|touch(?:ing)?|modify(?:ing)?|replac(?:e|ing))\s+([^,;.!?\n]+?)((?=\s+(?:but|except|then|and (?:add|give|make|change|use|set|replace|turn))\b|[,;.!?\n]|$))/gi,
      (_, phrase: string) => {
        const keys = fieldsIn(phrase);
        if (!keys.length) unresolved.push("Preserve " + phrase);
        for (const key of keys) locked.add(key);
        return "";
      },
    )
    .replace(
      /\b(?:keep|preserve|leave)\s+([^,;.!?\n]+?)(?:\s+(?:unchanged|untouched|as is|the same|intact))?(?=\s+(?:but|except|then|and (?:add|give|make|change|use|set|replace|turn|only))\b|[,;.!?\n]|$)/gi,
      (whole, phrase: string) => {
        if (/^(?:everything else|the rest|all else)$/i.test(phrase)) return "";
        const keys = fieldsIn(phrase);
        if (!keys.length) return whole;
        for (const key of keys) locked.add(key);
        return "";
      },
    )
    .replace(/\b(no|without|exclude|avoid|remove)\s+([^.;!\n]+?,[^.;!\n]*?\bor\b[^.;!\n,]*)/gi, (part) =>
      part.replace(/,\s*(?!no\b)/gi, " or "),
    );
  const withoutExclusions = normalized.replace(
    /\b(?:no longer|no|never|not|without|avoid|exclude|do not|don't|remove|disable|stop|omit)\s+([^,;.!?\n]+?)(?=\s+(?:but|instead|with|except|then|and (?:add|give|make|change|create|keep|use|show|let|set|replace|a |an |the |it ))\b|[,;.!?\n]|$)/gi,
    (whole, phrase: string) => {
      // Prevent negative mentions from driving the existing positive-only parser.
      if (/^(?:stop|disable) (?:following|dancing)|^remove.*(?:deeper|replace|create)/i.test(whole)) return whole;
      if (/^(?:not|don't|do not) (?:change|alter|touch|modify)/i.test(whole)) return "";
      const lower = phrase.toLowerCase();
      for (const part of lower.split(/\s+(?:and|or|nor)\s+(?:no\s+)?/).filter(Boolean)) {
        const start = banned.length;
        if (!/scarf|dress|hoodie|crown|accessor|stars?|hair|tail|glasses|headphone|bow/.test(part)) {
          for (const [key, value] of Object.entries(paints(part))) banned.push({ key, value, term: part.trim() });
        }
        for (const term of part.match(/[a-z0-9]+/g) || []) {
          if (Object.hasOwn(exclusions, term)) {
            const [key, value] = exclusions[term];
            banned.push({ key, value, term });
          } else if (Object.hasOwn(categories, term)) banned.push({ key: categories[term], value: "*", term });
          else if (Object.hasOwn(subjects, term)) banned.push({ key: "subject", value: subjects[term], term });
        }
        if (banned.length === start) banned.push({ key: "unresolved", value: part.trim(), term: part.trim() });
      }
      return "";
    },
  );
  // Quoted names and color words used as names are not design instructions.
  let name: string | undefined;
  const cleaned = withoutExclusions.replace(
    /\b(named|call (?:it|him|her)|rename (?:it )?to|name to)\s+(?:["“]([^"”\n]{1,40})["”]|'([^'\n]{1,40})'|([\p{L}\p{N}_-]{1,40}))/iu,
    (_, prefix: string, quoted: string, single: string, word: string) => {
      name = quoted || single || word;
      return prefix;
    },
  );
  const freedom =
    /\b(surprise me|add your own ideas|creative freedom|use your imagination|you decide|your choice)\b/i.test(
      cleaned,
    );
  const found = [...new Set([...cleaned.matchAll(subjectWord)].map((m) => subjects[m[1].toLowerCase()]))];
  const specific = found.filter((x) => x !== "Animal" && x !== "Creature");
  const exactEyes =
    /\b(?:only (?:(?:change|edit|update|recolou?r) )?(?:the |its |my |his |her )?(?:eyes?|irises|eye colou?r)|(?:eyes?|eye colou?r) only)\b/i.test(
      cleaned,
    );
  const target = cleaned.match(
    /\bonly\s+(?:(?:change|edit|update|adjust|recolou?r|replace)\s+)?(?:(?:the|its|my|his|her)\s+)?([a-z]+(?: colou?r)?)\b/i,
  );
  const scope = exactEyes ? ["eyeColor"] : fieldsIn(target?.[1] || "");
  if (!scope.length) scope.push(...fieldsIn(cleaned.match(/\b([a-z]+(?: colou?r)?) only\b/i)?.[1] || ""));
  return {
    positive: cleaned,
    name,
    locked: [...locked],
    unresolved,
    scope,
    banned,
    freedom,
    subject: specific[0] || found[0],
    conflict: specific.length > 1,
    exactEyes,
  };
}

export function protectedField(
  { scope, locked }: Pick<ReturnType<typeof instructions>, "scope" | "locked">,
  key: string,
) {
  return locked.includes(key) || (scope.length > 0 && !scope.includes(key));
}
const tones: Record<string, string> = {
  "midnight blue": "#191970",
  "midnight-blue": "#191970",
  golden: "#e9b754",
  gold: "#e9b754",
  cyan: "#00e6ff",
  turquoise: "#40e0d0",
  emerald: "#50c878",
  amber: "#ffbf00",
  crimson: "#dc143c",
  coral: "#ff7f50",
  cream: "#fffdd0",
  magenta: "#ff00ff",
  indigo: "#4b0082",
  red: "#e76468",
  orange: "#fc975d",
  yellow: "#ffd969",
  green: "#6cca92",
  mint: "#93ebcb",
  teal: "#319d9d",
  blue: "#518bea",
  navy: "#445483",
  lavender: "#bcabff",
  purple: "#9a79e8",
  violet: "#9b68db",
  pink: "#fb95b9",
  brown: "#995f48",
  black: "#252840",
  white: "#faf6ee",
  silver: "#bfcce0",
  grey: "#999fab",
  gray: "#999fab",
};
const paint = "(#[a-f0-9]{6}|" + Object.keys(tones).join("|") + ")\\b";
function paints(text: string, conflicts: string[] = []) {
  const parts: Record<string, string> = {};
  for (const m of text.toLowerCase().matchAll(new RegExp("(?<![a-z])" + paint, "g"))) {
    const left = text.slice(0, m.index).toLowerCase();
    const right = text.slice(m.index! + m[0].length).toLowerCase();
    const word =
      right.match(
        /^[\s-]+(?:(?:tiny|small|bright|glowing|little|fluffy|pointed)\s+)*(eyes?|irises|stars?|hair|hoodie|scarf|dress|body|fur|scales?|skin|tail)\b/,
      )?.[1] ||
      left.match(
        /\b(eyes?|irises|eye colou?r|stars?|hair|hoodie|scarf|dress|body|fur|scales?|skin|tail)\s+(?:(?:to|are|is|should be|in|a|only)\s+)*$/,
      )?.[1] ||
      "";
    if (
      !word &&
      (/^\s+(?:gloves?|boots?|wings?|horns?|ears?|glasses|headphones|bow|crown|tiara|cape|background|hat|ribbon|necklace|paws?|spots?|stripes?|collar|gem|pattern|lights?|flames?)\b/.test(
        right,
      ) ||
        /\b(?:wings?|horns?|ears?|crown|glasses|headphones|bow|background|paws?)\s+(?:to |are |is )?$/.test(left))
    )
      continue;
    const key = /^eye|iris/.test(word)
      ? "eyeColor"
      : /^star/.test(word)
        ? "markingColor"
        : word === "hair"
          ? "hairColor"
          : /hoodie|scarf|dress/.test(word)
            ? "accent"
            : word === "tail"
              ? "tailColor"
              : "skin";
    const value = tones[m[1]] || m[1];
    if (parts[key] && parts[key] !== value) conflicts.push(key);
    if (!parts[key] || word) parts[key] = value;
  }
  return parts;
}
const empty: Record<string, string> = {
  sound: "none",
  studioEffect: "none",
  motion: "idle",
  danceOnBeat: "no",
  mesh: "no",
  rig: "no",
};
const matches = (value: string | undefined, expected: string) =>
  expected === "*"
    ? !!value && !["no", "none", "None", "idle", "Still"].includes(value)
    : value === expected || (expected === "roar" && value === "deep");

// Shared by the direct editor and the conversational planner. Starter palettes
// are presentation defaults. They may never introduce optional equipment.
export function constrainDesign(
  before: PetProfile,
  candidate: PetProfile,
  text: string,
  fresh = !before.config.species,
) {
  const { positive, banned, subject, scope, locked, freedom } = instructions(text);
  const c = candidate.config,
    prev = before.config,
    colors = paints(positive);
  if (
    subject &&
    (!prev.subject ||
      subject === prev.subject ||
      fresh ||
      /change|turn|transform|replace|instead|make it a/i.test(positive))
  ) {
    c.subject = subject;
    if (subject === "Fox") {
      c.species = "Animal";
      c.ears = "Fox";
      if (prev.subject !== "Fox") c.tail = "Fox";
    }
    if (subject === "Dragon") {
      c.species = "Fantasy";
      c.studioDragon = "yes";
      if (!prev.studioDragon || fresh) {
        c.wings = "Bat";
        c.horns = "Pointed";
      } else {
        if (!/\bwing/i.test(positive)) c.wings = prev.wings;
        if (!/\bhorn/i.test(positive)) c.horns = prev.horns;
      }
    } else delete c.studioDragon;
  }
  if (fresh && !freedom) {
    if (!/headphones|glasses|crown|bow\b/i.test(positive)) c.accessory = "None";
    if (!/scarf|hoodie|dress\b/i.test(positive)) c.clothing = "None";
    if (!/wings?|winged/i.test(positive) && c.subject !== "Dragon") c.wings = "None";
    if (!/horns?|horned/i.test(positive) && c.subject !== "Dragon") c.horns = "None";
    if (!/tail\b/i.test(positive) && c.subject !== "Fox") c.tail = "None";
    if (!/bouncy|bounce|sway|float/i.test(positive)) c.animation = "Still";
    if (!/hair|waves|twintails/i.test(positive)) c.hair = "None";
  }
  if (!fresh && !freedom) {
    if (!colors.skin && prev.skin) c.skin = prev.skin;
    if (!colors.eyeColor && prev.eyeColor) c.eyeColor = prev.eyeColor;
    if (!colors.accent) candidate.accent = before.accent;
  }
  if (/(?:galaxy|nebula)[\s\S]{0,35}\btail\b|\btail\b[^,.]{0,35}(?:galaxy|nebula)/i.test(positive))
    c.tailPattern = "Galaxy";
  if (/\bstars?\b/i.test(positive) && (c.subject === "Fox" || colors.markingColor)) {
    c.bodyMarkings = "Stars";
    c.effect = prev.effect || "None";
  }
  if (
    /\bsmall\b|\btiny\b/i.test(positive) &&
    /\b(?:tiny|small) (?:golden? )?(?:stars?|eyes|ears)\b/i.test(positive) &&
    !/\b(?:small|tiny) [^,]{0,35}(?:fox|dragon|body|robot)\b/i.test(positive)
  ) {
    if (prev.height) c.height = prev.height;
    else delete c.height;
  }
  if (colors.hairColor && c.hair === "None") c.hair = "Crop";
  if (c.motion && c.motion !== "idle") delete c.staticRig;
  for (const [k, v] of Object.entries(colors)) {
    if (k === "accent") candidate.accent = v;
    else c[k] = v;
  }
  for (const { key, value } of banned) {
    if (key === "subject" || key === "unresolved" || value.startsWith("#")) continue;
    if (matches(c[key], value)) {
      if (key === "mesh" || key === "rig") {
        delete c[key];
        delete c.rig;
      } else c[key] = empty[key] || "None";
    }
    if (key === "sound" && c.sound === "none") delete c.soundSeconds;
    if (key === "tail" && c.studioDragon === "yes") c.suppressTail = "yes";
    if (key === "motion" && value !== "*") {
      if (c.onClick === value) c.onClick = "none";
      if (value === "dance" && c.danceOnBeat === "yes") c.danceOnBeat = "no";
    }
    if (key === "motion" && value === "*") {
      c.animation = "Still";
      c.onClick = "none";
      c.danceOnBeat = "no";
      c.staticRig = "yes";
      c.follow = "no";
    }
    if (key === "accessory" && value === "*") c.clothing = "None";
    if (key === "studioEffect" && value === "*") c.effect = "None";
    if (key === "bodyMarkings" && c.effect === "Stars") c.effect = "None";
  }
  if (!fresh) {
    const preserve = (key: string) => protectedField({ scope, locked }, key);
    for (const key of new Set([...Object.keys(prev), ...Object.keys(c)])) {
      if (!preserve(key)) continue;
      if (Object.hasOwn(prev, key)) c[key] = prev[key];
      else delete c[key];
    }
    for (const key of ["name", "personality", "appearance", "accent"] as const)
      if (preserve(key)) candidate[key] = before[key];
  }
  return candidate;
}

const controlKeys = ["onClick", "follow", "trigger", "perch", "danceOnBeat"];
const motionKeys = ["motion", "speed", "studioEffect", "animation", "effect"];
const visuals = [
  "subject",
  "skin",
  "height",
  "proportion",
  "eyeColor",
  "hair",
  "hairColor",
  "accessory",
  "clothing",
  "tail",
  "wings",
  "horns",
  "ears",
  "head",
  "body",
  "eyes",
  "tailPattern",
  "bodyMarkings",
  "markingColor",
  "tailColor",
];
function owner(key: string): Engine {
  return controlKeys.includes(key)
    ? "GIFTZ"
    : motionKeys.includes(key)
      ? "JAZMII"
      : ["mesh", "rig"].includes(key)
        ? "NIIKI"
        : ["sound", "soundSeconds"].includes(key)
          ? "GANGZII"
          : visuals.includes(key)
            ? "LAXII"
            : "RIISHE";
}
const names: Record<string, string> = {
  skin: "Body color",
  height: "Body size",
  eyeColor: "Eyes",
  bodyMarkings: "Body decoration",
  markingColor: "Decoration color",
  tailPattern: "Tail pattern",
  studioEffect: "Action",
  danceOnBeat: "Dance to music",
  soundSeconds: "Sound length (s)",
  mesh: "3D model",
  rig: "Skeleton",
  onClick: "Click reaction",
};
// Independent expectations for statements that the built-in renderers can
// check. Never learn the requested value from an engine's returned candidate.
export function expectedFields(positive: string, conflicts: string[] = []) {
  const values = paints(positive, conflicts);
  const add = (key: string, value: string) => {
    if (values[key] && values[key] !== value) conflicts.push(key);
    values[key] = value;
  };
  for (const [term, [key, value]] of Object.entries(exclusions)) {
    if (!["clothing", "accessory"].includes(key)) continue;
    if (new RegExp("\\b" + term + "\\b", "i").test(positive)) add(key, value);
  }
  if (
    /\b(?:tiny|small|mini|short)\b(?!\s+(?:(?:golden?|cyan|blue)\s+)?(?:stars?|eyes?|ears?|wings?|horns?|tail)\b)/i.test(
      positive,
    )
  )
    add("height", "76");
  if (/\b(?:large|giant|tall)\b(?!\s+(?:head|ears?|eyes?|wings?|horns?|tail)\b)/i.test(positive))
    add("height", "100");
  if (/\b(?:big|large|oversized) head\b/i.test(positive)) add("proportion", "112");
  if (/(?:galaxy|nebula)[^,.]{0,35}\btail\b|\btail\b[^,.]{0,35}(?:galaxy|nebula)/i.test(positive))
    add("tailPattern", "Galaxy");
  if (/\bstars?\b/i.test(positive) && (values.markingColor || /body|fur|fox/i.test(positive)))
    add("bodyMarkings", "Stars");
  if (/\b(?:3d|mesh|obj|rig|rigged|rigging|skeleton|skeletal|bones?|gltf)\b/i.test(positive)) add("mesh", "yes");
  if (/\b(?:rig|rigged|rigging|skeleton|skeletal|bones?|gltf)\b/i.test(positive)) add("rig", "yes");
  if (/\broars?\b/i.test(positive)) add("sound", /\bdeep(?:er)?\b/i.test(positive) ? "deep" : "roar");
  if (/\b(?:footsteps|walking sound)\b/i.test(positive)) add("sound", "steps");
  if (/\b(?:laughs?|giggle)\b/i.test(positive)) add("sound", "laugh");
  if (/\b(?:silent|mute)\b/i.test(positive)) add("sound", "none");
  for (const [pattern, type] of [
    [/\bbreathing sound\b/i, "breath"],
    [/\blanding sound\b/i, "landing"],
    [/\bwing\w* sound\b/i, "wings"],
    [/\bfire (?:sound|sfx)\b/i, "fire"],
    [/\bmagic (?:sound|sfx)\b/i, "magic"],
  ] as const)
    if (pattern.test(positive)) add("sound", type);
  const duration = positive.match(/\b(\d+(?:\.\d+)?)\s*[- ]?(seconds?|secs?|s|ms|milliseconds?)\b/i);
  if (duration) add("soundSeconds", String(+duration[1] / (/^m/i.test(duration[2]) ? 1000 : 1)));
  const gesture = /\b(?:click|tap|touch)(?:s|ed|ing)?\b/i.test(positive);
  const beat = /\b(?:music|beats?|songs?|track)\b/i.test(positive);
  if (/\b(?:fly|flies|flying|flight)\b/i.test(positive)) add("motion", "fly");
  if (/\bwalk(?:s|ing)?\b(?! sound)/i.test(positive)) add("motion", "walk");
  if (/\brun(?:s|ning)?\b/i.test(positive)) add("motion", "run");
  if (/\bsleep(?:s|ing)?\b/i.test(positive)) add("motion", "sleep");
  if (/\bjump(?:s|ing)?\b/i.test(positive)) add(gesture ? "onClick" : "motion", "jump");
  if (/\bdanc(?:e|es|ing)\b/i.test(positive) && !/\b(?:stop|disable) dancing/i.test(positive))
    add(beat ? "danceOnBeat" : gesture ? "onClick" : "motion", beat ? "yes" : "dance");
  if (/\bfollow(?:s|ing)?\b.*(?:cursor|mouse|pointer)/i.test(positive))
    add("follow", /\bstop following/i.test(positive) ? "no" : "yes");
  if (gesture && /\bhead\b/i.test(positive)) add("trigger", "head");
  return values;
}
export function missingInput(text: string, prior?: PetProfile, attached = false): string {
  const { positive, conflict, subject, freedom, exactEyes, banned, scope, locked } = instructions(text);
  if (conflict) return "Which single subject should I use?";
  if (subject && banned.some((r) => r.key === "subject" && r.value === subject))
    return "This subject is both requested and excluded. Which subject should I use?";
  const conflicts: string[] = [];
  const fields = expectedFields(positive, conflicts);
  for (const [key, value] of Object.entries(fields)) {
    if (banned.some((r) => r.key === key && matches(value, r.value))) conflicts.push(key);
    if (
      prior &&
      protectedField({ scope, locked }, key) &&
      (key === "accent" ? prior.accent : prior.config[key]) !== value
    )
      conflicts.push(key);
  }
  if (conflicts.length)
    return "Conflicting instructions for " + (names[conflicts[0]] || conflicts[0]) + ". Which value should I use?";
  if (
    prior &&
    subject &&
    prior.config.subject &&
    subject !== prior.config.subject &&
    !/\b(?:change (?:it|the species|the subject)|turn|transform|replace|instead|make it a|convert)\b/i.test(
      positive,
    )
  )
    return "Should I replace " + prior.config.subject + " with " + subject + " or keep the current subject?";
  if (
    !freedom &&
    /^(?:(?:please |can you )?(?:make (?:it|this|that|my pet) (?:look )?better|improve (?:it|this|that)|fix (?:it|this)|enhance (?:it|this)|try again|redo (?:it|this)|change (?:it|this)))[.!? ]*$/i.test(
      positive.trim().replace(/\s+(?:a (?:little|bit)|slightly|please|for me|somewhat)[.!? ]*$/i, ""),
    )
  )
    return "Which detail should change, and what should it become?";
  if (exactEyes && !fields.eyeColor) return "Which eye color should I use?";
  if (
    !attached &&
    !prior?.image &&
    /\b(exactly (?:this|like this)|this reference|attached (?:image|file|photo))\b/i.test(positive)
  )
    return "Attach the reference image so I can preserve it.";
  return "";
}
export function unknownSubject(text: string, before?: PetProfile, attached = false) {
  const { subject, positive, freedom } = instructions(text);
  const transformation =
    /\b(?:(?:transform|turn|convert)\s+(?:it|this|the subject|my pet)\s+into\s+|(?:replace|swap)\s+(?:it|this|the subject|my pet)\s+with\s+|make (?:it|this) )(?:a|an)\s+/i.test(
      positive,
    );
  if (
    (!before || transformation) &&
    !attached &&
    !subject &&
    !freedom &&
    !(transformation && /\b(?:model|mesh|rig|skeleton|portrait|concept|image)\b/i.test(positive))
  )
    return (
      "I cannot verify a matching subject for “" +
      positive.trim().slice(0, 100) +
      "”. Name a supported subject or attach the exact artwork."
    );
  return "";
}
export function issue(
  text: string,
  turn: string,
  base: number,
  label: string,
  state: Requirement["state"],
  engine: Engine = "RIISHE",
): Intent {
  return {
    original: text,
    turn,
    base,
    freedom: false,
    requirements: [{ key: "request", engine, source: turn, label: text, expected: text, state, evidence: label }],
  };
}
// Keep the full wording of any clause outside the supported vocabulary.
// The user sees these alongside the draft, even when other parts passed.
const understood = new Set(
  (
    "a an the with and or my his its her their it i to for on that this of when me as in across is are be body eyes eye " +
    "create make give add give change set edit update only please use selected artwork apply manual settings " +
    "skin scales fur hair hoodie scarf dress crown headphones glasses bow small tiny short mini tall giant large " +
    "cosmic stars star galaxy nebula patterned pattern tail color colour named call rename " +
    "dragon fox creature robot bot bear cat kitten rabbit bunny animal human alien monster android person " +
    "3d mesh obj model skeleton rig rigged rigging bones gltf " +
    "walk walks walking fly flies flight flying run runs running jump jumps jumping dance dances dancing sleep sleeps sleeping " +
    "follow following mouse cursor pointer click tap touch head faster slower " +
    "roar roars deep sound silent mute footsteps laugh play seconds second s sec secs ms milliseconds " +
    "vector surprise your own ideas creative freedom"
  ).split(" "),
);
function unverifiedClauses(positive: string) {
  return positive
    .split(/[,;!?\n]|\.(?!\d)/)
    .map((s) => s.trim())
    .filter((part) => {
      const words =
        part
          .toLowerCase()
          .replace(/\b(?:named|call (?:it|him|her)|rename (?:it )?to)\s+["']?[\p{L}\p{N}_-]+/gu, "")
          .replace(new RegExp("(?<![a-z])" + paint, "g"), " ")
          .replace(/\b\d+(?:\.\d+)?(?=[ -]?(?:seconds?|secs?|s|ms|milliseconds?)\b)/g, "")
          .match(/[\p{L}\p{N}]+/gu) || [];
      return words.some((w) => !understood.has(w));
    });
}
export function specify(
  before: PetProfile,
  after: PetProfile,
  text: string,
  turn: string,
  base: number,
  prior?: Intent,
  reference?: string,
  guided = false,
): Intent {
  const { banned, freedom, subject, positive, locked, unresolved, name } = instructions(text);
  const c = after.config,
    prev = before.config;
  const requirements: Requirement[] = [];
  const put = (
    key: string,
    expected: string,
    label = names[key] || key[0].toUpperCase() + key.slice(1),
    engine: Engine = owner(key),
    negative = false,
  ) => {
    const item: Requirement = { key, expected, label, source: turn, state: "REQUIRED", engine, negative };
    requirements.push(item);
    return item;
  };
  const unsupported = (key: string, label: string, reason: string, engine: Engine) => {
    const r = put(key, label, label, engine);
    r.state = "NOT SUPPORTED";
    r.evidence = reason;
  };
  const expected = expectedFields(positive);
  if (subject || c.subject) put("subject", subject || c.subject, "Subject");
  for (const [key, value] of Object.entries(expected)) {
    if (key === "accent") put(key, value, "Clothing color", "LAXII");
    else put(key, value);
  }
  for (const key of locked) {
    const value =
      key === "accent"
        ? before.accent
        : key === "name"
          ? before.name
          : key === "personality"
            ? before.personality
            : prev[key];
    if (value !== undefined && !expected[key]) put(key, value, "Keep " + (names[key] || key));
  }
  for (const key of [...visuals, ...motionKeys, ...controlKeys, "sound", "soundSeconds", "mesh", "rig"]) {
    if (
      requirements.some((r) => r.key === key) ||
      !c[key] ||
      banned.some((x) => x.key === key && !matches(c[key], x.value))
    )
      continue;
    if (c[key] === prev[key]) continue;
    if (
      base < 0 &&
      (["None", "Still", "no"].includes(c[key]) ||
        ["skin", "eyeColor", "hairColor", "markingColor"].includes(key) ||
        (["head", "body", "eyes"].includes(key) && !/anime|big head|plump|slender/i.test(positive)))
    )
      continue;
    put(key, c[key]);
  }
  if (after.personality !== before.personality || /friendly/i.test(positive)) put("personality", after.personality);
  if (name) put("name", name);
  for (const r of banned) {
    const req = put(r.key, r.value, "Exclude " + r.term, owner(r.key), true);
    if (r.key === "unresolved") {
      req.state = "NEEDS USER INPUT";
      req.evidence = "Confirm this exclusion in the preview.";
    }
  }
  const applies = (r: Requirement) =>
    !requirements.some(
      (x) =>
        x.key === r.key &&
        (!r.negative ||
          (x.negative && x.expected === r.expected) ||
          (!x.negative && matches(x.expected, r.expected))),
    );
  for (const old of prior?.requirements || []) {
    if (
      ["reference", "concept", "review", "delta"].includes(old.key) ||
      (!["detail", "unresolved"].includes(old.key) && !applies(old))
    )
      continue;
    if (
      !old.negative &&
      ((old.key === "rig" && c.rig !== "yes") ||
        (old.key === "mesh" && c.mesh !== "yes") ||
        (old.key === "soundSeconds" && !c.soundSeconds) ||
        (old.key === "accent" && c.clothing === "None") ||
        (old.key === "markingColor" && c.bodyMarkings === "None") ||
        (text === "Apply manual settings" &&
          !c[old.key] &&
          [...controlKeys, ...motionKeys, "sound"].includes(old.key)))
    )
      continue;
    requirements.push({ ...old });
  }
  if (reference || prior?.reference)
    put(
      "reference",
      reference || prior!.reference!,
      guided ? "Use selected pixels once" : "Preserve reference artwork",
      "LAXII",
    );
  if (c.studioDragon === "yes" && c.wings === "None" && c.motion === "fly")
    put("review", "wingless flight", "Confirm the wingless flight animation", "JAZMII");
  if (
    c.mesh === "yes" &&
    (!["Dragon", "Creature"].includes(c.subject || (c.studioDragon === "yes" ? "Dragon" : c.species)) ||
      (c.accessory !== "None" && !!c.accessory) ||
      (c.clothing !== "None" && !!c.clothing) ||
      c.height ||
      (reference && !guided) ||
      before.image ||
      (c.studioDragon === "yes" && (c.wings === "None" || c.horns === "None" || c.suppressTail === "yes")))
  )
    unsupported(
      "meshIdentity",
      "Preserve the design in 3D",
      "No matching 3D template for this appearance. No substitute mesh was built.",
      "NIIKI",
    );
  if (
    c.tailColor ||
    (c.tailPattern && c.tailPattern !== "None" && c.subject !== "Fox") ||
    (c.bodyMarkings === "Stars" && c.subject !== "Fox")
  )
    unsupported(
      "customSurface",
      "Custom surface",
      "The selected artwork cannot render these surface details.",
      "LAXII",
    );
  if (
    c.studioDragon === "yes" &&
    ((c.clothing !== "None" && !!c.clothing) || (c.accessory !== "None" && !!c.accessory))
  )
    unsupported(
      "equipment",
      "Dragon clothing or accessories",
      "The dragon template has no attachment for this item.",
      "LAXII",
    );
  if (
    /\b(?:meow|bark|purr|chirp|squeak|howl|whistle|hiss|trumpet|sing|growl|chime|beep|screech)\w*\b/i.test(positive)
  )
    unsupported("unavailableSound", positive, "This sound has no matching synthesizer.", "GANGZII");
  if (
    /\b(?:swim|teleport|backflip|somersault|cartwheel|climb|crawl|hover in place|wave (?:its|a|the) paw)\w*\b/i.test(
      positive,
    )
  )
    unsupported("unavailableMotion", positive, "This action has no matching playback controller.", "JAZMII");
  if (
    expected.soundSeconds &&
    (!c.sound || c.sound === "none" || +expected.soundSeconds < 0.2 || +expected.soundSeconds > 5)
  )
    unsupported(
      "duration",
      expected.soundSeconds + " s",
      "A supported effect can last 0.2 to 5 seconds.",
      "GANGZII",
    );
  if (
    /\b(?:watercolor|watercolour|photorealistic|velvet|metallic|ceramic|leather|pixel art|realistic|wooden|glass|oil painting|silk|bronze|marble|chrome|striped|polka dots?|[0-9]+\s*(?:cm|mm|px|inches))\b/i.test(
      positive,
    )
  )
    put("surface", positive, "Style, material or dimensions", "LAXII");
  if (
    !reference &&
    !before.image &&
    /\b(?:hat|cape|backpack|saddle|armor|armour|(?:two|three|four|multiple|[2-9]) tails|(?:three|four|[3-9]) eyes|(?:three|four|five|six|[3-9]) [^,.]*?wings|tiara|necklace|collar|ribbon)s?\b/i.test(
      positive,
    )
  )
    unsupported(
      "unsupportedPart",
      positive,
      "This anatomical detail or item is unavailable in the vector renderer. Attach artwork that includes it.",
      "LAXII",
    );
  for (const clause of [...unresolved, ...unverifiedClauses(positive)]) {
    const engine = /sound|audio|voice|roar/i.test(clause)
      ? "GANGZII"
      : /click|when|follow/i.test(clause)
        ? "GIFTZ"
        : /motion|mov|animat/i.test(clause)
          ? "JAZMII"
          : "LAXII";
    if (!requirements.some((r) => r.key === "detail" && r.expected === clause))
      put("detail", clause, "Confirm “" + clause + "”", engine);
  }
  if (!requirements.length) put("review", positive, "Confirm all details in the original instruction");
  if (base >= 0) put("delta", "unchanged", "Preserve unrelated settings and assets", "RIISHE");
  return {
    original: text,
    turn,
    base,
    freedom,
    requirements,
    reference: reference || prior?.reference,
    referenceNotes: prior?.referenceNotes,
  };
}
export const blocked = (spec?: Intent) =>
  spec?.requirements.some((r) => r.state === "FAILED" || r.state === "NOT SUPPORTED");
export function dispatch(spec: Intent, engine: Engine) {
  return spec.requirements
    .filter(
      (r) =>
        r.engine === engine ||
        r.key === "subject" ||
        (engine === "NIIKI" && (visuals.includes(r.key) || motionKeys.includes(r.key))) ||
        (engine === "GIFTZ" && (motionKeys.includes(r.key) || r.key === "sound")),
    )
    .map((r) => `${r.label} ${r.expected}`)
    .join(", ");
}
export function startRequirements(spec: Intent, engine: Engine) {
  for (const r of spec.requirements) if (r.state === "REQUIRED" && r.engine === engine) r.state = "IN PROGRESS";
}
export function assess(spec: Intent, pet: PetProfile, proof: Record<string, string> = {}, referenceMatches = true) {
  const c = pet.config;
  const markup = petArt(pet).toLowerCase();
  for (const r of spec.requirements) {
    if (r.state === "NOT SUPPORTED") continue;
    const key = r.key;
    const actual =
      key === "personality" ? pet.personality : key === "accent" ? pet.accent : key === "name" ? pet.name : c[key];
    let ok = r.negative ? !matches(actual, r.expected) : actual === r.expected;
    let evidence = proof[key] || "";
    let uncertain = false;
    if (key === "reference") ok = referenceMatches;
    else if (["review", "detail", "concept", "surface", "unresolved"].includes(key)) {
      uncertain = true;
      ok = true;
    } else if (
      !r.negative &&
      (["mesh", "rig", "delta"].includes(key) || (["sound", "soundSeconds"].includes(key) && r.expected !== "none"))
    )
      ok = (key === "delta" || ok) && !!evidence;
    else if ((visuals.includes(key) || key === "accent") && pet.image) {
      uncertain = true;
      ok = true;
    } else if (!r.negative && ["skin", "eyeColor", "markingColor", "accent"].includes(key)) {
      ok = ok && markup.includes(r.expected.toLowerCase());
      if (c.subject === "Fox" && (key === "skin" || key === "eyeColor" || key === "markingColor")) {
        const region =
          key === "skin" ? 'class="fox-torso"' : key === "eyeColor" ? 'class="fox-iris"' : 'data-markings="stars"';
        ok =
          ok &&
          markup
            .split(region)[1]
            ?.split(">")[0]
            .includes('fill="' + r.expected.toLowerCase() + '"');
      }
    } else if (key === "subject" && !r.negative) {
      if (r.expected === "Fox") ok = ok && markup.includes('data-subject="fox"') && markup.includes("fox-muzzle");
      else if (r.expected === "Dragon") ok = ok && markup.includes("wyrm-head");
      else uncertain = true;
    } else if (key === "tailPattern" && r.expected === "Galaxy")
      ok = ok && markup.includes('data-pattern="galaxy"') !== !!r.negative;
    else if (key === "bodyMarkings" && r.expected === "Stars")
      ok = ok && markup.includes('data-markings="stars"') !== !!r.negative;
    else if (key === "tail" && c.subject === "Fox" && !r.negative && r.expected === "Fox")
      ok = ok && markup.includes('data-tail="fox"');
    else if (["accessory", "clothing"].includes(key) && !r.negative && r.expected !== "None") {
      if (c.subject === "Fox") ok = ok && markup.includes(`data-${key}="${r.expected.toLowerCase()}"`);
      else uncertain = true;
    } else if (key === "height" && c.subject === "Fox")
      ok = ok && markup.includes("scale(" + Number(r.expected) / 100 + ")");
    else if (key === "motion" && !r.negative) ok = ok && markup.includes(`data-move="${r.expected}"`);
    else if (key === "studioEffect" && !r.negative) ok = ok && markup.includes(`data-attack="${r.expected}"`);
    else if (key === "onClick") ok = ok && markup.includes(`data-clip="${r.expected}"`);
    else if (key === "trigger" && r.expected === "head" && pet.image) ok = false;
    else if (key === "follow") ok = ok && markup.includes(`data-follow="${r.expected === "yes"}"`);
    else if (key === "danceOnBeat" && !r.negative)
      ok = ok && markup.includes(`data-dance-on-beat="${r.expected === "yes"}"`);
    else if (key === "trigger") ok = ok && markup.includes(`data-trigger="${r.expected}"`);
    if (r.negative && ["wings", "horns", "tail"].includes(key) && c.studioDragon === "yes") {
      ok = ok && !markup.includes("wyrm-" + (key === "wings" ? "wing" : key));
    }
    if (r.negative && key === "motion" && r.expected === "*")
      ok =
        ok &&
        c.animation === "Still" &&
        !matches(c.onClick, "*") &&
        !matches(c.danceOnBeat, "*") &&
        !matches(c.follow, "*") &&
        (c.rig !== "yes" || c.staticRig === "yes");
    if (r.negative && key === "motion" && r.expected !== "*")
      ok = ok && c.onClick !== r.expected && !(r.expected === "dance" && c.danceOnBeat === "yes");
    r.state = !ok ? "FAILED" : uncertain ? "NEEDS USER INPUT" : "COMPLETED";
    r.evidence = !ok
      ? `Expected ${r.negative ? "no " : ""}${r.expected}. ${actual ? "Setting: " + actual + ". " : ""}Output could not be verified.`
      : evidence ||
        (uncertain
          ? "Check this detail against the original request."
          : r.negative
            ? "Excluded from the active configuration."
            : "Checked against the draft.");
  }
}
