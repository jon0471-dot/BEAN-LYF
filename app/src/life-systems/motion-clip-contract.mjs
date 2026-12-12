const TRIGGERS = new Set(["idle","greeting","play","care","rest","celebration"]);
export function validateMotionClip(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {valid:false,errors:["clip must be an object"]};
  const errors=[];
  if (typeof value.id!=="string" || !/^[a-z0-9][a-z0-9._-]{0,63}$/.test(value.id)) errors.push("clip id is invalid");
  if (!TRIGGERS.has(value.trigger)) errors.push("clip trigger is unsupported");
  if (!Number.isInteger(value.durationMs) || value.durationMs<80 || value.durationMs>30000) errors.push("clip duration is outside limits");
  if (!Number.isInteger(value.frameCount) || value.frameCount<1 || value.frameCount>240) errors.push("clip frameCount is outside limits");
  if (value.reducedMotionFallback!=="still") errors.push("clip requires a still reduced-motion fallback");
  return {valid:errors.length===0,errors};
}
export function chooseMotionClip(clip, {reducedMotion=false} = {}) {
  const result=validateMotionClip(clip);
  if (!result.valid) throw new Error(result.errors.join("; "));
  return reducedMotion ? "still" : clip.id;
}
