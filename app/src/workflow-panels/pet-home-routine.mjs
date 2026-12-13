import { readWorkflowPanelState, writeWorkflowPanelState } from "../workflow-panel-storage.mjs";
const id = "pet-home-routine";
const tasks = [
  ["morning-hello", "Morning hello"], ["fresh-room", "Check the room"], ["play-break", "Play break"],
  ["evening-calm", "Evening wind-down"], ["memory-review", "Review a little memory"]
];
function render() {
  return '<details class="workflow-panel" data-panel-id="' + id + '"><summary><strong>Daily companion routine</strong><span>A small, flexible care checklist</span></summary><div class="workflow-panel-body"><div class="workflow-panel-status" data-routine-date></div>'
    + tasks.map(([key, label]) => '<label class="workflow-panel-field"><span><input type="checkbox" data-routine-task="' + key + '"> ' + label + '</span></label>').join("")
    + '<span class="workflow-panel-status" data-routine-progress>0 of ' + tasks.length + ' completed</span></div></details>';
}
function mount(root) {
  const date = new Date().toISOString().slice(0, 10);
  const state = readWorkflowPanelState(id, {});
  const daily = state && state.date === date && state.done && typeof state.done === "object" ? state.done : {};
  const dateLabel = root.querySelector("[data-routine-date]");
  const progress = root.querySelector("[data-routine-progress]");
  const boxes = Array.from(root.querySelectorAll("[data-routine-task]"));
  if (dateLabel) dateLabel.textContent = "Today's checklist · " + date;
  for (const box of boxes) box.checked = daily[box.dataset.routineTask] === true;
  const save = () => {
    const done = {};
    for (const box of boxes) done[box.dataset.routineTask] = box.checked;
    writeWorkflowPanelState(id, { date, done });
    const count = boxes.filter((box) => box.checked).length;
    if (progress) progress.textContent = count + " of " + boxes.length + " completed";
  };
  boxes.forEach((box) => box.addEventListener("change", save));
  save();
}
export default { id, title: "Daily companion routine", pages: ["pet-home"], render, mount };
