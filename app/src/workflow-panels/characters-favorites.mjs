import { readWorkflowPanelState, writeWorkflowPanelState } from "../workflow-panel-storage.mjs";
const id = "characters-favorites";
function render() {
  return '<details class="workflow-panel" data-panel-id="' + id + '"><summary><strong>Favourite characters</strong><span>Keep your shortlist close</span></summary><div class="workflow-panel-body"><label class="workflow-panel-field"><span><input type="checkbox" data-favorites-only> Show favourites only</span></label><span class="workflow-panel-status" data-favorites-count>No favourites selected</span></div></details>';
}
function mount(root) {
  const page = root.closest("#page-content") || document;
  const grid = page.querySelector("#creator-character-grid");
  const only = root.querySelector("[data-favorites-only]");
  const count = root.querySelector("[data-favorites-count]");
  if (!grid || !only || !count) return;
  const read = () => {
    const value = readWorkflowPanelState(id, []);
    return Array.isArray(value) ? value.filter((item) => typeof item === "string") : [];
  };
  const refresh = () => {
    const saved = new Set(read());
    const cards = Array.from(grid.querySelectorAll(".creator-character-card"));
    for (const card of cards) {
      const edit = card.querySelector("[data-character-edit]");
      const characterId = edit?.dataset.characterEdit;
      const actions = card.querySelector(".creator-character-actions");
      if (!characterId || !actions) continue;
      let button = actions.querySelector("[data-character-favourite]");
      if (!button) {
        button = document.createElement("button");
        button.type = "button";
        button.className = "secondary-button";
        button.dataset.characterFavourite = characterId;
        actions.prepend(button);
        button.addEventListener("click", () => {
          const current = new Set(read());
          if (current.has(characterId)) current.delete(characterId); else current.add(characterId);
          writeWorkflowPanelState(id, Array.from(current).slice(-500));
          refresh();
        });
      }
      const isSaved = saved.has(characterId);
      button.textContent = isSaved ? "★ Favourited" : "☆ Favourite";
      button.setAttribute("aria-pressed", String(isSaved));
      card.hidden = only.checked && !isSaved;
    }
    count.textContent = saved.size + " saved favourite" + (saved.size === 1 ? "" : "s");
  };
  only.addEventListener("change", refresh);
  const observer = new MutationObserver(refresh);
  observer.observe(grid, { childList: true, subtree: true });
  refresh();
}
export default { id, title: "Favourite characters", pages: ["my-characters"], render, mount };
