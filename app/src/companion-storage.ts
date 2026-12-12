import {
  readBrowserJsonArray,
  saveBrowserPetLifeSnapshots,
  type PetLifeStorage,
} from "./pet-life";

export interface BrowserCompanionRecord extends Record<string, unknown> {
  id: string;
  name: string;
  appearance: string;
  personality: string;
  purpose: string;
  accent: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  resting?: boolean;
  interactionCount?: number;
  lastInteractedAt?: string | null;
}

export function isBrowserCompanionRecord(value: unknown): value is BrowserCompanionRecord {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const item = value as Record<string, unknown>;
  const boundedString = (field: unknown, maximum: number): field is string =>
    typeof field === "string" && field.trim().length > 0 && field.length <= maximum;

  if (!boundedString(item.id, 128)
    || !boundedString(item.name, 80)
    || !boundedString(item.appearance, 1200)
    || !boundedString(item.personality, 500)
    || !boundedString(item.purpose, 500)
    || typeof item.accent !== "string"
    || !/^#[0-9a-fA-F]{6}$/.test(item.accent)
    || typeof item.isActive !== "boolean"
    || !boundedString(item.createdAt, 80)
    || !boundedString(item.updatedAt, 80)) return false;

  if ("resting" in item && typeof item.resting !== "boolean") return false;
  if ("interactionCount" in item
    && (!Number.isSafeInteger(item.interactionCount) || Number(item.interactionCount) < 0)) return false;
  if ("lastInteractedAt" in item
    && item.lastInteractedAt !== null && typeof item.lastInteractedAt !== "string") return false;
  return true;
}

export function updateBrowserCompanionRecord(
  storage: PetLifeStorage,
  companionId: string,
  update: (item: BrowserCompanionRecord) => Record<string, unknown>,
): void {
  if (!companionId || companionId.length > 128) {
    throw new Error("Companion preview identity is invalid");
  }
  const records = readBrowserJsonArray(
    storage,
    "bean-lyf-companions",
    isBrowserCompanionRecord,
  );
  const ids = new Set<string>();
  for (const record of records) {
    if (ids.has(record.id)) {
      throw new Error("Companion preview data contains duplicate identities; original data was preserved");
    }
    ids.add(record.id);
  }

  const index = records.findIndex((item) => item.id === companionId);
  if (index < 0) throw new Error("Companion identity was not found");
  const next = update({ ...records[index] });
  if (!isBrowserCompanionRecord(next)) {
    throw new Error("Companion preview update failed identity validation; original data was preserved");
  }
  if (next.id !== companionId) {
    throw new Error("Companion preview update cannot change identity; original data was preserved");
  }
  records[index] = next;
  saveBrowserPetLifeSnapshots(storage, [], [
    { key: "bean-lyf-companions", value: JSON.stringify(records) },
  ]);
}

/** Increment a browser companion counter without ever producing an invalid unsafe integer. */
export function incrementInteractionCount(value: unknown): number {
  const current = Number.isSafeInteger(value) && Number(value) >= 0 ? Number(value) : 0;
  return current >= Number.MAX_SAFE_INTEGER ? Number.MAX_SAFE_INTEGER : current + 1;
}
