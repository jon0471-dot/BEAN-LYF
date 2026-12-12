/**
 * Versioned, local-first creator contracts shared by the desktop UI and SQLite-backed
 * native layer. These validators check data shape and lexical paths only; they do not
 * prove that a file exists, authenticate a generator, or establish real AI inference.
 */

export const CREATOR_SCHEMA_VERSION = 1 as const;
export const MAX_CREATOR_ASSET_BYTES = 64 * 1024 * 1024;
export const MAX_CREATOR_IMAGE_DIMENSION = 8192;
export const MAX_CREATOR_IMAGE_PIXELS = 40_000_000;

export type CharacterKind = "animal" | "creature" | "fictional" | "human_avatar";
export type ArtStyle =
  | "anime"
  | "pixel"
  | "blocky_voxel"
  | "illustration_2d"
  | "cartoon_3d"
  | "low_poly"
  | "watercolor"
  | "comic"
  | "clay"
  | "realistic_illustration"
  | "custom";
export type AssetOrigin = "user_import" | "local_generated" | "edited" | "bundled";
export type ReviewState = "draft" | "pending_review" | "approved" | "rejected" | "archived";
export type CreatorBriefState = "draft" | "ready_for_review" | "approved" | "rejected";

export interface CharacterAppearanceV1 {
  traits: string[];
  palette: string[];
  proportions?: string;
  outfit?: string;
  accessories?: string[];
}

export interface CharacterArtDirectionV1 {
  style: ArtStyle;
  customStyleDescription?: string;
  notes?: string;
}

export interface CharacterProfileV1 {
  schemaVersion: 1;
  id: string;
  name: string;
  kind: CharacterKind;
  description: string;
  appearance: CharacterAppearanceV1;
  artDirection: CharacterArtDirectionV1;
  referenceAssetIds: string[];
  currentVersion: number;
  createdAt: string;
  updatedAt: string;
}

export interface CharacterVersionV1 {
  characterId: string;
  version: number;
  profileSnapshot: CharacterProfileV1;
  reviewState: ReviewState;
  createdAt: string;
  approvedAt?: string;
}

export interface GenerationProvenanceV1 {
  modelId: string;
  modelVersion: string;
  modelSha256: string;
  runtimeId: string;
  runtimeRevision: string;
  runtimeSha256: string;
  requestId: string;
  generatedAt: string;
}

export interface CharacterAssetV1 {
  schemaVersion: 1;
  id: string;
  characterId: string;
  origin: AssetOrigin;
  relativePath: string;
  mediaType: "image/png" | "image/jpeg" | "image/webp" | "image/svg+xml";
  byteLength: number;
  sha256: string;
  width: number;
  height: number;
  promptOrEditNotes?: string;
  sourceAssetIds: string[];
  reviewState: ReviewState;
  createdAt: string;
  provenance?: GenerationProvenanceV1;
}

export interface HumanImageConsentV1 {
  schemaVersion: 1;
  assetId: string;
  consentVersion: string;
  consentedAt: string;
  permissionConfirmed: true;
}

export interface CreatorBriefV1 {
  schemaVersion: 1;
  id: string;
  characterId?: string;
  name: string;
  subjectKind: CharacterKind;
  description: string;
  appearance: CharacterAppearanceV1;
  artDirection: CharacterArtDirectionV1;
  referenceAssetIds: string[];
  state: CreatorBriefState;
  createdAt: string;
  updatedAt: string;
}

export interface ContractValidation {
  valid: boolean;
  errors: string[];
}

type JsonObject = Record<string, unknown>;

function isObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasOnlyKeys(value: JsonObject, keys: readonly string[]): boolean {
  return Object.keys(value).every((key) => keys.includes(key));
}

function validId(value: unknown): value is string {
  return typeof value === "string" && value.length >= 1 && value.length <= 128
    && /^[A-Za-z0-9][A-Za-z0-9._:-]*$/.test(value);
}

function validText(value: unknown, max: number, allowEmpty = false): value is string {
  return typeof value === "string" && value.length <= max
    && (allowEmpty || value.trim().length > 0);
}

function validTimestamp(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,9})?(Z|[+-]\d{2}:\d{2})$/.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);
  const offset = match[7];
  const leapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const monthDays = [31, leapYear ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (month < 1 || month > 12 || day < 1 || day > monthDays[month - 1]
    || hour > 23 || minute > 59 || second > 59) return false;
  if (offset !== "Z") {
    const offsetHour = Number(offset.slice(1, 3));
    const offsetMinute = Number(offset.slice(4, 6));
    if (offsetHour > 23 || offsetMinute > 59) return false;
  }
  return Number.isFinite(Date.parse(value));
}

