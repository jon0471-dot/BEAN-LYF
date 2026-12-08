import type { ArtStyle, CharacterKind, CharacterProfileV1, CreatorBriefV1, CreatorBriefState } from "./creator-contract";

export interface CreatorFormValues {
  name: string; kind: CharacterKind; description: string; traitsText: string; paletteText: string;
  proportions: string; outfit: string; accessoriesText: string; style: ArtStyle;
  customStyleDescription: string; artNotes: string;
}
export function splitCreatorItems(value: string, maxItems: number, maxLength: number): string[] {
  const values = value.split(/[\n,]+/u).map((part) => part.trim()).filter(Boolean);
  const result: string[] = [];
  for (const item of values) {
    const normalized = item.slice(0, maxLength);
    if (normalized && !result.includes(normalized)) result.push(normalized);
    if (result.length >= maxItems) break;
  }
  return result;
}
function appearance(values: CreatorFormValues): CharacterProfileV1["appearance"] {
  const result: CharacterProfileV1["appearance"] = {
    traits: splitCreatorItems(values.traitsText, 64, 160),
    palette: splitCreatorItems(values.paletteText, 24, 48),
  };
  const proportions = values.proportions.trim(), outfit = values.outfit.trim();
  const accessories = splitCreatorItems(values.accessoriesText, 64, 120);
  if (proportions) result.proportions = proportions.slice(0, 500);
  if (outfit) result.outfit = outfit.slice(0, 500);
  if (accessories.length) result.accessories = accessories;
  return result;
}
function artDirection(values: CreatorFormValues): CharacterProfileV1["artDirection"] {
  const result: CharacterProfileV1["artDirection"] = { style: values.style };
  const custom = values.customStyleDescription.trim(), notes = values.artNotes.trim();
  if (values.style === "custom" && custom) result.customStyleDescription = custom.slice(0, 500);
  if (notes) result.notes = notes.slice(0, 1200);
  return result;
}
export function buildCharacterProfile(
  values: CreatorFormValues, previous: CharacterProfileV1 | null = null,
  now = new Date().toISOString(), id = crypto.randomUUID(),
): CharacterProfileV1 {
  return {
    schemaVersion: 1, id: previous?.id ?? id, name: values.name.trim().slice(0, 80),
    kind: values.kind, description: values.description.trim().slice(0, 4000),
    appearance: appearance(values), artDirection: artDirection(values),
    referenceAssetIds: previous?.referenceAssetIds ?? [],
    currentVersion: previous ? previous.currentVersion + 1 : 1,
    createdAt: previous?.createdAt ?? now, updatedAt: now,
  };
}
export function buildCreatorBrief(
  values: CreatorFormValues, state: Extract<CreatorBriefState, "draft" | "ready_for_review">,
  characterId?: string, now = new Date().toISOString(), id = crypto.randomUUID(),
): CreatorBriefV1 {
  const result: CreatorBriefV1 = {
    schemaVersion: 1, id, name: values.name.trim().slice(0, 80), subjectKind: values.kind,
    description: values.description.trim().slice(0, 4000), appearance: appearance(values),
    artDirection: artDirection(values), referenceAssetIds: [], state, createdAt: now, updatedAt: now,
  };
  if (characterId) result.characterId = characterId;
  return result;
}