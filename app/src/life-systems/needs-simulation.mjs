const clamp=(n)=>Math.max(0,Math.min(100,n));
export function simulateNeeds(needs, elapsedMinutes, rates={}) {
  if (!needs || typeof needs!=="object" || !Number.isFinite(elapsedMinutes) || elapsedMinutes<0) throw new TypeError("invalid needs interval");
  const bounded=(v)=>Number.isFinite(v)?clamp(v):50;
  const minutes=Math.min(elapsedMinutes, 60*24*30);
  return Object.freeze({
    hunger:clamp(bounded(needs.hunger)-(rates.hunger??0.22)*minutes),
    energy:clamp(bounded(needs.energy)-(rates.energy??0.12)*minutes),
    fun:clamp(bounded(needs.fun)-(rates.fun??0.16)*minutes),
    cleanliness:clamp(bounded(needs.cleanliness)-(rates.cleanliness??0.08)*minutes)
  });
}
export function satisfyNeed(needs, need, amount) {
  if (!["hunger","energy","fun","cleanliness"].includes(need) || !Number.isFinite(amount) || amount<0) throw new TypeError("invalid need action");
  return Object.freeze({...needs,[need]:clamp((Number.isFinite(needs[need])?needs[need]:0)+Math.min(amount,100))});
}
