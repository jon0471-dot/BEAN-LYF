const id = "characters-compare";
function render() {
  return '<details class="workflow-panel" data-panel-id="' + id + '"><summary><strong>Compare characters</strong><span>Choose two saved identities</span></summary><div class="workflow-panel-body"><p class="workflow-panel-status">Select up to two cards below. Comparison reads saved profile summaries only.</p><div class="workflow-panel-status" data-character-compare-output>No characters selected.</div></div></details>';
}
function mount(root) {
  const page = root.closest("#page-content") || document;
  const grid = page.querySelector("#creator-character-grid");
  const output = root.querySelector("[data-character-compare-output]");
  if (!grid || !output) return;
  let selected = [];
  const sync = () => {
    const cards = Array.from(grid.querySelectorAll(".creator-character-card"));
    for (const card of cards) {
      const idButton = card.querySelector("[data-character-edit]");
      const characterId = idButton?.dataset.characterEdit;
      const actions = card.querySelector(".creator-character-actions");
      if (!characterId || !actions) continue;
      let choice = actions.querySelector("[data-character-compare]");
      if (!choice) {
        const label = document.createElement("label");
        label.className = "workflow-panel-status";
        choice = document.createElement("input");
        choice.type = "checkbox";
        choice.dataset.characterCompare = characterId;
        label.append(choice, document.createTextNode(" Compare"));
        actions.append(label);
        choice.addEventListener("change", () => {
          if (choice.checked) {
            selected = selected.filter((id) => id !== characterId);
            selected.push(characterId);
            if (selected.length > 2) selected.shift();
          } else selected = selected.filter((id) => id !== characterId);
          sync();
        });
      }
      choice.checked = selected.includes(characterId);
    }
    const chosen = selected.map((characterId) => cards.find((card) =>
      card.querySelector("[data-character-edit]")?.dataset.characterEdit === characterId)).filter(Boolean);
    if (!chosen.length) output.textContent = "No characters selected.";
    else if (chosen.length === 1) output.textContent = "Selected: " + chosen[0].querySelector("h2")?.textContent + ". Choose one more.";
    else output.textContent = chosen.map((card, index) => {
      const name = card.querySelector("h2")?.textContent || "Character";
      const kind = card.querySelector(".creator-character-kind")?.textContent || "Subject kind unavailable";
      const description = card.querySelector("p")?.textContent || "No description";
      return (index + 1) + ". " + name + "\n" + kind + "\n" + description;
    }).join("\n\n");
  };
  const observer = new MutationObserver(sync);
  observer.observe(grid, { childList: true, subtree: true });
  sync();
}
export default { id, title: "Compare characters", pages: ["my-characters"], render, mount };