function validStringArray(value: unknown, maxItems: number, maxLength: number): value is string[] {
  return Array.isArray(value) && value.length <= maxItems
    && value.every((item) => validText(item, maxLength));
}

function validUniqueIds(value: unknown): value is string[] {
  return validStringArray(value, 64, 128)
    && value.every(validId)
    && new Set(value).size === value.length;
}

function validKind(value: unknown): value is CharacterKind {
  return value === "animal" || value === "creature" || value === "fictional" || value === "human_avatar";
}

function validStyle(value: unknown): value is ArtStyle {
  return value === "anime" || value === "pixel" || value === "blocky_voxel"
    || value === "illustration_2d" || value === "cartoon_3d" || value === "low_poly"
    || value === "watercolor" || value === "comic" || value === "clay"
    || value === "realistic_illustration" || value === "custom";
}

function validReviewState(value: unknown): value is ReviewState {
  return value === "draft" || value === "pending_review" || value === "approved"
    || value === "rejected" || value === "archived";
}

function validateAppearance(value: unknown): string[] {
  if (!isObject(value) || !hasOnlyKeys(value, ["traits", "palette", "proportions", "outfit", "accessories"])) {
    return ["appearance must be an object with only supported fields"];
  }
  const errors: string[] = [];
  if (!validStringArray(value.traits, 64, 160)) errors.push("appearance.traits is invalid");
  if (!validStringArray(value.palette, 24, 48)) errors.push("appearance.palette is invalid");
  if (value.proportions !== undefined && !validText(value.proportions, 500)) errors.push("appearance.proportions is invalid");
  if (value.outfit !== undefined && !validText(value.outfit, 500)) errors.push("appearance.outfit is invalid");
  if (value.accessories !== undefined && !validStringArray(value.accessories, 64, 120)) errors.push("appearance.accessories is invalid");
  return errors;
}

function validateArtDirection(value: unknown): string[] {
  if (!isObject(value) || !hasOnlyKeys(value, ["style", "customStyleDescription", "notes"])) {
    return ["artDirection must be an object with only supported fields"];
  }
  const errors: string[] = [];
  if (!validStyle(value.style)) errors.push("artDirection.style is unsupported");
  if (value.customStyleDescription !== undefined && !validText(value.customStyleDescription, 500)) {
    errors.push("artDirection.customStyleDescription is invalid");
  }
  if (value.notes !== undefined && !validText(value.notes, 1200)) errors.push("artDirection.notes is invalid");
  if (value.style === "custom" && !validText(value.customStyleDescription, 500)) {
    errors.push("custom art direction requires customStyleDescription");
  }
  return errors;
}

/** Reject lexical traversal and platform-specific absolute paths before filesystem checks. */
export function isSafeRelativeAssetPath(value: unknown): value is string {
  if (typeof value !== "string" || value.length < 1 || value.length > 512) return false;
  if (value.startsWith("/") || value.startsWith("\\") || value.includes("\\")
    || value.includes(":") || /[\u0000-\u001f\u007f]/.test(value)) return false;
  const segments = value.split("/");
  const windowsDeviceName = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\..*)?$/i;
  return segments.every((part) => part.length > 0 && part !== "." && part !== ".."
    && !part.endsWith(".") && !part.endsWith(" ")
    && !windowsDeviceName.test(part))
    && !/%2f|%5c/i.test(value);
}

function validSha256(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
}

function validateGenerationProvenance(value: unknown): string[] {
  if (!isObject(value) || !hasOnlyKeys(value, [
    "modelId", "modelVersion", "modelSha256", "runtimeId", "runtimeRevision",
    "runtimeSha256", "requestId", "generatedAt",
  ])) return ["provenance must be a supported object"];
  const errors: string[] = [];
  for (const field of ["modelId", "modelVersion", "runtimeId", "requestId"] as const) {
    if (!validText(value[field], 128)) errors.push("provenance." + field + " is invalid");
  }
  if (!validSha256(value.modelSha256)) errors.push("provenance.modelSha256 is invalid");
  if (!validSha256(value.runtimeSha256)) errors.push("provenance.runtimeSha256 is invalid");
  if (typeof value.runtimeRevision !== "string" || !/^[0-9a-f]{40}$/.test(value.runtimeRevision)) {
    errors.push("provenance.runtimeRevision is invalid");
  }
  if (!validTimestamp(value.generatedAt)) errors.push("provenance.generatedAt is invalid");
  return errors;
}

