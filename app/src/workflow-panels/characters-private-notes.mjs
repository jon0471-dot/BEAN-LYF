import { readWorkflowPanelState, writeWorkflowPanelState } from "../workflow-panel-storage.mjs";
const id = "characters-private-notes";
function render() {
  return '<details class="workflow-panel" data-panel-id="' + id + '"><summary><strong>Private character notes</strong><span>Record ideas without editing identity</span></summary><div class="workflow-panel-body"><label class="workflow-panel-field">Character<select data-character-note-select><option value="">Choose a character</option></select></label><label class="workflow-panel-field">Private notes<textarea rows="4" maxlength="4000" data-character-note-text placeholder="Ideas, story notes or future changes…"></textarea></label><div class="workflow-panel-actions"><button type="button" data-character-note-save>Save notes locally</button><span class="workflow-panel-status" data-character-note-status></span></div></div></details>';
}
function mount(root) {
  const page = root.closest("#page-content") || document;
  const grid = page.querySelector("#creator-character-grid");
  const select = root.querySelector("[data-character-note-select]");
  const textarea = root.querySelector("[data-character-note-text]");
  const save = root.querySelector("[data-character-note-save]");
  const status = root.querySelector("[data-character-note-status]");
  if (!grid || !select || !textarea || !save || !status) return;
  const notes = () => {
    const value = readWorkflowPanelState(id, {});
    return value && typeof value === "object" && !Array.isArray(value) ? value : {};
  };
  const syncOptions = () => {
    const current = select.value;
    const cards = Array.from(grid.querySelectorAll(".creator-character-card"));
    select.replaceChildren(new Option("Choose a character", ""));
    for (const card of cards) {
      const edit = card.querySelector("[data-character-edit]");
      const key = edit?.dataset.characterEdit;
      const name = card.querySelector("h2")?.textContent || "Character";
      if (key) select.add(new Option(name, key));
    }
    if (Array.from(select.options).some((option) => option.value === current)) select.value = current;
    textarea.value = current && typeof notes()[current] === "string" ? notes()[current] : "";
  };
  select.addEventListener("change", syncOptions);
  save.addEventListener("click", () => {
    if (!select.value) { status.textContent = "Choose a character first."; return; }
    const current = notes();
    current[select.value] = textarea.value.slice(0, 4000);
    status.textContent = writeWorkflowPanelState(id, current) ? "Saved on this device." : "Local storage unavailable or full.";
  });
  const observer = new MutationObserver(syncOptions);
  observer.observe(grid, { childList: true, subtree: true });
  syncOptions();
}
export default { id, title: "Private character notes", pages: ["my-characters"], render, mount };
