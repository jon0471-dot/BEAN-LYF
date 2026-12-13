import { readWorkflowPanelState, writeWorkflowPanelState } from "../workflow-panel-storage.mjs";
const id = "gallery-favorites";
function render() {
  return '<details class="workflow-panel" data-panel-id="' + id + '"><summary><strong>Favourite portraits</strong><span>Build a private visual shortlist</span></summary><div class="workflow-panel-body"><label class="workflow-panel-field"><span><input type="checkbox" data-gallery-favourites-only> Show favourites only</span></label><span class="workflow-panel-status" data-gallery-favourites-count>No favourites selected</span></div></details>';
}
function mount(root) {
  const page = root.closest("#page-content") || document;
  const host = page.querySelector("#gallery-workspace");
  const only = root.querySelector("[data-gallery-favourites-only]");
  const count = root.querySelector("[data-gallery-favourites-count]");
  if (!host || !only || !count) return;
  const read = () => {
    const value = readWorkflowPanelState(id, []);
    return Array.isArray(value) ? value.filter((item) => typeof item === "string") : [];
  };
  const refresh = () => {
    const saved = new Set(read());
    const cards = Array.from(host.querySelectorAll("[data-gallery-companion]"));
    for (const card of cards) {
      const companionId = card.dataset.galleryCompanion;
      const heading = card.querySelector(".creator-gallery-card-heading");
      if (!companionId || !heading) continue;
      let button = heading.querySelector("[data-gallery-favourite]");
      if (!button) {
        button = document.createElement("button");
        button.type = "button";
        button.className = "secondary-button";
        button.dataset.galleryFavourite = companionId;
        heading.append(button);
        button.addEventListener("click", () => {
          const current = new Set(read());
          if (current.has(companionId)) current.delete(companionId); else current.add(companionId);
          writeWorkflowPanelState(id, Array.from(current).slice(-500));
          refresh();
        });
      }
      const favourite = saved.has(companionId);
      button.textContent = favourite ? "★ Favourited" : "☆ Favourite";
      button.setAttribute("aria-pressed", String(favourite));
      card.hidden = only.checked && !favourite;
    }
    count.textContent = saved.size + " saved portrait favourite" + (saved.size === 1 ? "" : "s");
  };
  only.addEventListener("change", refresh);
  const observer = new MutationObserver(refresh);
  observer.observe(host, { childList: true, subtree: true });
  refresh();
}
export default { id, title: "Favourite portraits", pages: ["gallery"], render, mount };