export function validateCharacterProfileV1(value: unknown): ContractValidation {
  if (!isObject(value) || !hasOnlyKeys(value, [
    "schemaVersion", "id", "name", "kind", "description", "appearance", "artDirection",
    "referenceAssetIds", "currentVersion", "createdAt", "updatedAt",
  ])) return { valid: false, errors: ["profile must be a supported object"] };
  const errors: string[] = [];
  if (value.schemaVersion !== CREATOR_SCHEMA_VERSION) errors.push("unsupported profile schemaVersion");
  if (!validId(value.id)) errors.push("profile.id is invalid");
  if (!validText(value.name, 80)) errors.push("profile.name is invalid");
  if (!validKind(value.kind)) errors.push("profile.kind is unsupported");
  if (!validText(value.description, 4000, true)) errors.push("profile.description is invalid");
  errors.push(...validateAppearance(value.appearance));
  errors.push(...validateArtDirection(value.artDirection));
  if (!validUniqueIds(value.referenceAssetIds)) errors.push("profile.referenceAssetIds must be unique valid IDs");
  if (!Number.isSafeInteger(value.currentVersion) || (value.currentVersion as number) < 1) {
    errors.push("profile.currentVersion must be a positive safe integer");
  }
  if (!validTimestamp(value.createdAt)) errors.push("profile.createdAt is invalid");
  if (!validTimestamp(value.updatedAt)) errors.push("profile.updatedAt is invalid");
  if (validTimestamp(value.createdAt) && validTimestamp(value.updatedAt)
    && Date.parse(value.updatedAt) < Date.parse(value.createdAt)) {
    errors.push("profile.updatedAt cannot precede createdAt");
  }
  return { valid: errors.length === 0, errors };
}

export function validateCharacterVersionV1(value: unknown): ContractValidation {
  if (!isObject(value) || !hasOnlyKeys(value, [
    "characterId", "version", "profileSnapshot", "reviewState", "createdAt", "approvedAt",
  ])) return { valid: false, errors: ["character version must be a supported object"] };
  const errors: string[] = [];
  if (!validId(value.characterId)) errors.push("version.characterId is invalid");
  if (!Number.isSafeInteger(value.version) || (value.version as number) < 1) errors.push("version.version is invalid");
  const profile = validateCharacterProfileV1(value.profileSnapshot);
  if (!profile.valid) errors.push(...profile.errors.map((item) => "version." + item));
  if (isObject(value.profileSnapshot) && value.profileSnapshot.id !== value.characterId) {
    errors.push("version profileSnapshot must belong to characterId");
  }
  if (isObject(value.profileSnapshot) && value.profileSnapshot.currentVersion !== value.version) {
    errors.push("version must match profileSnapshot.currentVersion");
  }
  if (isObject(value.profileSnapshot) && value.createdAt !== value.profileSnapshot.updatedAt) {
    errors.push("version.createdAt must match profileSnapshot.updatedAt");
  }
  if (!validReviewState(value.reviewState)) errors.push("version.reviewState is invalid");
  if (!validTimestamp(value.createdAt)) errors.push("version.createdAt is invalid");
  if (value.approvedAt !== undefined && !validTimestamp(value.approvedAt)) errors.push("version.approvedAt is invalid");
  if (value.reviewState === "approved" && value.approvedAt === undefined) errors.push("approved version requires approvedAt");
  if (value.reviewState !== "approved" && value.approvedAt !== undefined) errors.push("unapproved version cannot have approvedAt");
  return { valid: errors.length === 0, errors };
}

