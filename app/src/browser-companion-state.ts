export interface BrowserCompanionRuntimeState {
  resting: boolean;
  interactionCount: number;
  lastInteractedAt: string | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** Validate saved runtime values while supplying defaults for older companion records. */
export function normalizeBrowserCompanionRuntimeState(value: unknown): BrowserCompanionRuntimeState | null {
  if (!isRecord(value)) return null;
  const resting = value.resting;
  const interactionCount = value.interactionCount;
  const lastInteractedAt = value.lastInteractedAt;
  if (resting !== undefined && typeof resting !== "boolean") return null;
  if (interactionCount !== undefined
    && (!Number.isSafeInteger(interactionCount) || Number(interactionCount) < 0)) return null;
  if (lastInteractedAt !== undefined && lastInteractedAt !== null
    && (typeof lastInteractedAt !== "string" || lastInteractedAt.length > 80
      || !Number.isFinite(Date.parse(lastInteractedAt)))) return null;
  return {
    resting: resting === undefined ? false : resting,
    interactionCount: interactionCount === undefined ? 0 : Number(interactionCount),
    lastInteractedAt: lastInteractedAt === undefined ? null : lastInteractedAt as string | null,
  };
}
