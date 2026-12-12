function minute(value) { return Number.isInteger(value)&&value>=0&&value<1440; }
export function normalizeQuietHours(input={}) {
  if (!input || typeof input!=="object" || Array.isArray(input)) throw new Error("quiet hours must be an object");
  const {enabled=false,startMinute=1320,endMinute=420}=input;
  if (typeof enabled!=="boolean"||!minute(startMinute)||!minute(endMinute)) throw new Error("quiet hours values are invalid");
  if (enabled&&startMinute===endMinute) throw new Error("enabled quiet hours must have a non-zero duration");
  return {enabled,startMinute,endMinute};
}
export function isQuietHours(schedule, localMinute) {
  const s=normalizeQuietHours(schedule);
  if (!minute(localMinute)) throw new Error("local minute is invalid");
  if (!s.enabled) return false;
  return s.startMinute<s.endMinute
    ? localMinute>=s.startMinute&&localMinute<s.endMinute
    : localMinute>=s.startMinute||localMinute<s.endMinute;
}
