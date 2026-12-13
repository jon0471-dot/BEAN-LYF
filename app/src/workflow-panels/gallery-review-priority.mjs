const id = "gallery-review-priority";
function render() {
  return '<details class="workflow-panel" data-panel-id="' + id + '"><summary><strong>Review priority</strong><span>Put proposals that need attention first</span></summary><div class="workflow-panel-body"><label class="workflow-panel-field">Sort Gallery cards<select data-gallery-sort><option value="pending">Most pending proposals</option><option value="approved">Approved portraits first</option><option value="name">Companion name A–Z</option></select></label><span class="workflow-panel-status" data-gallery-sort-status>Review priority order</span></div></details>';
}
function mount(root) {
  const page = root.closest("#page-content") || document;
  const host = page.querySelector("#gallery-workspace");
  const select = root.querySelector("[data-gallery-sort]");
  const status = root.querySelector("[data-gallery-sort-status]");
  if (!host || !select || !status) return;
  const apply = () => {
    const grid = host.querySelector(".creator-gallery-grid");
    if (!grid) return;
    const cards = Array.from(grid.children).filter((element) => element.hasAttribute("data-gallery-companion"));
    const mode = select.value;
    cards.sort((a, b) => {
      const aName = a.querySelector("h2")?.textContent || "";
      const bName = b.querySelector("h2")?.textContent || "";
      if (mode === "name") return aName.localeCompare(bName);
      if (mode === "approved") {
        const priority = (value) => value.dataset.galleryStatus === "approved" ? 0 : value.dataset.galleryStatus === "pending" ? 1 : 2;
        return priority(a) - priority(b) || aName.localeCompare(bName);
      }
      const pending = (value) => Number.parseInt(value.querySelector(".creator-gallery-count")?.textContent || "0", 10) || 0;
      return pending(b) - pending(a) || aName.localeCompare(bName);
    });
    cards.forEach((card) => grid.append(card));
    status.textContent = mode === "name" ? "Sorted by companion name" : mode === "approved" ? "Approved portraits first" : "Largest review queues first";
  };
  select.addEventListener("change", apply);
  const observer = new MutationObserver(apply);
  observer.observe(host, { childList: true, subtree: true });
  apply();
}
export default { id, title: "Review priority", pages: ["gallery"], render, mount };
