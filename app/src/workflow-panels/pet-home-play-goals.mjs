import { readWorkflowPanelState, writeWorkflowPanelState } from "../workflow-panel-storage.mjs";
const id = "pet-home-play-goals";
function render() {
  return '<details class="workflow-panel" data-panel-id="' + id + '"><summary><strong>Daily play goal</strong><span>Set a gentle interaction target</span></summary><div class="workflow-panel-body"><label class="workflow-panel-field">Sessions to aim for<select data-play-target><option value="1">1 session</option><option value="2" selected>2 sessions</option><option value="3">3 sessions</option><option value="4">4 sessions</option><option value="5">5 sessions</option></select></label><div class="workflow-panel-actions"><button type="button" data-play-add>Log a play session</button><button type="button" data-play-reset>Reset today</button></div><span class="workflow-panel-status" data-play-progress>0 of 2 sessions logged today</span><p class="workflow-panel-status">This is a manual personal tracker; it does not fabricate or change Pet Life activity records.</p></div></details>';
}
function mount(root, context) {
  const target = root.querySelector("[data-play-target]");
  const add = root.querySelector("[data-play-add]");
  const reset = root.querySelector("[data-play-reset]");
  const progress = root.querySelector("[data-play-progress]");
  if (!target || !add || !reset || !progress) return;
  const date = new Date().toISOString().slice(0, 10);
  const saved = readWorkflowPanelState(id, {});
  let count = saved.date === date && Number.isInteger(saved.count) ? saved.count : 0;
  target.value = String([1, 2, 3, 4, 5].includes(saved.target) ? saved.target : 2);
  const save = () => {
    const goal = Number(target.value);
    writeWorkflowPanelState(id, { date, count, target: goal });
    progress.textContent = count + " of " + goal + " sessions logged today" + (count >= goal ? " · goal reached" : "");
  };
  target.addEventListener("change", save);
  add.addEventListener("click", () => {
    count = Math.min(20, count + 1);
    save();
    context.notify("Play session added to your personal Pet Home goal.");
  });
  reset.addEventListener("click", () => { count = 0; save(); });
  save();
}
export default { id, title: "Daily play goal", pages: ["pet-home"], render, mount };
