import {
  expectedFields,
  instructions,
  missingInput,
  startRequirements,
  type Intent,
  type Requirement,
} from "./studio-intent";
import { comparePictures, inspectPicture, type VisualEvidence } from "./studio-inspection";

export type Brief = { appearance: string; style: string };
/** Only the current review panel holds measurements from a one-use reference. */
export type Submission = {
  companionId: string;
  assetId: string;
  brief: Brief;
  intent: Intent;
  guide?: VisualEvidence;
};

const details: Record<string, string> = {
  accessory: "Accessory",
  clothing: "Clothing",
  tailPattern: "Tail pattern",
  bodyMarkings: "Body decoration",
  skin: "Body colour",
  eyeColor: "Eye colour",
  hairColor: "Hair colour",
  tailColor: "Tail colour",
  markingColor: "Decoration colour",
  accent: "Clothing colour",
};

function specification(appearance: string, style: string, base: number, guided: boolean): Intent {
  const turn = crypto.randomUUID();
  const requirements: Requirement[] = [];
  const add = (key: string, label: string, expected: string, negative = false) =>
    requirements.push({ key, label, expected, negative, engine: "LAXII", source: turn, state: "REQUIRED" });
  const parsed = instructions(appearance);
  add("appearance", style ? "Appearance" : "Stored visual brief", appearance);
  if (style) add("style", "Style", style);
  if (parsed.subject) add("subject", "Subject", parsed.subject);
  for (const [key, value] of Object.entries(expectedFields(parsed.positive))) {
    if (!details[key]) continue;
    // Named colours in a visual brief need not equal the vector renderer's default swatches.
    const namedColour = value.startsWith("#") && !appearance.toLowerCase().includes(value);
    add(key, details[key], namedColour ? "Match the shade in the brief." : value);
  }
  for (const rule of [...parsed.banned, ...instructions(style).banned]) {
    add(rule.key, "Exclude", rule.term, true);
  }
  if (guided) add("reference", "Reference", "Preserve the subject and all unchanged details.");
  return { original: appearance, turn, base, freedom: parsed.freedom, requirements };
}

export function begin(brief: Brief, base: number, guided: boolean): Intent {
  if (!brief.appearance.trim() || !brief.style.trim()) throw Error("Enter the appearance and style.");
  const question = missingInput(brief.appearance, undefined, guided);
  if (question) throw Error("NEEDS USER INPUT · " + question);
  const request = instructions(brief.appearance);
  if (
    request.exactEyes ||
    (request.scope.length && /\b(change|edit|update|adjust|recolou?r|replace)\b/i.test(brief.appearance))
  ) {
    throw Error(
      "NOT SUPPORTED · LAXII redraws the whole portrait and cannot isolate this edit. Your portrait is unchanged.",
    );
  }
  const intent = specification(brief.appearance, brief.style, base, guided);
  startRequirements(intent, "LAXII");
  return intent;
}

// A stored portrait can pass native validation but exceed the browser sampler's bounds.
export function sample(uri: string) {
  return inspectPicture(uri).catch(() => undefined);
}

function describe(image?: VisualEvidence) {
  if (!image) return "Pixel measurements unavailable. Review the image manually.";
  const area = Math.round(image.coverage * 100);
  return `${image.width} × ${image.height} · ${area}% visible · ${image.palette.join(" · ") || "No visible colours"}`;
}

export async function compare(
  proposal: { dataUri: string; prompt: string },
  base: number,
  approved: string | null | undefined,
  submission?: Submission,
) {
  const [candidate, source] = await Promise.all([
    sample(proposal.dataUri),
    approved ? sample(approved) : undefined,
  ]);
  const difference = (original?: VisualEvidence) =>
    describe(original) + (original && candidate ? ". " + comparePictures(original, candidate) : "");
  // A reopened proposal has the native recorded prompt, never the private reference.
  const plan = submission?.intent ?? specification(proposal.prompt, "", base, false);
  const intent: Intent = {
    ...plan,
    candidateNotes: describe(candidate),
    referenceNotes: plan.requirements.some((r) => r.key === "reference")
      ? difference(submission?.guide)
      : undefined,
    requirements: plan.requirements.map((r) => ({
      ...r,
      state: "NEEDS USER INPUT",
      evidence: "Check against the proposal before approving.",
    })),
  };
  const sourceNotes =
    approved === undefined
      ? undefined
      : approved
        ? difference(source)
        : "The current portrait was unavailable for comparison.";
  return { intent, sourceNotes };
}
