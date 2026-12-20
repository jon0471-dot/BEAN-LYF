import { readWorkflowPanelState, writeWorkflowPanelState } from "../workflow-panel-storage.mjs";
const id = "pet-home-memory-pinboard";
function render() {
  return '<details class="workflow-panel" data-panel-id="' + id + '"><summary><strong>Memory pinboard</strong><span>Keep the little moments you want to remember</span></summary><div class="workflow-panel-body"><label class="workflow-panel-field">New note<input type="text" maxlength="180" data-memory-pin-input placeholder="A favourite moment…"></label><div class="workflow-panel-actions"><button type="button" data-memory-pin-add>Pin memory note</button><span class="workflow-panel-status" data-memory-pin-count>0 of 20 pinned notes</span></div><ul data-memory-pin-list></ul></div></details>';
}
function mount(root, context) {
  const input = root.querySelector("[data-memory-pin-input]");
  const add = root.querySelector("[data-memory-pin-add]");
  const list = root.querySelector("[data-memory-pin-list]");
  const count = root.querySelector("[data-memory-pin-count]");
  if (!input || !add || !list || !count) return;
  const read = () => {
    const value = readWorkflowPanelState(id, []);
    return Array.isArray(value) ? value.filter((item) => item && typeof item.id === "string" && typeof item.text === "string").slice(0, 20) : [];
  };
  const renderList = () => {
    const pins = read();
    list.replaceChildren();
    for (const pin of pins) {
      const item = document.createElement("li");
      const text = document.createElement("span");
      text.textContent = pin.text;
      const remove = document.createElement("button");
      remove.type = "button";
      remove.textContent = "Remove";
      remove.setAttribute("aria-label", "Remove pinned note");
      remove.addEventListener("click", () => {
        writeWorkflowPanelState(id, read().filter((entry) => entry.id !== pin.id));
        renderList();
      });
      item.append(text, remove);
      list.append(item);
    }
    count.textContent = pins.length + " of 20 pinned notes";
  };
  add.addEventListener("click", () => {
    const text = input.value.trim().slice(0, 180);
    if (!text) return;
    const pins = read();
    if (pins.length >= 20) { context.notify("The memory pinboard is full; remove a note before adding another."); return; }
    pins.unshift({ id: Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8), text, createdAt: new Date().toISOString() });
    if (writeWorkflowPanelState(id, pins)) { input.value = ""; renderList(); }
    else context.notify("Could not save the memory note locally.");
  });
  renderList();
}
export default { id, title: "Memory pinboard", pages: ["pet-home"], render, mount };
