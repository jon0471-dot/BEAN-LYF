import { readWorkflowPanelState, writeWorkflowPanelState } from "../workflow-panel-storage.mjs";
const id = "creator-session-notes";
function render() {
  return '<details class="workflow-panel" data-panel-id="' + id + '"><summary><strong>Private session notes</strong><span>Keep decisions beside this draft</span></summary><div class="workflow-panel-body"><label class="workflow-panel-field">Notes for the current character<textarea rows="4" maxlength="4000" data-session-notes placeholder="Ideas, decisions, open questions…"></textarea></label><div class="workflow-panel-actions"><button type="button" data-session-save>Save notes on this device</button><span class="workflow-panel-status" data-session-status>Not saved yet</span></div></div></details>';
}
function mount(root, context) {
  const page = root.closest("#page-content") || document;
  const field = root.querySelector("[data-session-notes]");
  const status = root.querySelector("[data-session-status]");
  const save = root.querySelector("[data-session-save]");
  if (!field || !status || !save) return;
  const all = readWorkflowPanelState(id, {});
  const key = () => (page.querySelector("#creator-name")?.value?.trim() || "new-draft").toLowerCase().slice(0, 80);
  let activeKey = key();
  field.value = typeof all[activeKey] === "string" ? all[activeKey] : "";
  const name = page.querySelector("#creator-name");
  name?.addEventListener("change", () => {
    activeKey = key();
    const latest = readWorkflowPanelState(id, {});
    field.value = typeof latest[activeKey] === "string" ? latest[activeKey] : "";
    status.textContent = "Notes loaded for " + activeKey;
  });
  save.addEventListener("click", () => {
    const latest = readWorkflowPanelState(id, {});
    latest[activeKey] = field.value.slice(0, 4000);
    if (writeWorkflowPanelState(id, latest)) {
      status.textContent = "Saved locally for " + activeKey;
      context.notify("Private draft notes saved on this device.");
    } else status.textContent = "Could not save; local storage is unavailable or full.";
  });
}
export default { id, title: "Private session notes", pages: ["creator-studio"], render, mount };
