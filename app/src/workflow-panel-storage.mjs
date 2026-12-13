const PREFIX = "bean-lyf:workflow-panel:";
const MAX_BYTES = 65536;
const isValidId = (id) => typeof id === "string" && /^[a-z0-9-]{3,64}$/.test(id);
export function readWorkflowPanelState(id, fallback = null) {
  if (!isValidId(id) || !globalThis.localStorage) return fallback;
  try {
    const raw = globalThis.localStorage.getItem(PREFIX + id);
    if (typeof raw !== "string" || raw.length > MAX_BYTES) return fallback;
    return JSON.parse(raw);
  } catch { return fallback; }
}
export function writeWorkflowPanelState(id, value) {
  if (!isValidId(id) || !globalThis.localStorage) return false;
  try {
    const raw = JSON.stringify(value);
    if (typeof raw !== "string" || raw.length > MAX_BYTES) return false;
    globalThis.localStorage.setItem(PREFIX + id, raw);
    return true;
  } catch { return false; }
}
