const TRAITS = Object.freeze(["warmth","curiosity","playfulness","independence","expressiveness"]);
export function normalizePersonalityProfile(input = {}) {
  if (input === null || typeof input !== "object" || Array.isArray(input)) throw new Error("personality profile must be an object");
  const extra = Object.keys(input).filter((key)=>!TRAITS.includes(key));
  if (extra.length) throw new Error("personality profile contains unsupported traits");
  const result = {};
  for (const trait of TRAITS) {
    const value = input[trait] ?? 50;
    if (!Number.isInteger(value) || value < 0 || value > 100) throw new Error("personality trait must be an integer from 0 to 100");
    result[trait] = value;
  }
  return result;
}
export function dominantPersonalityTraits(profile, limit = 2) {
  if (!Number.isInteger(limit) || limit < 1 || limit > TRAITS.length) throw new Error("trait limit is invalid");
  const normalized = normalizePersonalityProfile(profile);
  return TRAITS.map((name,index)=>({name,value:normalized[name],index}))
    .sort((a,b)=>b.value-a.value || a.index-b.index).slice(0,limit).map(({name})=>name);
}
