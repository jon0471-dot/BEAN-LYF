const id = "gallery-search";
function render() {
  return '<details class="workflow-panel" data-panel-id="' + id + '"><summary><strong>Search portraits</strong><span>Find artwork by companion or prompt</span></summary><div class="workflow-panel-body"><label class="workflow-panel-field">Search the gallery<input type="search" data-gallery-search placeholder="Name, appearance or artwork prompt…"></label><span class="workflow-panel-status" data-gallery-search-count></span></div></details>';
}
function mount(root) {
  const page = root.closest("#page-content") || document;
  const host = page.querySelector("#gallery-workspace");
  const input = root.querySelector("[data-gallery-search]");
  const count = root.querySelector("[data-gallery-search-count]");
  if (!host || !input || !count) return;
  const apply = () => {
    const term = input.value.trim().toLowerCase();
    const cards = Array.from(host.querySelectorAll("[data-gallery-companion]"));
    let visible = 0;
    for (const card of cards) {
      const match = !term || card.textContent.toLowerCase().includes(term);
      card.hidden = !match;
      if (match) visible += 1;
    }
    count.textContent = "Showing " + visible + " of " + cards.length + " companions";
  };
  input.addEventListener("input", apply);
  const observer = new MutationObserver(apply);
  observer.observe(host, { childList: true, subtree: true });
  apply();
}
export default { id, title: "Search portraits", pages: ["gallery"], render, mount };
