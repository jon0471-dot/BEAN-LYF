import { readWorkflowPanelState, writeWorkflowPanelState } from "../workflow-panel-storage.mjs";
const id = "gallery-private-notes";
function render() {
  return '<details class="workflow-panel" data-panel-id="' + id + '"><summary><strong>Private curator notes</strong><span>Keep feedback beside each companion</span></summary><div class="workflow-panel-body"><label class="workflow-panel-field">Companion<select data-gallery-note-select><option value="">Choose a companion</option></select></label><label class="workflow-panel-field">Curator note<textarea rows="4" maxlength="3000" data-gallery-note-text placeholder="Visual feedback, requested changes or review context…"></textarea></label><div class="workflow-panel-actions"><button type="button" data-gallery-note-save>Save note locally</button><span class="workflow-panel-status" data-gallery-note-status></span></div></div></details>';
}
function mount(root) {
  const page = root.closest("#page-content") || document;
  const host = page.querySelector("#gallery-workspace");
  const select = root.querySelector("[data-gallery-note-select]");
  const textarea = root.querySelector("[data-gallery-note-text]");
  const save = root.querySelector("[data-gallery-note-save]");
  const status = root.querySelector("[data-gallery-note-status]");
  if (!host || !select || !textarea || !save || !status) return;
  const notes = () => {
    const value = readWorkflowPanelState(id, {});
    return value && typeof value === "object" && !Array.isArray(value) ? value : {};
  };
  const sync = () => {
    const selected = select.value;
    const cards = Array.from(host.querySelectorAll("[data-gallery-companion]"));
    select.replaceChildren(new Option("Choose a companion", ""));
    for (const card of cards) {
      const key = card.dataset.galleryCompanion;
      const name = card.querySelector("h2")?.textContent || "Companion";
      if (key) select.add(new Option(name, key));
    }
    if (Array.from(select.options).some((option) => option.value === selected)) select.value = selected;
    textarea.value = selected && typeof notes()[selected] === "string" ? notes()[selected] : "";
  };
  select.addEventListener("change", sync);
  save.addEventListener("click", () => {
    if (!select.value) { status.textContent = "Choose a companion first."; return; }
    const current = notes();
    current[select.value] = textarea.value.slice(0, 3000);
    status.textContent = writeWorkflowPanelState(id, current) ? "Saved on this device." : "Local storage unavailable or full.";
  });
  const observer = new MutationObserver(sync);
  observer.observe(host, { childList: true, subtree: true });
  sync();
}
export default { id, title: "Private curator notes", pages: ["gallery"], render, mount };
