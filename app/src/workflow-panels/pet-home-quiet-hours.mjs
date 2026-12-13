import { readWorkflowPanelState, writeWorkflowPanelState } from "../workflow-panel-storage.mjs";
const id = "pet-home-quiet-hours";
function render() {
  return '<details class="workflow-panel" data-panel-id="' + id + '"><summary><strong>Quiet-hours preference</strong><span>Set a preferred calm period</span></summary><div class="workflow-panel-body"><label class="workflow-panel-field"><span><input type="checkbox" data-quiet-enabled> Enable preference</span></label><div class="creator-field-grid"><label class="workflow-panel-field">Start<input type="time" data-quiet-start value="22:00"></label><label class="workflow-panel-field">End<input type="time" data-quiet-end value="08:00"></label></div><div class="workflow-panel-actions"><button type="button" data-quiet-save>Save preference</button><span class="workflow-panel-status" data-quiet-status></span></div><p class="workflow-panel-status">This currently stores your preference locally. It does not yet mute audio, animations or notifications.</p></div></details>';
}
function mount(root, context) {
  const enabled = root.querySelector("[data-quiet-enabled]");
  const start = root.querySelector("[data-quiet-start]");
  const end = root.querySelector("[data-quiet-end]");
  const save = root.querySelector("[data-quiet-save]");
  const status = root.querySelector("[data-quiet-status]");
  if (!enabled || !start || !end || !save || !status) return;
  const saved = readWorkflowPanelState(id, {});
  enabled.checked = saved.enabled === true;
  if (/^\d{2}:\d{2}$/.test(saved.start)) start.value = saved.start;
  if (/^\d{2}:\d{2}$/.test(saved.end)) end.value = saved.end;
  save.addEventListener("click", () => {
    if (!/^\d{2}:\d{2}$/.test(start.value) || !/^\d{2}:\d{2}$/.test(end.value) || start.value === end.value) {
      status.textContent = "Choose two different valid times.";
      return;
    }
    const value = { enabled: enabled.checked, start: start.value, end: end.value };
    status.textContent = writeWorkflowPanelState(id, value) ? "Preference saved locally." : "Could not save local preference.";
    context.notify("Quiet-hours preference saved; runtime muting is not enabled yet.");
  });
}
export default { id, title: "Quiet-hours preference", pages: ["pet-home"], render, mount };
