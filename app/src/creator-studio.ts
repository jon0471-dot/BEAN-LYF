import { invoke, isTauri } from "@tauri-apps/api/core";
import {
  validateCharacterProfileV1, validateCharacterVersionV1, validateCreatorBriefV1,
  type ArtStyle, type CharacterKind, type CharacterProfileV1,
  type CharacterVersionV1, type CreatorBriefV1,
} from "./creator-contract";
import { buildCharacterProfile, buildCreatorBrief, type CreatorFormValues } from "./creator-model";
import {
  assertCreatorBriefDeletable, assertCreatorBriefUpdate,
  assertCreatorVersionTransition, readBrowserRecords, writeBrowserBatch,
} from "./creator-storage";

type Toast = (message: string) => void;
type Navigate = () => void;
const desktop = isTauri();
const characterKey = "bean-lyf-creator-characters-v1";
const versionKey = "bean-lyf-creator-versions-v1";
const briefKey = "bean-lyf-creator-briefs-v1";
let pendingEdit: CharacterProfileV1 | null = null;

const kinds: Record<CharacterKind, string> = {
  animal: "Animal", creature: "Fantasy creature",
  fictional: "Original fictional character", human_avatar: "Human avatar",
};
const styles: Array<{ value: ArtStyle; label: string }> = [
  { value: "anime", label: "Anime / manga" }, { value: "pixel", label: "Pixel art" },
  { value: "blocky_voxel", label: "Blocky / voxel" }, { value: "illustration_2d", label: "2D illustration" },
  { value: "cartoon_3d", label: "3D cartoon" }, { value: "low_poly", label: "Low-poly" },
  { value: "watercolor", label: "Watercolor / storybook" }, { value: "comic", label: "Comic" },
  { value: "clay", label: "Clay" }, { value: "realistic_illustration", label: "Realistic illustration" },
  { value: "custom", label: "Custom direction" },
];
function safe(value: string): string {
  return value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[character] ?? character);
}
function assertContract(label: string, result: { valid: boolean; errors: string[] }): void {
  if (!result.valid) {
    throw new Error(`${label} is invalid: ${result.errors.join("; ")}`);
  }
}

function readBrowser<T>(key: string, validate: (value: unknown) => boolean): T[] {
  return readBrowserRecords<T>(localStorage, key, validate);
}

async function listCharacters(): Promise<CharacterProfileV1[]> {
  return desktop
    ? invoke<CharacterProfileV1[]>("creator_list_characters")
    : readBrowser<CharacterProfileV1>(characterKey, (value) => validateCharacterProfileV1(value).valid);
}

async function listBriefs(): Promise<CreatorBriefV1[]> {
  return desktop
    ? invoke<CreatorBriefV1[]>("creator_list_briefs")
    : readBrowser<CreatorBriefV1>(briefKey, (value) => validateCreatorBriefV1(value).valid);
}

async function listVersions(characterId: string): Promise<CharacterVersionV1[]> {
  if (desktop) return invoke<CharacterVersionV1[]>("creator_list_character_versions", { characterId });
  return readBrowser<CharacterVersionV1>(
    versionKey,
    (value) => validateCharacterVersionV1(value).valid,
  ).filter((item) => item.characterId === characterId)
    .sort((a, b) => b.version - a.version);
}

async function saveCharacter(profile: CharacterProfileV1): Promise<void> {
  if (desktop) { await invoke("creator_save_character", { profile }); return; }
  assertContract("Character profile", validateCharacterProfileV1(profile));

  // Read both stores before preparing either write. Corrupt profile or history data
  // must stop the operation before one side of the character/version pair changes.
  const items = readBrowser<CharacterProfileV1>(
    characterKey,
    (value) => validateCharacterProfileV1(value).valid,
  );
  const versions = readBrowser<CharacterVersionV1>(
    versionKey,
    (value) => validateCharacterVersionV1(value).valid,
  );
  const index = items.findIndex((item) => item.id === profile.id);
  assertCreatorVersionTransition(index >= 0 ? items[index] : null, profile, versions);
  if (index >= 0) items[index] = profile; else items.unshift(profile);

  const version: CharacterVersionV1 = {
    characterId: profile.id,
    version: profile.currentVersion,
    profileSnapshot: profile,
    reviewState: "draft",
    createdAt: profile.updatedAt,
  };
  assertContract("Character version", validateCharacterVersionV1(version));
  versions.unshift(version);

  writeBrowserBatch(localStorage, [
    { key: characterKey, value: JSON.stringify(items) },
    { key: versionKey, value: JSON.stringify(versions) },
  ]);
}

