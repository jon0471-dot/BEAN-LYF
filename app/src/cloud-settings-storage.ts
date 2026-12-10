export type CloudSidePreference = "auto" | "left" | "right";

export interface ImaginationCloudSettings {
  openOnPetClick: boolean;
  historyConsent: boolean;
  closeOnBlur: boolean;
  preferredSide: CloudSidePreference;
}

export interface CloudSettingsStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface CloudSettingsReadResult {
  settings: ImaginationCloudSettings;
  preservedFields: Record<string, unknown>;
  healthy: boolean;
  error?: string;
}

export function readCloudSettings(
  storage: CloudSettingsStorage,
  key: string,
  defaults: ImaginationCloudSettings,
): CloudSettingsReadResult {
  const fallback = (): ImaginationCloudSettings => ({ ...defaults });
  if (!key || key.trim().length === 0 || key.length > 512) {
    return {
      settings: fallback(),
      preservedFields: {},
      healthy: false,
      error: "Cloud settings key is invalid. Original preferences were not changed.",
    };
  }

  let encoded: string | null;
  try {
    encoded = storage.getItem(key);
  } catch (error) {
    return {
      settings: fallback(),
      preservedFields: {},
      healthy: false,
      error: "Cloud settings could not be read: " + String(error),
    };
  }
  if (encoded === null) {
    return { settings: fallback(), preservedFields: {}, healthy: true };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(encoded);
  } catch {
    return {
      settings: fallback(),
      preservedFields: {},
      healthy: false,
      error: "Saved Cloud preferences are not valid JSON; the original preference record was preserved.",
    };
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    return {
      settings: fallback(),
      preservedFields: {},
      healthy: false,
      error: "Saved Cloud preferences have an invalid data shape; the original preference record was preserved.",
    };
  }

  const record = parsed as Record<string, unknown>;
  const booleanFields = ["openOnPetClick", "historyConsent", "closeOnBlur"] as const;
  for (const field of booleanFields) {
    if (field in record && typeof record[field] !== "boolean") {
      return {
        settings: fallback(),
        preservedFields: {},
        healthy: false,
        error: `Saved Cloud preference '${field}' is invalid; the original preference record was preserved.`,
      };
    }
  }
  if ("preferredSide" in record
    && record.preferredSide !== "auto"
    && record.preferredSide !== "left"
    && record.preferredSide !== "right") {
    return {
      settings: fallback(),
      preservedFields: {},
      healthy: false,
      error: "Saved Cloud preference 'preferredSide' is invalid; the original preference record was preserved.",
    };
  }

  const preservedFields: Record<string, unknown> = {};
  for (const [field, value] of Object.entries(record)) {
    if (!["openOnPetClick", "historyConsent", "closeOnBlur", "preferredSide"].includes(field)) {
      preservedFields[field] = value;
    }
  }

  return {
    settings: {
      openOnPetClick: record.openOnPetClick === undefined ? defaults.openOnPetClick : record.openOnPetClick as boolean,
      historyConsent: record.historyConsent === undefined ? defaults.historyConsent : record.historyConsent as boolean,
      closeOnBlur: record.closeOnBlur === undefined ? defaults.closeOnBlur : record.closeOnBlur as boolean,
      preferredSide: record.preferredSide === undefined ? defaults.preferredSide : record.preferredSide as CloudSidePreference,
    },
    preservedFields,
    healthy: true,
  };
}

export function writeCloudSettings(
  storage: CloudSettingsStorage,
  key: string,
  settings: ImaginationCloudSettings,
  preservedFields: Record<string, unknown> = {},
  healthy = true,
): void {
  if (!healthy) {
    throw new Error("Cloud preferences are unreadable; original preference data was preserved and cannot be overwritten");
  }
  if (!key || key.trim().length === 0 || key.length > 512) {
    throw new Error("Cloud settings key is invalid");
  }
  if (typeof settings.openOnPetClick !== "boolean"
    || typeof settings.historyConsent !== "boolean"
    || typeof settings.closeOnBlur !== "boolean"
    || !["auto", "left", "right"].includes(settings.preferredSide)) {
    throw new Error("Cloud settings contain an invalid known preference");
  }
  storage.setItem(key, JSON.stringify({ ...preservedFields, ...settings }));
}
