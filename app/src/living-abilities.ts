import { clips, oneShots, parseMoves, travel } from "./living-commands";
import { composedSteps, decodeMotion, motionName } from "./motion-score";

export type Ability = { name: string; steps: string[] };
export type Trigger = "on launch" | "on success";
type Request =
  | { kind: "reply"; message: string }
  | { kind: "play"; steps: string[]; automatic?: boolean }
  | { kind: "change"; before?: Ability; after?: Ability; encoded?: string };

const validSteps = new Set([...clips, ...travel]);
validSteps.delete("stop");
const normalize = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();
const reply = (message: string): Request => ({ kind: "reply", message });
const instructions =
  "Try “teach me victory: jump then wave”, “victory”, “list abilities” or “forget ability victory”.";
const invalid = "I couldn’t read the saved abilities for this pet. The original settings are unchanged.";
const trigger = (name: string) => name === "on launch" || name === "on success";

function validName(name: string) {
  return (
    /^[\p{L}\p{N}][\p{L}\p{N}\p{M} -]{0,31}$/u.test(name) &&
    normalize(name) === name &&
    !parseMoves(name, "") &&
    !composedSteps(name, "", parseMoves) &&
    !/^(?:on|when|teach|learn|list|show|forget|remember|call|do|perform|stop|cancel|wait|pause|resume|continue|open|close|click|type|send|read|write|delete|save|capture|observe|guide|assist|take|find|point|help|please|now|no|yes)\b/.test(
      name,
    )
  );
}

function validAbility(entry: Ability) {
  return (
    entry &&
    typeof entry.name === "string" &&
    (trigger(entry.name) || validName(entry.name)) &&
    Array.isArray(entry.steps) &&
    entry.steps.length > 0 &&
    entry.steps.length <= 6 &&
    entry.steps.every(
      (step) =>
        !!decodeMotion(step) ||
        (validSteps.has(step) && (!trigger(entry.name) || oneShots.has(step) || step === "dance")),
    )
  );
}

// Treat profile data as untrusted. Only canonical clip IDs can reach the renderer.
// Never parse persisted strings as fresh chat, desktop actions or other abilities.
export function readAbilities(raw?: string): Ability[] | null {
  if (raw === undefined) return [];
  if (typeof raw !== "string" || raw.length > 1600) return null;
  try {
    const data = JSON.parse(raw);
    if (
      data?.version !== 1 ||
      !Array.isArray(data.items) ||
      data.items.length > 12 ||
      !data.items.every(validAbility) ||
      new Set(data.items.map((item: Ability) => item.name)).size !== data.items.length
    )
      return null;
    return data.items.map(({ name, steps }: Ability) => ({ name, steps }));
  } catch {
    return null;
  }
}

export function triggerSteps(raw: string | undefined, event: Trigger) {
  return readAbilities(raw)?.find((a) => a.name === event)?.steps;
}

export function describeAbility({ name, steps }: Ability) {
  const event =
    name === "on launch"
      ? "when the floating companion launches"
      : name === "on success"
        ? "after a successful desktop task or “I finished a task”"
        : "“" + name + "”";
  return event + " → " + steps.map(motionName).join(" → ");
}

export function abilityRequest(text: string, raw: string | undefined, last: string[]): Request | null {
  const s = normalize(text)
    .replace(/[.!?।]+$/, "")
    .replace(/^please /, "");
  const list = /^(?:list|show|what are) (?:(?:my|your|saved|custom|learned) )*(?:abilities|tricks|routines)$/.test(
    s,
  );
  const forget = /^forget (?:(?:the )?(?:ability|trick|routine) )?(.+)$/.exec(s);
  const teach = /^(?:teach(?: me| it)?|learn) (.+)$/.exec(s);
  const previous = /^(?:call (?:that|it)|(?:remember|save) (?:that|it) as) (.+)$/.exec(s);
  const automatic = /^(.+?) (?:whenever|when|every time) (.+)$/.exec(s);
  const items = readAbilities(raw);
  const find = (name: string) => items?.find((item) => item.name === name);
  const alias = find(s.replace(/^(?:do|perform|show me) (?:the )?/, ""));
  if (!list && !teach && !previous && !automatic && !forget) {
    if (/^(?:i (?:just )?(?:finished|completed) (?:a|my|the) task|task (?:done|complete|completed))$/.test(s)) {
      const success = find("on success");
      return success ? { kind: "play", steps: success.steps, automatic: true } : null;
    }
    return alias && !trigger(alias.name) ? { kind: "play", steps: alias.steps } : null;
  }
  if (list)
    return reply(
      !items
        ? invalid
        : (items.length ? items.map(describeAbility).join("\n") : "No custom abilities saved yet.") +
            "\n" +
            instructions,
    );

  let name: string, steps: string[] | null;
  if (forget) {
    name = forget[1];
    if (!find(name) && !/^forget (?:the )?(?:ability|trick|routine) /.test(s)) return null;
    steps = null;
  } else if (automatic) {
    const event = automatic[2];
    if (
      /^(?:(?:i|we|you|someone) opens? (?:the |this )?app|(?:the |this )?app (?:opens|starts|launches))$/.test(
        event,
      )
    )
      name = "on launch";
    else if (/^i (?:finish|complete) (?:a|my|the) task$/.test(event)) name = "on success";
    else return null;
    steps =
      parseMoves(automatic[1], "") ??
      composedSteps(automatic[1], "", parseMoves) ??
      find(automatic[1])?.steps ??
      null;
  } else if (previous) {
    name = previous[1];
    steps = last;
    if (!last.length) return reply("Perform an action first, then give it a name.");
  } else if (teach) {
    // A colon allows multi-word names. Short spoken commands can omit it.
    const parts = /^(.+?)(?:\s*[:=,]\s*| (?:means|to|as) )(.+)$/.exec(teach[1]) ?? /^(\S+) (.+)$/.exec(teach[1]);
    if (!parts) return reply(instructions);
    name = parts[1];
    steps = parseMoves(parts[2], "") ?? composedSteps(parts[2], "", parseMoves);
  } else return null;

  return changeAbility(raw, name, steps, !!forget, !!automatic);
}

export function changeAbility(
  raw: string | undefined,
  name: string,
  steps: string[] | null,
  forget = false,
  automatic = false,
): Request {
  const items = readAbilities(raw);
  if (!items) return reply(invalid);
  if (!forget && !automatic && !validName(name))
    return reply("Choose a short, distinct name for the new ability. " + instructions);
  const before = items.find((a) => a.name === name);
  if (forget && !before) return reply("This pet has no saved ability named “" + name + "”.");
  const after = steps ? { name, steps } : undefined;
  if (!forget && (!after || !validAbility(after)))
    return reply(
      automatic
        ? "Automatic reactions need a short gesture, such as wave, jump or celebrate. They can’t move the desktop window."
        : "Try combining up to six steps, or describe a new movement with “Design a move called ripple: sway while nodding”. New body parts and props need matching artwork or a new rig in Studio. " +
            instructions,
    );
  const updated = items.filter((item) => item.name !== name);
  if (after) updated.push(after);
  const encoded = updated.length ? JSON.stringify({ version: 1, items: updated }) : undefined;
  if (updated.length > 12 || (encoded && encoded.length > 1600))
    return reply("Forget an ability before adding another one.");
  return { kind: "change", before, after, encoded };
}
