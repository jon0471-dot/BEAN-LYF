export interface CreatorStorageAdapter {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface CreatorStorageWrite {
  key: string;
  value: string;
}

/** Read a local record collection without treating corrupt bytes as an empty collection. */
export function readBrowserRecords<T>(
  storage: CreatorStorageAdapter,
  key: string,
  isValidRecord: (value: unknown) => boolean,
): T[] {
  if (!key || key.trim().length === 0 || key.length > 512) {
    throw new Error("Creator Studio storage key is invalid");
  }

  const encoded = storage.getItem(key);
  if (encoded === null) return [];

  let parsed: unknown;
  try {
    parsed = JSON.parse(encoded);
  } catch {
    throw new Error(`Creator Studio record '${key}' is not valid JSON; original data was preserved`);
  }
  if (!Array.isArray(parsed)) {
    throw new Error(`Creator Studio record '${key}' is not an array; original data was preserved`);
  }

  const records: T[] = [];
  const recordIds = new Set<string>();
  const versionIds = new Set<string>();
  for (let index = 0; index < parsed.length; index += 1) {
    const record: unknown = parsed[index];
    if (!isValidRecord(record)) {
      throw new Error(
        `Creator Studio record '${key}' item ${index + 1} is invalid; original data was preserved`,
      );
    }
    if (record !== null && typeof record === "object" && !Array.isArray(record)) {
      const value = record as Record<string, unknown>;
      if (typeof value.id === "string") {
        if (recordIds.has(value.id)) {
          throw new Error(`Creator Studio record '${key}' contains duplicate identities; original data was preserved`);
        }
        recordIds.add(value.id);
      }
      if (typeof value.characterId === "string" && Number.isSafeInteger(value.version)) {
        const versionId = JSON.stringify([value.characterId, value.version]);
        if (versionIds.has(versionId)) {
          throw new Error(`Creator Studio record '${key}' contains duplicate character version identities; original data was preserved`);
        }
        versionIds.add(versionId);
      }
    }
    records.push(record as T);
  }
  return records;
}

/** Apply one or more local writes as a rollback-safe storage batch. */
export function writeBrowserBatch(
  storage: CreatorStorageAdapter,
  updates: CreatorStorageWrite[],
): void {
  if (updates.length === 0) return;

  const keys = new Set<string>();
  const prepared = updates.map(({ key, value }) => {
    if (typeof key !== "string" || key.trim().length === 0 || key.length > 512) {
      throw new Error("Creator Studio storage write contains an invalid key");
    }
    if (typeof value !== "string") {
      throw new Error("Creator Studio storage write contains a non-string value");
    }
    if (keys.has(key)) {
      throw new Error("Creator Studio storage write contains a duplicate key");
    }
    keys.add(key);
    return { key, value };
  });

  // Snapshot every original value before changing any key.
  const previous = prepared.map(({ key }) => ({ key, value: storage.getItem(key) }));
  const attempted: string[] = [];
  try {
    for (const item of prepared) {
      attempted.push(item.key);
      storage.setItem(item.key, item.value);
    }
  } catch (error) {
    const rollbackErrors: unknown[] = [];
    for (const key of attempted.reverse()) {
      const oldValue = previous.find((item) => item.key === key)?.value ?? null;
      try {
        if (oldValue === null) storage.removeItem(key);
        else storage.setItem(key, oldValue);
      } catch (rollbackError) {
        rollbackErrors.push(rollbackError);
      }
    }
    if (rollbackErrors.length > 0) {
      throw new Error(
        `Creator Studio save failed and rollback was incomplete: ${String(error)}; ${rollbackErrors.map(String).join("; ")}; original storage may need recovery`,
      );
    }
    throw error;
  }
}

export interface CreatorVersionGateProfile {
  id: string;
  currentVersion: number;
  createdAt: string;
  updatedAt: string;
}
export interface CreatorVersionGateEntry { characterId: string; version: number; }

/** Match native SQLite's immutable identity and monotonic version-save rules in browser preview. */
export function assertCreatorVersionTransition(
  previous: CreatorVersionGateProfile | null,
  next: CreatorVersionGateProfile,
  versions: CreatorVersionGateEntry[],
): void {
  if (!Number.isSafeInteger(next.currentVersion) || next.currentVersion < 1) {
    throw new Error("Creator character version must be a positive safe integer");
  }
  if (previous === null) {
    if (next.currentVersion !== 1) throw new Error("a new character must begin at version 1");
    if (versions.some((item) => item.characterId === next.id)) {
      throw new Error("orphaned creator version history already exists for this character");
    }
  } else {
    if (next.id !== previous.id) throw new Error("character identity is immutable");
    if (!Number.isSafeInteger(previous.currentVersion) || previous.currentVersion < 1
      || !Number.isSafeInteger(previous.currentVersion + 1)) {
      throw new Error("creator character version overflow");
    }
    if (next.currentVersion !== previous.currentVersion + 1) {
      throw new Error("stale character edit: create the next version from the latest profile");
    }
    if (next.createdAt !== previous.createdAt) throw new Error("character createdAt is immutable");
    const previousTime = Date.parse(previous.updatedAt);
    const nextTime = Date.parse(next.updatedAt);
    if (!Number.isFinite(previousTime) || !Number.isFinite(nextTime) || nextTime < previousTime) {
      throw new Error("profile.updatedAt cannot move backwards");
    }
  }
  if (versions.some((item) => item.characterId === next.id && item.version === next.currentVersion)) {
    throw new Error("creator version identity already exists");
  }
}


export interface CreatorBriefGateRecord {
  id: string;
  createdAt: string;
  updatedAt: string;
  state: string;
}

/** Keep browser brief writes consistent with native review locks and immutable creation identity. */
export function assertCreatorBriefUpdate(
  previous: CreatorBriefGateRecord,
  next: CreatorBriefGateRecord,
): void {
  if (next.id !== previous.id) throw new Error("creator brief identity is immutable");
  if (next.createdAt !== previous.createdAt) throw new Error("brief createdAt is immutable");
  if (previous.state !== "draft" && previous.state !== "ready_for_review") {
    throw new Error("a reviewed creator brief cannot be overwritten");
  }
  const previousTime = Date.parse(previous.updatedAt);
  const nextTime = Date.parse(next.updatedAt);
  if (!Number.isFinite(previousTime) || !Number.isFinite(nextTime) || nextTime < previousTime) {
    throw new Error("brief updatedAt cannot move backwards");
  }
}

export function assertCreatorBriefDeletable(brief: CreatorBriefGateRecord): void {
  if (brief.state !== "draft" && brief.state !== "ready_for_review") {
    throw new Error("only an unreviewed creator brief can be deleted");
  }
}
