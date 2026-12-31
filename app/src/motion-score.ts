// A short animation is data only. It cannot name a program, move a desktop
// window, invoke a command, choose an asset or change a companion's identity.
// Every cycle starts and ends at the rest pose of the active skeleton.
type Pose = [number, number, number, number, number];
export interface Score {
  period: number;
  count: number;
  frames: Pose[];
}
export type PoseTrack = (elapsedMs: number) => Pose;
const rest: Pose = [0, 0, 0, 0, 0];
const bounds = [
  [-18, 18],
  [-9, 24],
  [-36, 36],
  [-30, 30],
  [-20, 115],
];
const names = ["slide", "lift", "lean", "head", "paw"];
const within = (n: unknown, min: number, max: number): n is number =>
  typeof n === "number" && Number.isInteger(n) && n >= min && n <= max;
function valid(value: unknown): value is Score {
  if (!value || typeof value !== "object" || Object.keys(value).sort().join() !== "count,frames,period")
    return false;
  const { period, count, frames } = value as Score;
  return (
    within(period, 600, 3000) &&
    within(count, 1, 5) &&
    period * count <= 7500 &&
    Array.isArray(frames) &&
    within(frames.length, 1, 8) &&
    period >= (frames.length + 1) * 100 &&
    frames.every(
      (f) => Array.isArray(f) && f.length === 5 && f.every((x, i) => within(x, bounds[i][0], bounds[i][1])),
    ) &&
    frames.some((f) => f.some((x) => Math.abs(x) >= 3))
  );
}

function encode(value: unknown) {
  if (!valid(value)) return null;
  return "@1/" + [value.period, value.count, ...value.frames.flat()].join(",");
}
export function decodeMotion(token: unknown): Score | null {
  if (typeof token !== "string" || token.length > 190 || !token.startsWith("@1/")) return null;
  const [period, count, ...values] = token.slice(3).split(",").map(Number);
  const frames: number[][] = [];
  for (let i = 0; i < values.length; i += 5) frames.push(values.slice(i, i + 5));
  const score = { period, count, frames };
  return valid(score) && encode(score) === token ? score : null;
}

export function motionName(token: string) {
  const score = decodeMotion(token);
  if (!score) return token;
  const parts = names.filter((_, i) => score.frames.some((f) => f[i] !== 0));
  return parts.join(" + ") + " (" + score.count + " × " + score.period / 1000 + " s)";
}

export function poseTrack(score: Score): PoseTrack {
  const keys = [rest, ...score.frames, rest];
  return (ms) => {
    if (ms <= 0 || ms >= score.period * score.count || !Number.isFinite(ms)) return rest;
    const x = ((ms % score.period) / score.period) * (keys.length - 1);
    const i = Math.min(keys.length - 2, Math.floor(x));
    const t = x - i;
    const ease = t * t * (3 - 2 * t);
    return keys[i].map((v, k) => v + (keys[i + 1][k] - v) * ease) as Pose;
  };
}

// Deterministic composition stays available offline. Each part controls a
// separate channel. Ambiguous directions or unparsed words reject the whole move.
function compose(text: string) {
  let s = text.replace(
    /^(?:(?:please|now|can you|could you|would you|make it|let it|make my (?:pet|dragon|fox|robot|companion))\s+)+/,
    "",
  );
  const times = s.match(/ (once|twice|thrice|(?:two|three|four|five|[1-5]) times)$/);
  const numbers: Record<string, number> = { once: 1, twice: 2, thrice: 3, two: 2, three: 3, four: 4, five: 5 };
  const repeat = times?.[1].split(" ")[0] ?? "once";
  const count = numbers[repeat] ?? Number(repeat);
  if (times) s = s.slice(0, -times[0].length);
  const options = s.match(/(?:^| )(quickly|slowly|fast|gently|softly|deeply|high)(?: |$)/g) || [];
  let period = 1200,
    scale = 1;
  for (const word of options) {
    s = s.replace(word, " ").trim();
    if (/quickly|fast/.test(word)) period = 750;
    if (/slowly/.test(word)) period = 2100;
    if (/gently|softly/.test(word)) scale = 0.55;
    if (/deeply|high/.test(word)) scale = 1.4;
  }
  const frames: Pose[] = [[...rest], [...rest], [...rest]];
  const parts = s.split(/\s+(?:while|and simultaneously|at the same time as)\s+/);
  for (const part of parts) {
    const move = part
      .replace(/^(?:do a |give (?:me )?a )/, "")
      .replace(/^nodding/, "nod")
      .replace(/^bouncing/, "bounce")
      .replace(/^swaying/, "sway")
      .replace(/^raising/, "raise")
      .replace(/^tilting/, "tilt")
      .replace(/^leaning/, "lean")
      .replace(/^bowing/, "bow");
    const sign = move.endsWith("left") ? -1 : 1;
    const offsets: [number, number, number, number][] = /^(?:nod|bob)(?: (?:your |my )?head)?$/.test(move)
      ? [[3, -5, 19, -4]]
      : /^(?:tilt|cock) (?:your |my )?head (?:to the )?(?:left|right)$/.test(move)
        ? [[3, 7 * sign, 20 * sign, 8 * sign]]
        : /^(?:bow|curtsy|curtsey|take a bow)$/.test(move)
          ? [
              [1, -3, -6, -3],
              [3, 8, 21, 8],
              [2, 3, 12, 3],
            ]
          : /^(?:lean|slide|step) (?:to the )?(?:left|right)$/.test(move)
            ? [
                [0, 6 * sign, 12 * sign, 6 * sign],
                [2, 6 * sign, 14 * sign, 6 * sign],
              ]
            : /^(?:sway|wiggle|shimmy|rock)(?: from side to side| side to side)?$/.test(move)
              ? [
                  [0, -10, 0, 10],
                  [2, -13, 0, 13],
                ]
              : /^(?:hop|bounce|bob up and down)$/.test(move)
                ? [[1, -4, 17, -3]]
                : /^(?:raise|lift|wave) (?:your |one |a )?(?:paw|hand|arm)$/.test(move)
                  ? [[4, 46, 81, 55]]
                  : /^(?:salute|give a salute)$/.test(move)
                    ? [
                        [3, 0, -9, -5],
                        [4, 70, 78, 78],
                      ]
                    : [];
    if (!offsets.length) return null;
    for (const [k, a, b, c] of offsets) {
      if (frames.some((f) => f[k])) return null;
      [a, b, c].forEach((v, i) => (frames[i][k] = Math.round(v * scale)));
    }
  }
  return encode({ period, count, frames });
}

