const id = "characters-search";
function render() {
  return '<details class="workflow-panel" data-panel-id="' + id + '"><summary><strong>Find a character</strong><span>Search and filter your library</span></summary><div class="workflow-panel-body"><label class="workflow-panel-field">Search by name or description<input type="search" data-character-search placeholder="Search saved characters…"></label><label class="workflow-panel-field">Subject kind<select data-character-kind><option value="">All kinds</option><option value="creature">Creature</option><option value="person">Person</option><option value="object">Object</option><option value="other">Other</option></select></label><span class="workflow-panel-status" data-character-search-count>Showing all characters</span></div></details>';
}
function mount(root) {
  const page = root.closest("#page-content") || document;
  const grid = page.querySelector("#creator-character-grid");
  const query = root.querySelector("[data-character-search]");
  const kind = root.querySelector("[data-character-kind]");
  const count = root.querySelector("[data-character-search-count]");
  if (!grid || !query || !kind || !count) return;
  const apply = () => {
    const term = query.value.trim().toLowerCase();
    const selectedKind = kind.value.toLowerCase();
    const cards = Array.from(grid.querySelectorAll(".creator-character-card"));
    let visible = 0;
    for (const card of cards) {
      const text = card.textContent.toLowerCase();
      const kindText = card.querySelector(".creator-character-kind")?.textContent.toLowerCase() || "";
      const kindMatch = !selectedKind || kindText.startsWith(selectedKind);
      const match = (!term || text.includes(term)) && kindMatch;
      card.hidden = !match;
      if (match) visible += 1;
    }
    count.textContent = "Showing " + visible + " of " + cards.length + " characters";
  };
  query.addEventListener("input", apply);
  kind.addEventListener("change", apply);
  const observer = new MutationObserver(apply);
  observer.observe(grid, { childList: true, subtree: true });
  apply();
}
export default { id, title: "Find a character", pages: ["my-characters"], render, mount };