async function reviewVersion(
  characterId: string,
  version: number,
  outcome: "approved" | "rejected",
): Promise<void> {
  if (desktop) { await invoke("creator_review_character_version", { characterId, version, outcome }); return; }
  const versions = readBrowser<CharacterVersionV1>(
    versionKey,
    (value) => validateCharacterVersionV1(value).valid,
  );
  const item = versions.find((entry) => entry.characterId === characterId && entry.version === version);
  if (!item || (item.reviewState !== "draft" && item.reviewState !== "pending_review")) {
    throw new Error("This version is missing or has already been reviewed.");
  }
  item.reviewState = outcome;
  if (outcome === "approved") item.approvedAt = new Date().toISOString();
  else delete item.approvedAt;
  assertContract("Updated character version", validateCharacterVersionV1(item));
  writeBrowserBatch(localStorage, [{ key: versionKey, value: JSON.stringify(versions) }]);
}

async function restoreVersion(characterId: string, version: number): Promise<CharacterProfileV1> {
  if (desktop) return invoke<CharacterProfileV1>("creator_restore_character_version", { characterId, version });
  const snapshot = (await listVersions(characterId)).find((item) => item.version === version)?.profileSnapshot;
  const current = (await listCharacters()).find((item) => item.id === characterId);
  if (!snapshot || !current) throw new Error("The selected character version could not be found.");
  const restored = { ...snapshot, currentVersion: current.currentVersion + 1, updatedAt: new Date().toISOString() };
  await saveCharacter(restored);
  return restored;
}

async function saveBrief(brief: CreatorBriefV1): Promise<void> {
  if (desktop) { await invoke("creator_save_brief", { brief }); return; }
  assertContract("Creator brief", validateCreatorBriefV1(brief));
  const items = readBrowser<CreatorBriefV1>(briefKey, (value) => validateCreatorBriefV1(value).valid);
  const matches = items.filter((item) => item.id === brief.id);
  if (matches.length > 1) throw new Error("duplicate creator brief identities; original data was preserved");
  const index = items.findIndex((item) => item.id === brief.id);
  if (index >= 0) {
    assertCreatorBriefUpdate(items[index], brief);
    items[index] = brief;
  } else items.unshift(brief);
  writeBrowserBatch(localStorage, [{ key: briefKey, value: JSON.stringify(items) }]);
}

async function deleteBrief(id: string): Promise<void> {
  if (desktop) { await invoke("creator_delete_brief", { id }); return; }
  const items = readBrowser<CreatorBriefV1>(briefKey, (value) => validateCreatorBriefV1(value).valid);
  const matches = items.filter((item) => item.id === id);
  if (matches.length !== 1) throw new Error("creator brief is missing or has duplicate identities");
  assertCreatorBriefDeletable(matches[0]);
  writeBrowserBatch(localStorage, [
    { key: briefKey, value: JSON.stringify(items.filter((item) => item.id !== id)) },
  ]);
}
export function prepareCreatorEdit(profile: CharacterProfileV1 | null): void { pendingEdit = profile; }

