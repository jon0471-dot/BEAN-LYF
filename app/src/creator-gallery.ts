export interface GalleryCompanion {
  id: string; name: string; appearance: string; personality: string; accent: string; isActive: boolean;
}
interface ArtworkState {
  pending: Array<{ assetId: string; status: string }>;
  currentAssetId: string | null; revision: number; canRollback: boolean;
}
interface ArtworkPreview {
  assetId: string; dataUri: string; width: number; height: number; prompt: string; generatedUnix: number;
}
interface GalleryEntry {
  companion: GalleryCompanion; state: ArtworkState | null; current: ArtworkPreview | null;
  pending: ArtworkPreview[]; pendingCount: number; error: string | null;
}
type DesktopInvoke = <T>(command: string, args?: Record<string, unknown>) => Promise<T>;
type Toast = (message: string) => void;

export function isSafeArtworkDataUri(value: unknown): value is string {
  return typeof value === "string" && value.length <= 16 * 1024 * 1024
    && /^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(value);
}
export function escapeGalleryText(value: string): string {
  const entities: Record<string, string> = {
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  };
  return value.replace(/[&<>"']/g, (character) => entities[character] ?? character);
}
export function creatorGalleryPageMarkup(): string {
  return '<div class="page-intro"><div class="eyebrow">YOUR CREATIVE OUTPUT</div>'
    + '<h1>Portrait <em>gallery.</em></h1>'
    + '<p class="lead">Review artwork proposals, keep approved portraits, and restore a previous portrait without changing a companion identity.</p></div>'
    + '<section class="creator-gallery" id="gallery-workspace" aria-live="polite">'
    + '<div class="creator-gallery-status">Loading local portrait library…</div></section>';
}
function imageMarkup(preview: ArtworkPreview | null, label: string): string {
  if (!preview || !isSafeArtworkDataUri(preview.dataUri)) {
    return '<div class="creator-gallery-placeholder" aria-label="No approved portrait">✧<span>No portrait yet</span></div>';
  }
  return '<img class="creator-gallery-image" src="' + escapeGalleryText(preview.dataUri)
    + '" alt="' + escapeGalleryText(label) + '" loading="lazy" />';
}
function previewDate(preview: ArtworkPreview): string {
  const date = new Date(preview.generatedUnix * 1000);
  return Number.isNaN(date.getTime()) ? "Generation date unavailable" : date.toLocaleString();
}
function renderEntry(entry: GalleryEntry, desktop: boolean): string {
  const companion = entry.companion;
  const status = entry.pendingCount ? "pending" : entry.current ? "approved" : "empty";
  const current = entry.current
    ? '<div class="creator-gallery-current">' + imageMarkup(entry.current, companion.name + " approved portrait")
      + '<div class="creator-gallery-caption"><strong>Approved portrait</strong><span>' + entry.current.width + " × " + entry.current.height + '</span></div></div>'
    : '<div class="creator-gallery-current">' + imageMarkup(null, companion.name)
      + '<div class="creator-gallery-caption"><strong>No approved portrait</strong><span>Identity remains unchanged</span></div></div>';
  const pending = entry.pending.map((preview) => {
    const assetId = escapeGalleryText(preview.assetId);
    return '<article class="creator-gallery-proposal" data-gallery-status="pending">'
      + imageMarkup(preview, companion.name + " proposed portrait")
      + '<div class="creator-gallery-caption"><strong>Proposal</strong><span>' + preview.width + " × " + preview.height + " · " + escapeGalleryText(previewDate(preview)) + '</span></div>'
      + (preview.prompt ? '<p class="creator-gallery-prompt">' + escapeGalleryText(preview.prompt) + '</p>' : '')
      + '<div class="creator-gallery-actions"><button type="button" class="primary-button" data-gallery-action="approve" data-companion-id="' + escapeGalleryText(companion.id) + '" data-asset-id="' + assetId + '">Approve portrait</button>'
      + '<button type="button" class="secondary-button" data-gallery-action="reject" data-companion-id="' + escapeGalleryText(companion.id) + '" data-asset-id="' + assetId + '">Reject</button></div></article>';
  }).join("");
  const reviewNotice = entry.pendingCount > entry.pending.length
    ? '<p class="creator-gallery-footnote">Showing the first ' + entry.pending.length + " of " + entry.pendingCount + " pending proposals.</p>" : "";
  const error = entry.error ? '<p class="creator-gallery-error">' + escapeGalleryText(entry.error) + '</p>' : "";
  const desktopNote = desktop ? "" : '<p class="creator-gallery-footnote">Artwork files and approval actions are available in the installed desktop app. This preview only shows companion identities.</p>';
  const rollback = desktop && entry.state?.canRollback
    ? '<button type="button" class="secondary-button" data-gallery-action="restore" data-companion-id="' + escapeGalleryText(companion.id) + '">Restore previous portrait</button>' : "";
  return '<article class="creator-gallery-card" data-gallery-companion="' + escapeGalleryText(companion.id)
    + '" data-gallery-status="' + status + '"><header class="creator-gallery-card-heading"><div><span class="eyebrow">'
    + (companion.isActive ? "ACTIVE COMPANION" : "SAVED COMPANION") + '</span><h2>' + escapeGalleryText(companion.name)
    + '</h2><p>' + escapeGalleryText(companion.appearance) + '</p></div><span class="creator-gallery-count">'
    + entry.pendingCount + ' pending</span></header>' + current
    + '<div class="creator-gallery-review"><div class="creator-gallery-review-heading"><h3>Review queue</h3><span>'
    + entry.pendingCount + '</span></div>' + (pending || '<p class="creator-gallery-footnote">No pending artwork proposals.</p>')
    + reviewNotice + rollback + '</div>' + error + desktopNote + '</article>';
}
export async function bindCreatorGallery(
  root: HTMLElement, companions: GalleryCompanion[], desktop: boolean, invoke: DesktopInvoke, toast: Toast,
): Promise<void> {
  const host = root.querySelector<HTMLElement>("#gallery-workspace");
  if (!host) return;
  if (!companions.length) {
    host.innerHTML = '<div class="creator-gallery-empty"><span>✧</span><h2>Your gallery is ready.</h2><p>Create a companion first. Artwork proposals will appear here when a local specialist has generated them.</p></div>';
    return;
  }
  let entries: GalleryEntry[] = [];
  const refresh = async (): Promise<void> => {
    host.innerHTML = '<div class="creator-gallery-status">Checking artwork integrity and review state…</div>';
    const loaded = await Promise.all(companions.map(async (companion): Promise<GalleryEntry> => {
      if (!desktop) return { companion, state: null, current: null, pending: [], pendingCount: 0, error: null };
      try {
        const state = await invoke<ArtworkState>("artwork_state", { companionId: companion.id });
        const current = state.currentAssetId
          ? await invoke<ArtworkPreview | null>("portrait_preview", { companionId: companion.id })
          : null;
        const pending = await Promise.all(state.pending.slice(0, 12).map(async (item) => {
          try {
            const preview = await invoke<ArtworkPreview>("artwork_preview", { companionId: companion.id, assetId: item.assetId });
            return isSafeArtworkDataUri(preview.dataUri) ? preview : null;
          } catch { return null; }
        }));
        return { companion, state, current, pending: pending.filter((item): item is ArtworkPreview => item !== null),
          pendingCount: state.pending.length, error: null };
      } catch (error) {
        return { companion, state: null, current: null, pending: [], pendingCount: 0,
          error: "Artwork state could not be loaded: " + String(error) };
      }
    }));
    if (!host.isConnected) return;
    entries = loaded;
    host.innerHTML = '<div class="creator-gallery-toolbar"><span>' + entries.length + ' companion'
      + (entries.length === 1 ? "" : "s") + '</span><span>Local artwork · integrity checked</span></div>'
      + '<div class="creator-gallery-grid">' + entries.map((entry) => renderEntry(entry, desktop)).join("") + '</div>';
    host.querySelectorAll<HTMLButtonElement>("[data-gallery-action]").forEach((button) => {
      button.addEventListener("click", async () => {
        const action = button.dataset.galleryAction;
        const companionId = button.dataset.companionId;
        const assetId = button.dataset.assetId;
        const entry = entries.find((item) => item.companion.id === companionId);
        if (!action || !companionId || !entry?.state) return;
        button.disabled = true;
        try {
          if (action === "approve" && assetId) {
            await invoke<ArtworkState>("approve_artwork", {
              companionId, assetId, expectedRevision: entry.state.revision,
            });
            toast("Portrait approved and saved to the local gallery.");
          } else if (action === "reject" && assetId) {
            await invoke<ArtworkState>("reject_artwork", { companionId, assetId });
            toast("Artwork proposal rejected. The approved portrait was left unchanged.");
          } else if (action === "restore") {
            await invoke<ArtworkState>("restore_previous_portrait", {
              companionId, expectedRevision: entry.state.revision,
            });
            toast("Previous portrait restored as the current version.");
          } else {
            button.disabled = false;
            return;
          }
          await refresh();
        } catch (error) {
          toast("Gallery action failed: " + String(error));
          button.disabled = false;
        }
      });
    });
  };
  await refresh();
}
