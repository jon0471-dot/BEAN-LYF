// Only complete, unambiguous gesture clauses are eligible. Never convert
// loosely matched words to desktop actions, approvals, or saved instructions.
const localized: [string, string][] = [
  [
    "stop",
    "நிறுத்து|நிறுத்துங்க|நிறுத்துங்கள்|நில்|நில்லு|ஸ்டாப்|நிறுத்து ப்ளீஸ்|niruthu|niruththu|niruthunga|nillu|stop pannu|रुक जाओ|रुकिए|रुको|रुक|बंद करो|बस करो|स्टॉप|ruk jao|ruko",
  ],
  ["pause", "காத்திரு|கொஞ்சம் பொறு|பொறு|konjam wait pannu|wait pannu|கொஞ்சம் வெயிட் பண்ணு|थोड़ा रुको|इंतज़ार करो"],
  ["resume", "தொடரு|தொடரவும்|தொடருங்கள்|thodaru|continue pannu|जारी रखो|जारी रखें"],
  ["repeat", "மீண்டும் செய்|மறுபடியும் செய்|marubadiyum sei|திரும்ப செய்|फिर से करो|दोबारा करो"],
  [
    "return",
    "இங்க வா|இங்கே வா|இங்கு வா|இங்க வாங்க|இங்கே வாங்க|இங்கே வாருங்கள்|என்னிடம் வா|என் கிட்ட வா|திரும்பி வா|inga va|inga vaa|inge vaa|ingae vaa|inga vaanga|inga vanga|en kitta vaa|thirumbi vaa|come here pa|यहाँ आओ|यहां आओ|यहाँ आइए|इधर आओ|इधर आना|मेरे पास आओ|वापस आओ|yahan aao|idhar aao|mere paas aao",
  ],
  [
    "follow",
    "என்னைப் பின்தொடர்|என்னை பின்தொடர்|என் மவுஸை பின்தொடர்|mouse ah follow pannu|mouse follow pannu|என்னை ஃபாலோ பண்ணு|என்னை follow பண்ணு|मेरे पीछे आओ|मेरा पीछा करो|माउस को फॉलो करो",
  ],
  ["away", "தள்ளிப் போ|தள்ளி போ|விலகிச் செல்|thalli po|thalli poa|रास्ते से हटो|दूर जाओ"],
  [
    "fly",
    "பறந்து காட்டு|பறக்கவும்|பறந்து வா|பறந்து போ|திரையைச் சுற்றிப் பற|பற|பறந்து பார்|fly pannu|fly பண்ணு|ஃப்ளை பண்ணு|parandhu kaattu|paranthu kaatu|parandhu vaa|paranthu vaa|screen la para|उड़ो|उड़ कर दिखाओ|उड़कर दिखाओ|उड़ जाओ|स्क्रीन पर उड़ो",
  ],
  [
    "wave",
    "கை அசை|கையை அசை|கையசை|கையசைத்து காட்டு|டாட்டா காட்டு|tata kaatu|kai asai|kaiya aattu|wave pannu|wave பண்ணு|हाथ हिलाओ|हाथ हिलाना|haath hilao",
  ],
  [
    "jump",
    "குதி|குதிக்கவும்|குதித்து காட்டு|குதிச்சு காட்டு|ஜம்ப் பண்ணு|jump பண்ணு|jump pannu|kudhi|kuthi|kudhichu kaatu|कूदो|कूद कर दिखाओ|कूदकर दिखाओ|छलांग लगाओ|जंप करो|jump karo",
  ],
  [
    "dance",
    "நடனம் ஆடு|நடனமாடு|நடனம் செய்|நடனமாடுங்கள்|டான்ஸ் ஆடு|டான்ஸ் பண்ணு|dance ஆடு|dance பண்ணு|dance pannu|dance aadu|dance aadu pa|नाचो|नाच कर दिखाओ|नाचकर दिखाओ|डांस करो|dance karo|naacho",
  ],
  ["walk", "நடந்து காட்டு|நடந்து வா|nadanthu vaa|nadandhu vaa|चल कर दिखाओ|चलकर दिखाओ|चलना शुरू करो"],
  ["run", "ஓடுங்கள்|ஓடி வா|odi vaa|odunga|दौड़ो|दौड़ कर दिखाओ|भागो"],
  ["sleep", "தூங்கு|தூங்கப் போ|தூங்க போ|தூங்குங்கள்|தூங்கு பா|thoongu|thoonga po|தூங்க செல்|सो जाओ|सो जाइए|so jao"],
  [
    "wake",
    "எழுந்திரு|எந்திரி|எழுந்திருங்கள்|எழுந்திரு பா|ezhundhiru|ezhunthiru|enthiri|wake up pa|उठो|जागो|उठ जाओ|जाग जाओ|uth jao",
  ],
  ["happy", "சிரி|சிரிக்கவும்|சிரித்து காட்டு|siri pa|smile pannu|மகிழ்ச்சியாக இரு|मुस्कुराओ|हँसो|खुश हो जाओ"],
  ["fire", "நெருப்பை ஊது|நெருப்பு ஊது|தீயை ஊது|தீ ஊது|நெருப்பு விடு|neruppu oothu|fire vidu|आग उगलो|आग फूँको"],
  ["bluefire", "நீல நெருப்பு ஊது|நீலத் தீயை ஊது|நீல தீ ஊது|blue fire vidu|blue fire விடு|नीली आग उगलो"],
  ["roar", "கர்ஜனை செய்|கர்ஜி|உறுமு|urumu|roar pannu|दहाड़ो|गर्जना करो"],
  ["celebrate", "கொண்டாடு|kondaadu|celebrate pannu|जश्न मनाओ"],
  ["react", "என்னுடன் விளையாடு|என் கூட விளையாடு|en kooda vilayadu|मेरे साथ खेलो"],
];
const byPhrase = new Map(
  localized.flatMap(([id, aliases]) => aliases.split("|").map((s) => [s.normalize(), id] as const)),
);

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
  [
    /^(?:fly around|start flying|take off|fly (?:across|around) (?:the |my )?(?:desktop|screen)(?: for me)?)$/i,
    "fly",
  ],
  [/^(?:do a jump|jump up|jump for me)$/i, "jump"],
  [/^(?:come (?:over )?here (?:please|now)|come over here|come (?:over )?to me)$/i, "return"],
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
  const s = text.trim().replace(/^(?:hey|hi|hello|ஹே|ஹாய்|வணக்கம்|हे|हाय|हेलो|नमस्ते)[,.:!।\s]+/i, "");
  const key = name.trim().toLowerCase();
  return key && s.toLowerCase().startsWith(key) && /^[,.:!।\s]/.test(s.slice(key.length))
    ? s.slice(key.length).replace(/^[,.:!।\s]+/, "")
    : "";
}
export function parseMoves(text: string, name: string) {
  const s = (afterWake(text, name) || text)
    .normalize()
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/^(?:please|இப்போ|இப்போது|தயவு செய்து|தயவுசெய்து|ippo|இப்ப|अब|कृपया|ज़रा|जरा),? /u, "");
  const parts = s.split(
    /(?:[,;]?\s+)(?:and then|and|then|பிறகு|பின்னர்|அப்புறம்|அடுத்து|aprom|appuram|piragu|aur phir|phir|और फिर|फिर|और)\s+|\s*[,;]\s*/u,
  );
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
    return byPhrase.get(v) || moves.find(([re]) => re.test(v))?.[1] || (clips.includes(v) ? v : "");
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