export function validateCharacterAssetV1(value: unknown): ContractValidation {
  if (!isObject(value) || !hasOnlyKeys(value, [
    "schemaVersion", "id", "characterId", "origin", "relativePath", "mediaType", "byteLength",
    "sha256", "width", "height", "promptOrEditNotes", "sourceAssetIds", "reviewState", "createdAt", "provenance",
  ])) return { valid: false, errors: ["asset must be a supported object"] };
  const errors: string[] = [];
  if (value.schemaVersion !== CREATOR_SCHEMA_VERSION) errors.push("unsupported asset schemaVersion");
  if (!validId(value.id)) errors.push("asset.id is invalid");
  if (!validId(value.characterId)) errors.push("asset.characterId is invalid");
  const origin = value.origin;
  if (origin !== "user_import" && origin !== "local_generated" && origin !== "edited" && origin !== "bundled") {
    errors.push("asset.origin is invalid");
  }
  if (!isSafeRelativeAssetPath(value.relativePath)) errors.push("asset.relativePath is unsafe");
  if (value.mediaType !== "image/png" && value.mediaType !== "image/jpeg"
    && value.mediaType !== "image/webp" && value.mediaType !== "image/svg+xml") {
    errors.push("asset.mediaType is unsupported");
  }
  if (!Number.isSafeInteger(value.byteLength) || (value.byteLength as number) < 1
    || (value.byteLength as number) > MAX_CREATOR_ASSET_BYTES) errors.push("asset.byteLength is outside limits");
  if (!validSha256(value.sha256)) errors.push("asset.sha256 is invalid");
  if (!Number.isSafeInteger(value.width) || (value.width as number) < 1
    || (value.width as number) > MAX_CREATOR_IMAGE_DIMENSION) errors.push("asset.width is invalid");
  if (!Number.isSafeInteger(value.height) || (value.height as number) < 1
    || (value.height as number) > MAX_CREATOR_IMAGE_DIMENSION) errors.push("asset.height is invalid");
  if (Number.isSafeInteger(value.width) && Number.isSafeInteger(value.height)
    && (value.width as number) * (value.height as number) > MAX_CREATOR_IMAGE_PIXELS) {
    errors.push("asset pixel count exceeds limits");
  }
  if (value.promptOrEditNotes !== undefined && !validText(value.promptOrEditNotes, 4096, true)) {
    errors.push("asset.promptOrEditNotes is invalid");
  }
  if (!validUniqueIds(value.sourceAssetIds) || value.sourceAssetIds.includes(value.id as string)) {
    errors.push("asset.sourceAssetIds must be unique valid IDs without self-reference");
  }
  if (!validReviewState(value.reviewState)) errors.push("asset.reviewState is invalid");
  if (!validTimestamp(value.createdAt)) errors.push("asset.createdAt is invalid");
  if (origin === "local_generated") {
    errors.push(...validateGenerationProvenance(value.provenance));
  } else if (value.provenance !== undefined) {
    errors.push(...validateGenerationProvenance(value.provenance));
  }
  if (origin === "edited" && Array.isArray(value.sourceAssetIds) && value.sourceAssetIds.length === 0) {
    errors.push("edited asset requires at least one sourceAssetId");
  }
  return { valid: errors.length === 0, errors };
}

export function validateHumanImageConsentV1(value: unknown): ContractValidation {
  if (!isObject(value) || !hasOnlyKeys(value, [
    "schemaVersion", "assetId", "consentVersion", "consentedAt", "permissionConfirmed",
  ])) return { valid: false, errors: ["human image consent must be a supported object"] };
  const errors: string[] = [];
  if (value.schemaVersion !== CREATOR_SCHEMA_VERSION) errors.push("unsupported consent schemaVersion");
  if (!validId(value.assetId)) errors.push("consent.assetId is invalid");
  if (!validText(value.consentVersion, 64)) errors.push("consent.consentVersion is invalid");
  if (!validTimestamp(value.consentedAt)) errors.push("consent.consentedAt is invalid");
  if (value.permissionConfirmed !== true) errors.push("explicit image ownership or permission confirmation is required");
  return { valid: errors.length === 0, errors };
}

export function validateCreatorBriefV1(value: unknown): ContractValidation {
  if (!isObject(value) || !hasOnlyKeys(value, [
    "schemaVersion", "id", "characterId", "name", "subjectKind", "description", "appearance",
    "artDirection", "referenceAssetIds", "state", "createdAt", "updatedAt",
  ])) return { valid: false, errors: ["creator brief must be a supported object"] };
  const errors: string[] = [];
  if (value.schemaVersion !== CREATOR_SCHEMA_VERSION) errors.push("unsupported brief schemaVersion");
  if (!validId(value.id)) errors.push("brief.id is invalid");
  if (value.characterId !== undefined && !validId(value.characterId)) errors.push("brief.characterId is invalid");
  if (!validText(value.name, 80)) errors.push("brief.name is invalid");
  if (!validKind(value.subjectKind)) errors.push("brief.subjectKind is unsupported");
  if (!validText(value.description, 4000, true)) errors.push("brief.description is invalid");
  errors.push(...validateAppearance(value.appearance));
  errors.push(...validateArtDirection(value.artDirection));
  if (!validUniqueIds(value.referenceAssetIds)) errors.push("brief.referenceAssetIds must be unique valid IDs");
  if (value.characterId === undefined && Array.isArray(value.referenceAssetIds) && value.referenceAssetIds.length > 0) {
    errors.push("unlinked creator briefs cannot reference character assets");
  }
  if (value.state !== "draft" && value.state !== "ready_for_review" && value.state !== "approved" && value.state !== "rejected") {
    errors.push("brief.state is invalid");
  }
  if (!validTimestamp(value.createdAt)) errors.push("brief.createdAt is invalid");
  if (!validTimestamp(value.updatedAt)) errors.push("brief.updatedAt is invalid");
  if (validTimestamp(value.createdAt) && validTimestamp(value.updatedAt)
    && Date.parse(value.updatedAt) < Date.parse(value.createdAt)) {
    errors.push("brief.updatedAt cannot precede createdAt");
  }
  return { valid: errors.length === 0, errors };
}
