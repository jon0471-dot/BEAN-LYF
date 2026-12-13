import { readWorkflowPanelState, writeWorkflowPanelState } from "../workflow-panel-storage.mjs";
const id = "pet-home-room-planner";
function render() {
  return '<details class="workflow-panel" data-panel-id="' + id + '"><summary><strong>Room planning checklist</strong><span>Plan the next small change to the room</span></summary><div class="workflow-panel-body"><label class="workflow-panel-field">Furniture item<select data-room-plan-select><option value="">Choose from available furniture</option></select></label><div class="workflow-panel-actions"><button type="button" data-room-plan-add>Add to plan</button><button type="button" data-room-plan-clear>Clear plan</button></div><ul data-room-plan-list></ul><span class="workflow-panel-status" data-room-plan-status>Planning is separate from actual room placement.</span></div></details>';
}
function mount(root, context) {
  const page = root.closest("#page-content") || document;
  const select = root.querySelector("[data-room-plan-select]");
  const add = root.querySelector("[data-room-plan-add]");
  const clear = root.querySelector("[data-room-plan-clear]");
  const list = root.querySelector("[data-room-plan-list]");
  const status = root.querySelector("[data-room-plan-status]");
  if (!select || !add || !clear || !list || !status) return;
  const available = () => Array.from(page.querySelectorAll("[data-home-furniture]")).map((button) => ({
    id: button.dataset.homeFurniture,
    label: button.querySelector("strong")?.textContent || button.textContent.trim() || button.dataset.homeFurniture,
  })).filter((item) => item.id);
  const plans = () => {
    const value = readWorkflowPanelState(id, []);
    return Array.isArray(value) ? value.filter((item) => typeof item === "string").slice(0, 20) : [];
  };
  const syncOptions = () => {
    const current = select.value;
    select.replaceChildren(new Option("Choose from available furniture", ""));
    for (const item of available()) select.add(new Option(item.label, item.id));
    if (Array.from(select.options).some((option) => option.value === current)) select.value = current;
  };
  const renderList = () => {
    const current = plans();
    list.replaceChildren();
    for (const key of current) {
      const item = available().find((candidate) => candidate.id === key);
      const row = document.createElement("li");
      row.textContent = item?.label || key;
      list.append(row);
    }
    status.textContent = current.length + " planned item" + (current.length === 1 ? "" : "s") + " · not placed automatically";
  };
  add.addEventListener("click", () => {
    if (!select.value) { context.notify("Choose a furniture item first."); return; }
    const current = plans();
    if (!current.includes(select.value)) current.push(select.value);
    if (writeWorkflowPanelState(id, current)) renderList();
    else context.notify("Could not save the room plan locally.");
  });
  clear.addEventListener("click", () => { writeWorkflowPanelState(id, []); renderList(); });
  syncOptions();
  renderList();
}
export default { id, title: "Room planning checklist", pages: ["pet-home"], render, mount };
