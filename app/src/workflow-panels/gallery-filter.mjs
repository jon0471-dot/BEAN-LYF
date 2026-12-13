const id = "gallery-filter";
function render() {
  return '<details class="workflow-panel" data-panel-id="' + id + '"><summary><strong>Filter the Gallery</strong><span>Focus on the artwork that needs attention</span></summary><div class="workflow-panel-body"><label class="workflow-panel-field">Portrait status<select data-gallery-status-filter><option value="all">All companions</option><option value="pending">Pending review</option><option value="approved">Approved portrait</option><option value="empty">No portrait</option></select></label><span class="workflow-panel-status" data-gallery-filter-count></span></div></details>';
}
function mount(root) {
  const page = root.closest("#page-content") || document;
  const host = page.querySelector("#gallery-workspace");
  const select = root.querySelector("[data-gallery-status-filter]");
  const count = root.querySelector("[data-gallery-filter-count]");
  if (!host || !select || !count) return;
  const apply = () => {
    const cards = Array.from(host.querySelectorAll("[data-gallery-companion]"));
    let visible = 0;
    for (const card of cards) {
      const match = select.value === "all" || card.dataset.galleryStatus === select.value;
      card.hidden = !match;
      if (match) visible += 1;
    }
    count.textContent = "Showing " + visible + " of " + cards.length + " companions";
  };
  select.addEventListener("change", apply);
  const observer = new MutationObserver(apply);
  observer.observe(host, { childList: true, subtree: true });
  apply();
}
export default { id, title: "Filter the Gallery", pages: ["gallery"], render, mount };