export function creatorStudioPageMarkup(): string {
  const kindOptions = Object.entries(kinds).map(([value, label]) => '<option value="' + value + '">' + label + "</option>").join("");
  const styleOptions = styles.map((item) => '<option value="' + item.value + '">' + item.label + "</option>").join("");
  return '<div class="page-intro"><div class="eyebrow">UNIVERSAL CREATION SYSTEM · 1.0</div>'
    + '<h1 id="creator-studio-heading">Create your <em>character.</em></h1>'
    + '<p class="lead">Shape an original identity, save a reviewable brief, and preserve every revision as its own version.</p></div>'
    + '<div class="creator-workbench"><form class="creator-card creator-form" id="creator-profile-form">'
    + '<div class="creator-section-heading"><span class="eyebrow">01 · IDENTITY</span><h2>Who are we creating?</h2></div>'
    + '<div class="creator-field-grid"><label class="creator-field">CHARACTER NAME<input id="creator-name" maxlength="80" required placeholder="e.g. Miso" autocomplete="off"></label>'
    + '<label class="creator-field">SUBJECT TYPE<select id="creator-kind">' + kindOptions + '</select></label></div>'
    + '<label class="creator-field">SHORT DESCRIPTION<textarea id="creator-description" maxlength="4000" rows="3" placeholder="A gentle cloud fox who collects moonlit stories..."></textarea></label>'
    + '<div class="creator-section-heading creator-section-spaced"><span class="eyebrow">02 · APPEARANCE</span><h2>Give the idea its details.</h2></div>'
    + '<label class="creator-field">APPEARANCE TRAITS<span class="creator-hint">Separate traits with commas or new lines · up to 64</span><textarea id="creator-traits" rows="3" placeholder="Soft silver fur, amber eyes, cloud-shaped tail"></textarea></label>'
    + '<div class="creator-field-grid"><label class="creator-field">COLOUR PALETTE<input id="creator-palette" maxlength="1200" placeholder="#c9cbd2, #c99b52, midnight blue"></label>'
    + '<label class="creator-field">PROPORTIONS<input id="creator-proportions" maxlength="500" placeholder="Small body, oversized ears..."></label></div>'
    + '<div class="creator-field-grid"><label class="creator-field">OUTFIT<input id="creator-outfit" maxlength="500" placeholder="A little explorer scarf..."></label>'
    + '<label class="creator-field">ACCESSORIES<input id="creator-accessories" maxlength="1200" placeholder="Lantern, satchel..."></label></div>'
    + '<div class="creator-section-heading creator-section-spaced"><span class="eyebrow">03 · ART DIRECTION</span><h2>Choose a visual language.</h2></div>'
    + '<div class="creator-field-grid"><label class="creator-field">ART STYLE<select id="creator-style">' + styleOptions + '</select></label>'
    + '<label class="creator-field" id="creator-custom-style-field" hidden>CUSTOM STYLE DESCRIPTION<input id="creator-custom-style" maxlength="500" placeholder="Describe the visual direction..."></label></div>'
    + '<label class="creator-field">ART DIRECTION NOTES<textarea id="creator-art-notes" maxlength="1200" rows="2" placeholder="Lighting, mood, shape language or other direction..."></textarea></label>'
    + '<div class="creator-form-footer"><span id="creator-save-status" role="status">Profiles and briefs stay on this device.</span>'
    + '<div class="creator-form-actions"><button class="secondary-button" id="creator-save-brief" type="button">Save brief</button>'
    + '<button class="secondary-button" id="creator-submit-brief" type="button">Ready for review</button>'
    + '<button class="primary-button" id="creator-save-profile" type="submit">Save character</button></div></div></form>'
    + '<aside class="creator-side-column"><section class="creator-card"><div class="creator-section-heading"><span class="eyebrow">YOUR IDEAS</span><h2>Saved briefs</h2></div>'
    + '<div id="creator-brief-list" class="creator-brief-list"><p class="creator-empty">Loading saved briefs…</p></div></section>'
    + '<section class="creator-card creator-integrity-note"><div class="eyebrow">LOCAL & REVIEWABLE</div><h2>A profile is not generated media.</h2>'
    + '<p>This studio stores character identity and creative direction. It does not create images or videos. Asset import, preview, approval and export require the separate verified asset lifecycle.</p>'
    + '<p>For human avatars, this stage stores descriptive details only. Image ownership confirmation is required before a user image can be imported or approved.</p>'
    + '<span class="creator-storage-note">' + (desktop ? "Native desktop · SQLite storage" : "Browser preview · this browser only") + "</span></section></aside></div>";
}
export function myCharactersPageMarkup(): string {
  return '<div class="page-intro"><div class="eyebrow">YOUR CHARACTER LIBRARY</div><h1>My <em>Characters.</em></h1>'
    + '<p class="lead">Browse saved identities, inspect immutable history, approve a version, or restore an earlier snapshot as a new version.</p></div>'
    + '<div class="creator-library-toolbar"><span id="creator-library-count" class="creator-storage-note">Loading characters…</span>'
    + '<button class="primary-button" id="creator-new-character" type="button">Create character →</button></div>'
    + '<section id="creator-character-grid" class="creator-character-grid" aria-live="polite"><p class="creator-empty">Loading characters…</p></section>'
    + '<section id="creator-history" class="creator-card creator-history" aria-live="polite"><div class="creator-section-heading"><span class="eyebrow">VERSION HISTORY</span><h2>Select a character to review its versions.</h2></div></section>';
}
function formValues(form: HTMLFormElement): CreatorFormValues {
  const value = (id: string): string => form.querySelector<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>("#" + id)?.value ?? "";
  return {
    name: value("creator-name"), kind: value("creator-kind") as CharacterKind, description: value("creator-description"),
    traitsText: value("creator-traits"), paletteText: value("creator-palette"), proportions: value("creator-proportions"),
    outfit: value("creator-outfit"), accessoriesText: value("creator-accessories"), style: value("creator-style") as ArtStyle,
    customStyleDescription: value("creator-custom-style"), artNotes: value("creator-art-notes"),
  };
}
function fillForm(form: HTMLFormElement, profile: CharacterProfileV1): void {
  const fields: Record<string, string> = {
    "creator-name": profile.name, "creator-kind": profile.kind, "creator-description": profile.description,
    "creator-traits": profile.appearance.traits.join("\n"), "creator-palette": profile.appearance.palette.join(", "),
    "creator-proportions": profile.appearance.proportions ?? "", "creator-outfit": profile.appearance.outfit ?? "",
    "creator-accessories": profile.appearance.accessories?.join(", ") ?? "", "creator-style": profile.artDirection.style,
    "creator-custom-style": profile.artDirection.customStyleDescription ?? "", "creator-art-notes": profile.artDirection.notes ?? "",
  };
  Object.entries(fields).forEach(([id, value]) => {
    const field = form.querySelector<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>("#" + id);
    if (field) field.value = value;
  });
}
function updateCustomField(root: HTMLElement): void {
  const wrapper = root.querySelector<HTMLElement>("#creator-custom-style-field");
  const input = root.querySelector<HTMLInputElement>("#creator-custom-style");
  const custom = root.querySelector<HTMLSelectElement>("#creator-style")?.value === "custom";
  if (wrapper) wrapper.hidden = !custom;
  if (input) input.required = custom;
}
async function refreshBriefs(root: HTMLElement, toast: Toast): Promise<void> {
  const slot = root.querySelector<HTMLElement>("#creator-brief-list");
  if (!slot) return;
  try {
    const briefs = await listBriefs();
    if (!slot.isConnected) return;
    slot.innerHTML = briefs.length ? briefs.map((brief) => {
      const deletable = brief.state === "draft" || brief.state === "ready_for_review";
      return '<article class="creator-brief-item"><div><strong>' + safe(brief.name) + '</strong><span>'
        + safe(kinds[brief.subjectKind]) + " · " + safe(brief.state.replaceAll("_", " ")) + "</span></div>"
        + (deletable ? '<button type="button" class="creator-delete-brief" data-delete-brief="' + safe(brief.id)
          + '" aria-label="Delete brief ' + safe(brief.name) + '">×</button>' : "") + "</article>";
    }).join("") : '<p class="creator-empty">No saved briefs yet. Save an idea to keep it here.</p>';
    slot.querySelectorAll<HTMLButtonElement>("[data-delete-brief]").forEach((button) => {
      button.addEventListener("click", async () => {
        const id = button.dataset.deleteBrief;
        if (!id) return;
        button.disabled = true;
        try { await deleteBrief(id); toast("Draft brief deleted."); await refreshBriefs(root, toast); }
        catch (error) { toast("Could not delete brief: " + String(error)); button.disabled = false; }
      });
    });
  } catch (error) { slot.textContent = "Saved briefs could not be loaded: " + String(error); }
}
export async function bindCreatorStudio(root: HTMLElement, toast: Toast, onSaved: Navigate): Promise<void> {
  const form = root.querySelector<HTMLFormElement>("#creator-profile-form");
  if (!form) return;
  const editing = pendingEdit; pendingEdit = null;
  const heading = root.querySelector<HTMLElement>("#creator-studio-heading");
  const saveButton = root.querySelector<HTMLButtonElement>("#creator-save-profile");
  const status = root.querySelector<HTMLElement>("#creator-save-status");
  if (editing) {
    fillForm(form, editing);
    if (heading) heading.textContent = "Edit " + editing.name;
    if (saveButton) saveButton.textContent = "Save version " + (editing.currentVersion + 1);
  }
  updateCustomField(root);
  root.querySelector<HTMLSelectElement>("#creator-style")?.addEventListener("change", () => updateCustomField(root));
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!form.reportValidity()) return;
    const profile = buildCharacterProfile(formValues(form), editing);
    const validation = validateCharacterProfileV1(profile);
    if (!validation.valid) { if (status) status.textContent = validation.errors.join(" · "); toast("Character profile needs a few corrections."); return; }
    if (saveButton) saveButton.disabled = true;
    if (status) status.textContent = "Saving character and version snapshot…";
    try {
      await saveCharacter(profile);
      toast(editing ? "Saved " + profile.name + " as version " + profile.currentVersion + "." : profile.name + " saved to My Characters.");
      onSaved();
    } catch (error) {
      toast("Could not save character: " + String(error));
      if (status) status.textContent = "Save failed: " + String(error);
      if (saveButton) saveButton.disabled = false;
    }
  });
  const submitBrief = async (state: "draft" | "ready_for_review") => {
    if (!form.reportValidity()) return;
    const brief = buildCreatorBrief(formValues(form), state, editing?.id);
    const validation = validateCreatorBriefV1(brief);
    if (!validation.valid) { if (status) status.textContent = validation.errors.join(" · "); toast("Brief needs a few corrections."); return; }
    const button = root.querySelector<HTMLButtonElement>(state === "draft" ? "#creator-save-brief" : "#creator-submit-brief");
    if (button) button.disabled = true;
    try {
      await saveBrief(brief);
      toast(state === "draft" ? "Creative brief saved." : "Brief submitted for review.");
      if (status) status.textContent = "Brief saved · " + state.replaceAll("_", " ");
      await refreshBriefs(root, toast);
    } catch (error) {
      toast("Could not save brief: " + String(error));
      if (status) status.textContent = "Brief save failed: " + String(error);
    } finally { if (button) button.disabled = false; }
  };
  root.querySelector<HTMLButtonElement>("#creator-save-brief")?.addEventListener("click", () => void submitBrief("draft"));
  root.querySelector<HTMLButtonElement>("#creator-submit-brief")?.addEventListener("click", () => void submitBrief("ready_for_review"));
  await refreshBriefs(root, toast);
}
function renderCards(grid: HTMLElement, profiles: CharacterProfileV1[]): void {
  grid.innerHTML = profiles.length ? profiles.map((profile) => {
    const description = profile.description || profile.appearance.traits.join(", ") || "No description added yet.";
    const style = styles.find((item) => item.value === profile.artDirection.style)?.label ?? profile.artDirection.style;
    return '<article class="creator-character-card"><div class="creator-character-mark" aria-hidden="true">' + safe(profile.name.slice(0, 1).toUpperCase())
      + '</div><div class="creator-character-copy"><div class="creator-character-kind">' + safe(kinds[profile.kind]) + " · VERSION " + profile.currentVersion
      + "</div><h2>" + safe(profile.name) + "</h2><p>" + safe(description) + "</p><span>" + safe(style)
      + '</span></div><div class="creator-character-actions"><button class="secondary-button" type="button" data-character-history="' + safe(profile.id)
      + '">Version history</button><button class="secondary-button" type="button" data-character-edit="' + safe(profile.id) + '">Edit identity</button></div></article>';
  }).join("") : '<div class="creator-empty-state"><span>✧</span><h2>Your character library is ready.</h2>'
    + '<p>Save your first original identity in Create Studio. Existing companion records remain separate.</p>'
    + '<button class="primary-button" id="creator-empty-create" type="button">Create your first character →</button></div>';
}
function renderHistory(root: HTMLElement, profile: CharacterProfileV1, versions: CharacterVersionV1[]): void {
  root.innerHTML = '<div class="creator-section-heading"><span class="eyebrow">VERSION HISTORY · ' + safe(profile.name) + "</span><h2>"
    + versions.length + " saved version" + (versions.length === 1 ? "" : "s") + '</h2></div><div class="creator-version-list">'
    + versions.map((item) => {
      const pending = item.reviewState === "draft" || item.reviewState === "pending_review";
      const approval = item.approvedAt ? '<span class="creator-approved-date">Approved ' + safe(new Date(item.approvedAt).toLocaleString()) + "</span>" : "";
      const actions = (pending ? '<button type="button" class="secondary-button" data-version-review="approved" data-version="' + item.version
        + '">Approve</button><button type="button" class="secondary-button" data-version-review="rejected" data-version="' + item.version + '">Reject</button>' : "")
        + (item.version < profile.currentVersion ? '<button type="button" class="secondary-button" data-version-restore="' + item.version + '">Restore as new version</button>' : "");
      const summary = item.profileSnapshot.description || item.profileSnapshot.appearance.traits.join(", ") || "Character profile snapshot";
      return '<article class="creator-version-item"><div><strong>Version ' + item.version + "</strong><span>" + safe(item.reviewState.replaceAll("_", " "))
        + " · " + safe(new Date(item.createdAt).toLocaleString()) + "</span></div><p>" + safe(summary)
        + '</p><div class="creator-version-actions">' + actions + approval + "</div></article>";
    }).join("") + "</div>";
}
export async function bindMyCharacters(
  root: HTMLElement, toast: Toast, onEdit: (profile: CharacterProfileV1) => void, onCreate: Navigate,
): Promise<void> {
  const grid = root.querySelector<HTMLElement>("#creator-character-grid");
  const history = root.querySelector<HTMLElement>("#creator-history");
  const count = root.querySelector<HTMLElement>("#creator-library-count");
  if (!grid || !history) return;
  let profiles: CharacterProfileV1[] = [];
  const refresh = async () => {
    profiles = await listCharacters();
    if (!grid.isConnected) return;
    renderCards(grid, profiles);
    if (count) count.textContent = profiles.length + " saved character profile" + (profiles.length === 1 ? "" : "s");
    grid.querySelectorAll<HTMLButtonElement>("[data-character-edit]").forEach((button) => {
      button.addEventListener("click", () => {
        const profile = profiles.find((item) => item.id === button.dataset.characterEdit);
        if (profile) onEdit(profile);
      });
    });
    grid.querySelectorAll<HTMLButtonElement>("[data-character-history]").forEach((button) => {
      button.addEventListener("click", () => {
        const profile = profiles.find((item) => item.id === button.dataset.characterHistory);
        if (profile) void showHistory(profile);
      });
    });
    grid.querySelector<HTMLButtonElement>("#creator-empty-create")?.addEventListener("click", onCreate);
  };
  const showHistory = async (profile: CharacterProfileV1) => {
    history.textContent = "Loading immutable version snapshots…";
    try {
      const versions = await listVersions(profile.id);
      if (history.isConnected) renderHistory(history, profile, versions);
      history.querySelectorAll<HTMLButtonElement>("[data-version-review]").forEach((button) => {
        button.addEventListener("click", async () => {
          const version = Number(button.dataset.version);
          const outcome = button.dataset.versionReview as "approved" | "rejected";
          button.disabled = true;
          try {
            await reviewVersion(profile.id, version, outcome);
            toast("Version " + version + (outcome === "approved" ? " approved." : " rejected."));
            await showHistory(profile);
          } catch (error) { toast("Review decision failed: " + String(error)); button.disabled = false; }
        });
      });
      history.querySelectorAll<HTMLButtonElement>("[data-version-restore]").forEach((button) => {
        button.addEventListener("click", async () => {
          const version = Number(button.dataset.versionRestore);
          button.disabled = true;
          try {
            const restored = await restoreVersion(profile.id, version);
            toast("Restored as new version " + restored.currentVersion + ".");
            await refresh();
            const latest = profiles.find((item) => item.id === profile.id);
            if (latest) await showHistory(latest);
          } catch (error) { toast("Could not restore version: " + String(error)); button.disabled = false; }
        });
      });
    } catch (error) { history.textContent = "Version history could not be loaded: " + String(error); }
  };
  try { await refresh(); }
  catch (error) {
    grid.textContent = "Your local character library could not be loaded: " + String(error);
    if (count) count.textContent = "Library unavailable";
    toast("Could not load characters: " + String(error));
  }
  root.querySelector<HTMLButtonElement>("#creator-new-character")?.addEventListener("click", onCreate);
}