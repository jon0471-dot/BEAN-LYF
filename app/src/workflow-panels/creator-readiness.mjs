const id = "creator-readiness";
function render() {
  return '<details class="workflow-panel" data-panel-id="' + id + '"><summary><strong>Creation readiness</strong><span>Live completeness check</span></summary><div class="workflow-panel-body"><div class="workflow-panel-status" data-readiness-status>Checking your brief…</div><progress data-readiness-progress max="100" value="0"></progress><p class="workflow-panel-status">This checks the visible draft only. It does not save or submit your character.</p></div></details>';
}
function mount(root) {
  const page = root.closest("#page-content") || document;
  const form = page.querySelector("#creator-profile-form");
  const status = root.querySelector("[data-readiness-status]");
  const progress = root.querySelector("[data-readiness-progress]");
  if (!form || !status || !progress) { if (status) status.textContent = "Open Create Studio to check a draft."; return; }
  const fields = ["#creator-name", "#creator-description", "#creator-kind"];
  const update = () => {
    const values = fields.map((selector) => form.querySelector(selector));
    const complete = values.filter((field) => field && String(field.value || "").trim().length > 0).length;
    const percent = Math.round((complete / fields.length) * 100);
    progress.value = percent;
    status.textContent = complete + " of " + fields.length + " core details ready · " + percent + "%";
  };
  form.addEventListener("input", update);
  form.addEventListener("change", update);
  update();
}
export default { id, title: "Creation readiness", pages: ["creator-studio"], render, mount };
