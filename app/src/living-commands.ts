const moves: [RegExp, string][] = [
  [/^(stop|stop (?:moving|everything|the current operation|the task)|halt|நிறுத்து|niruthu|नहीं|रुको)$/i, "stop"],
  [/^(pause|wait|hold on|don['’]t click that)$/i, "pause"],
  [/^(resume|continue moving|carry on)$/i, "resume"],
  [/^(repeat|again|do (?:that|it) again|once more)$/i, "repeat"],
  [/^(follow (?:my |the )?(?:mouse|cursor|pointer)|follow me)$/i, "follow"],
  [/^(come here|come back|return to me|inga vaa?|இங்கே வா|इधर आओ)$/i, "return"],
  [/^(move out of the way|move away)$/i, "away"],
  [/^(?:sit|stay) (?:on |in )?(?:the )?bottom[- ]right(?: corner)?$/i, "bottomRight"],
  [/^(?:sit|stay) (?:on |in )?(?:the )?bottom[- ]left(?: corner)?$/i, "bottomLeft"],
  [/^(?:sit|stay) (?:on |in )?(?:the )?top[- ]left(?: corner)?$/i, "topLeft"],
  [/^(?:sit|stay) (?:on |in )?(?:the )?top[- ]right(?: corner)?$/i, "topRight"],
  [/^(?:fly|fly around (?:my |the )?(?:screen|desktop)|para|பற)$/i, "fly"],
  [/^(?:breathe )?blue fire$/i, "bluefire"],
  [/^(?:(?:make|open|create|summon) )?(?:a )?(?:(?:little|small) )?(?:magic(?:al)? )?portal$/i, "portal"],
  [/^breathe fire$/i, "fire"],
  [/^(?:make your )?tail glow$/i, "glow"],
  [/^(?:wave(?: at me)?|say hello)$/i, "wave"],
  [/^(?:show me you.re happy|smile)$/i, "happy"],
  [/^(?:play with me|change your expression)$/i, "react"],
  [/^(?:go to sleep|take a nap|தூங்கு|thoongu|सो जाओ)$/i, "sleep"],
  [/^(?:fly around|start flying|take off)$/i, "fly"],
  [/^(?:start dancing|dance for me|dance with me)$/i, "dance"],
  [/^(?:walk|go for a walk|நட|nada|चलो)$/i, "walk"],
  [/^(?:run|ஓடு|odu|दौड़ो)$/i, "run"],
  [/^wake up$/i, "wake"],
  [/^(?:ஆடு|aadu|नाचो)$/i, "dance"],
  [/^(?:குதி|kudhi|कूदो)$/i, "jump"],
];
export const clips =
  "idle blink walk run jump fly land sleep wake happy sad angry curious think listen talk wave dance react celebrate follow away return fire bluefire roar glow backflip portal stop".split(
    " ",
  );
export function afterWake(text: string, name: string) {
  const s = text.trim().replace(/^(?:hey|hi|hello)[ ,]+/i, "");
  const key = name.trim().toLowerCase();
  return key && s.toLowerCase().startsWith(key) && /^[,.:!\s]/.test(s.slice(key.length))
    ? s.slice(key.length).replace(/^[,.:!\s]+/, "")
    : "";
}
export function parseMoves(text: string, name: string) {
  const s = (afterWake(text, name) || text).trim().toLowerCase();
  const parts = s.split(/\s*(?:[,;]|\b(?:and then|and|then)\b)\s*/).filter(Boolean);
  if (parts.length > 6) return null;
  const plan = parts.map((part) => {
    const v = part
      .replace(/[.!?।]+$/, "")
      .replace(
        /^(?:(?:please|now|can you|would you|could you|make my (?:dragon|fox|pet|robot|companion)|make it|let it|do a|perform a|look|be|show me you.re)\s+)+/,
        "",
      )
      .replace(/\s+please$/, "")
      .trim();
    return moves.find(([re]) => re.test(v))?.[1] || (clips.includes(v) ? v : "");
  });
  return plan.length &&
    plan.every(Boolean) &&
    (plan.length === 1 || !plan.some((m) => ["pause", "stop", "resume", "repeat"].includes(m)))
    ? plan
    : null;
}
export const oneShots = new Set([
  "jump",
  "land",
  "wake",
  "blink",
  "wave",
  "react",
  "celebrate",
  "fire",
  "bluefire",
  "roar",
  "backflip",
  "portal",
  "glow",
  "happy",
  "sad",
  "angry",
  "curious",
  "talk",
  "think",
  "listen",
]);
export const travel = new Set([
  "walk",
  "run",
  "fly",
  "follow",
  "return",
  "away",
  "bottomRight",
  "bottomLeft",
  "topRight",
  "topLeft",
]);
export const face: Record<string, string> = {
  sleep: "sleeping",
  happy: "happy",
  sad: "sad",
  angry: "angry",
  think: "thinking",
  listen: "listening",
  talk: "speaking",
  curious: "listening",
  fire: "excited",
  bluefire: "excited",
  roar: "excited",
  celebrate: "excited",
  wake: "happy",
  return: "happy",
  wave: "happy",
  react: "excited",
};
// An expression frame alone cannot verify a physical action such as waving.
export function spritePose(action: string) {
  return ["sleep", "think", "listen", "talk"].includes(action) ? face[action] : action;
}
export const stateAction: Record<string, string> = {
  speaking: "talk",
  listening: "listen",
  thinking: "think",
  sleeping: "sleep",
  excited: "celebrate",
  planning: "think",
  observing: "curious",
  executing: "react",
  following: "follow",
  helping: "wave",
  success: "celebrate",
  error: "sad",
  interrupted: "stop",
};
export function runtimeKind(c: Record<string, string>, image: boolean) {
  if (c.runtimeFormat === "3d" || (!c.runtimeFormat && (c.modelKey || (c.rig === "yes" && !image))))
    return c.modelKey || (c.mesh === "yes" && c.rig === "yes") ? "3d" : "missing";
  if (image) return +c.frames > 1 ? "sheet" : "reference";
  return "2d";
}
export function missingMove(text: string) {
  return /^(?:(?:hey|please|can you|now|make it)\s+)*(?:jump|wave|fly|follow|dance|breathe|walk|roar|run|turn|spin|stay|sit|sleep|teleport|swim|move|do a|perform|make (?:my|a|your)|stop|open|click|delete|send|type|capture|observe|show me where)\b/i.test(
    text.trim(),
  );
}
