const id = "characters-sort";
function render() {
  return '<details class="workflow-panel" data-panel-id="' + id + '"><summary><strong>Sort your characters</strong><span>Arrange the saved library</span></summary><div class="workflow-panel-body"><label class="workflow-panel-field">Order<select data-character-sort><option value="recent">Saved order</option><option value="name">Name A–Z</option><option value="kind">Subject kind</option></select></label><span class="workflow-panel-status" data-character-sort-status>Saved order</span></div></details>';
}
function mount(root) {
  const page = root.closest("#page-content") || document;
  const grid = page.querySelector("#creator-character-grid");
  const select = root.querySelector("[data-character-sort]");
  const status = root.querySelector("[data-character-sort-status]");
  if (!grid || !select || !status) return;
  const apply = () => {
    const cards = Array.from(grid.querySelectorAll(".creator-character-card"));
    const mode = select.value;
    if (mode === "name") cards.sort((a, b) => (a.querySelector("h2")?.textContent || "").localeCompare(b.querySelector("h2")?.textContent || ""));
    if (mode === "kind") cards.sort((a, b) => (a.querySelector(".creator-character-kind")?.textContent || "").localeCompare(b.querySelector(".creator-character-kind")?.textContent || ""));
    cards.forEach((card) => grid.append(card));
    status.textContent = mode === "recent" ? "Saved order" : mode === "name" ? "Sorted by name" : "Sorted by subject kind";
  };
  select.addEventListener("change", apply);
  apply();
}
export default { id, title: "Sort your characters", pages: ["my-characters"], render, mount };
