export function normalizeVoicePreferences(input={}) {
  if (!input || typeof input!=="object" || Array.isArray(input)) throw new Error("voice preferences must be an object");
  const allowed=new Set(["enabled","style","volume","locale"]);
  if (Object.keys(input).some((key)=>!allowed.has(key))) throw new Error("unsupported voice preference");
  const enabled=input.enabled ?? false, style=input.style ?? "gentle", volume=input.volume ?? 70, locale=input.locale ?? "en";
  if (typeof enabled!=="boolean") throw new Error("voice enabled must be boolean");
  if (!["gentle","bright","calm","none"].includes(style)) throw new Error("voice style is unsupported");
  if (!Number.isInteger(volume)||volume<0||volume>100) throw new Error("voice volume must be between 0 and 100");
  if (typeof locale!=="string"||! /^[a-z]{2,3}(?:-[A-Z]{2})?$/.test(locale)) throw new Error("voice locale is invalid");
  return {enabled,style,volume,locale};
}
export function shouldSpeak(preferences, event) {
  const p=normalizeVoicePreferences(preferences);
  return p.enabled && p.style!=="none" && event?.ownerInitiated===true && event?.textAvailable===true;
}
