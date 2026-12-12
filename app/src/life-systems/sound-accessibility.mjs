export function normalizeSoundPolicy(input={}) {
  if (!input || typeof input!=="object" || Array.isArray(input)) throw new Error("sound policy must be an object");
  const allowed=new Set(["effectsEnabled","backgroundAudioEnabled","volume","captionsEnabled"]);
  if (Object.keys(input).some((key)=>!allowed.has(key))) throw new Error("unsupported sound policy field");
  const result={effectsEnabled:input.effectsEnabled??true,backgroundAudioEnabled:input.backgroundAudioEnabled??false,volume:input.volume??60,captionsEnabled:input.captionsEnabled??true};
  if (typeof result.effectsEnabled!=="boolean"||typeof result.backgroundAudioEnabled!=="boolean"||typeof result.captionsEnabled!=="boolean") throw new Error("sound toggles must be boolean");
  if (!Number.isInteger(result.volume)||result.volume<0||result.volume>100) throw new Error("sound volume must be between 0 and 100");
  return result;
}
export function resolveSoundOutput(policy, {systemMuted=false, quietHours=false}={}) {
  const p=normalizeSoundPolicy(policy);
  return {effects:p.effectsEnabled&&!systemMuted&&!quietHours,backgroundAudio:p.backgroundAudioEnabled&&!systemMuted&&!quietHours,volume:systemMuted||quietHours?0:p.volume,captions:p.captionsEnabled};
}
