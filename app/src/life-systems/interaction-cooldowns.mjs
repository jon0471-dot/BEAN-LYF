export function canAcceptInteraction(state, nowMs, {cooldownMs=1000,maxPerHour=120}={}) {
  if(!state||typeof state!=="object"||Array.isArray(state)) throw new Error("interaction state must be an object");
  if(!Number.isSafeInteger(nowMs)||nowMs<0) throw new Error("current time is invalid");
  if(!Number.isSafeInteger(cooldownMs)||cooldownMs<0||cooldownMs>3600000) throw new Error("cooldown is invalid");
  if(!Number.isInteger(maxPerHour)||maxPerHour<1||maxPerHour>1000) throw new Error("hourly limit is invalid");
  const recent=Array.isArray(state.timestamps)?state.timestamps:[];
  if(recent.some(t=>!Number.isSafeInteger(t)||t<0||t>nowMs)) throw new Error("interaction history is invalid");
  const previous=recent.at(-1);
  const inWindow=recent.filter(t=>nowMs-t<3600000);
  const cooldownReady=previous===undefined||nowMs-previous>=cooldownMs;
  return {allowed:cooldownReady&&inWindow.length<maxPerHour,reason:!cooldownReady?"cooldown":inWindow.length>=maxPerHour?"hourly-limit":null,remainingMs:cooldownReady?0:cooldownMs-(nowMs-previous)};
}
export function recordInteraction(state, nowMs, options) {
  const result=canAcceptInteraction(state,nowMs,options);
  if(!result.allowed) return {state:{timestamps:[...(state.timestamps||[])]},...result};
  const timestamps=[...(state.timestamps||[]),nowMs].filter(t=>nowMs-t<3600000).slice(-1000);
  return {state:{timestamps},...result};
}