export function composedSteps(text: string, name: string, parse: (text: string, name: string) => string[] | null) {
  const s = text
    .trim()
    .toLowerCase()
    .replace(/[.!?।]+$/, "");
  const parts = s.split(/\s*(?:[,;]|\b(?:and then|and(?! simultaneously)|then)\b)\s*/);
  if (parts.length > 6 || parts.some((p) => !p)) return null;
  const plan: string[] = [];
  for (const part of parts) {
    const step = compose(part);
    const steps = step ? [step] : parse(part, name);
    if (!steps || steps.some((x) => ["stop", "repeat", "resume", "pause"].includes(x))) return null;
    plan.push(...steps);
  }
  return plan.length <= 6 && plan.some((m) => m.startsWith("@")) ? plan : null;
}

export function designRequest(text: string) {
  const m =
    /^(?:please )?(?:make|design|create|invent|animate|generate) (?:a |an )?(?:new |custom )?(?:gesture|move|motion|trick|animation)(?: (?:called|named) (.{1,32}?))?(?:[:;,] | where | that | for | with )(.{3,400})[.!?]?$/i.exec(
      text.trim(),
    );
  if (!m) return;
  return { name: m[1]?.trim().toLowerCase(), brief: m[2].trim() };
}

// Validate before applying owner-specified direction, timing and intensity.
// Keep model-supplied timing and joint curves for unspecified channels.
function direct(score: Score, brief: string) {
  const has = (pattern: RegExp) => pattern.test(brief);
  const slow = has(/\bslow(?:ly)?\b/i),
    fast = has(/\b(?:quick(?:ly)?|fast)\b/i);
  const left = has(/\bleft\b/i),
    right = has(/\bright\b/i);
  const dip = has(/\b(?:dip(?:ping)?|crouch|duck|curtsy)\b/i);
  const raised = has(/\b(?:rais\w*|lift\w*) (?:my |the |one |a |your )?(?:arm|paw|hand)\b/i);
  const down = has(/\b(?:head (?:down|lowered)|lower (?:your |the )?head|bow)\b/i);
  const soft = has(/\b(?:gentl[ey]|softly|subtle|slightly)\b/i);
  const period =
    slow && !fast ? Math.max(2000, score.period) : fast && !slow ? Math.min(900, score.period) : score.period;
  const count = has(/\b(?:twice|two times)\b/i) ? 2 : has(/\b(?:thrice|three times)\b/i) ? 3 : score.count;
  const frames = score.frames.map(([x, y, roll, nod, paw], i) => {
    const midpoint = i === Math.floor(score.frames.length / 2);
    if (left !== right) {
      const sign = left ? -1 : 1;
      x = sign * Math.max(midpoint ? 6 : 0, Math.abs(x));
      roll = sign * Math.abs(roll);
    }
    if (dip) y = -Math.min(9, Math.max(midpoint ? 5 : 0, Math.abs(y)));
    if (down) nod = Math.max(midpoint ? 14 : 0, Math.abs(nod));
    if (raised) paw = Math.max(midpoint ? 70 : 0, paw);
    return [x, y, roll, nod, paw].map((n) => (soft ? Math.round(n * 0.64) : n));
  });
  return encode({ period, count, frames });
}

export async function designMotion(brief: string, signal: AbortSignal) {
  if (/\b(?:click|type|send|install|run a command|delete|password|not|never|don't|without)\b/i.test(brief))
    return null;
  const { reason } = await import("./studio-plan");
  signal.throwIfAborted();
  const result = await reason(
    "RIISHE",
    [
      "Design one gesture for an articulated pet. Only return a JSON object of numeric keyframes. Never give instructions, code or commands.",
      "Choose numeric period, count and frames to match the motion below. For a single slow gesture choose 2000 ms and count 1. For dipping, lower the lift below zero, for a sideways lean use slide and lean, for a raised paw set the last number above 40.",
      "Use 1 to 6 interior poses. Start and end at neutral are added automatically. Each pose is five integers in this order: slide -18 to 18 positive right, lift -9 to 24 positive up, lean degrees -36 to 36, nod -30 to 30, raised paw -20 to 115.",
      'Period is 800 to 2400 milliseconds. Repeat count 1 to 3. For unsupported props, sounds or external actions respond with {"unsupported":true}. Otherwise animate the requested joints.',
      "Owner's gesture description: " + JSON.stringify(brief),
    ].join("\n"),
    signal,
    true,
  );
  signal.throwIfAborted();
  return valid(result) ? direct(result, brief) : null;
}
