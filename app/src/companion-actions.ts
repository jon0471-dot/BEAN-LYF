import { readAbilities } from "./living-abilities";
import { motionName } from "./motion-score";

// This drawer creates an editable owner draft. Saving and desktop permission
// always pass through the existing session and native validation paths.
export function actionsDialog(panel: HTMLElement, raw: string | undefined, draft: (value: string) => void) {
  const dialog = document.createElement("dialog");
  dialog.className = "companion-actions";
  dialog.setAttribute("aria-label", "Companion abilities");
  dialog.innerHTML = `
    <div class="ca-title"><strong>Companion abilities</strong><button type="button" aria-label="Close abilities" data-dismiss>×</button></div>
    <p>Choose an action to review in chat. Send it when you’re ready.</p>
    <div class="ca-quick"></div>
    <section hidden><h3>Saved for this companion</h3></section>
    <form>
      <h3>Teach a movement</h3>
      <label>When<select name="mode">
        <option value="manual">When I say its name</option>
        <option value="design">Design a new gesture</option>
        <option value="launch">When the pet launches</option>
        <option value="success">After a completed task</option>
      </select></label>
      <label>Name<input name="cue" maxlength="32" required placeholder="Victory"></label>
      <label>Movement<input name="move" maxlength="380" required placeholder="Jump then wave"></label>
      <small role="status"></small>
      <button type="submit" class="pc-primary">Review in chat</button>
    </form>`;
  const close = () => dialog.remove();
  const choose = (value: string) => {
    close();
    draft(value);
  };
  const make = (host: Element, label: string, value: string) => {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = label;
    button.onclick = () => choose(value);
    host.append(button);
  };
  dialog.querySelector<HTMLButtonElement>("[data-dismiss]")!.onclick = close;
  dialog.oncancel = close;
  dialog.onkeydown = (event) => event.stopPropagation();
  const quick = dialog.querySelector(".ca-quick")!;
  for (const [label, request] of [
    ["Portal", "Make a little magic portal"],
    ["Bow", "Bow gently"],
    ["Perch", "Stay beside this window"],
    ["Window map", "Map visible controls"],
    ["Video tools", "Help me edit this video"],
  ])
    make(quick, label, request);
  const saved = dialog.querySelector("section")!;
  const abilities = readAbilities(raw);
  if (!abilities) {
    saved.hidden = false;
    saved.textContent = "The saved routines could not be read. Check this companion’s settings.";
  }
  for (const item of abilities ?? []) {
    const auto = item.name === "on launch" || item.name === "on success";
    saved.hidden = false;
    const row = document.createElement("div"),
      label = document.createElement("span");
    row.className = "ca-row";
    label.textContent = item.name + " · " + item.steps.map(motionName).join(" → ");
    row.append(label);
    if (!auto) make(row, "Play", item.name);
    make(row, "Forget", "Forget ability " + item.name);
    saved.append(row);
  }
  const form = dialog.querySelector("form")!;
  const mode = form.querySelector("select")!;
  const name = form.querySelector<HTMLInputElement>("[name=cue]")!;
  const move = form.querySelector<HTMLInputElement>("[name=move]")!;
  const note = form.querySelector("small")!;
  const update = () => {
    name.disabled = name.parentElement!.hidden = mode.value === "launch" || mode.value === "success";
    move.placeholder = mode.value === "design" ? "Sway while nodding twice" : "Jump then wave";
    note.textContent =
      mode.value === "design"
        ? "Preview the motion on your pet before saving. Free-form requests use local RIISHE."
        : name.disabled
          ? "Use short gestures. Automatic routines cannot control apps or move the window."
          : "Combine up to six actions. Saving requires your approval.";
  };
  mode.onchange = update;
  form.onsubmit = (event) => {
    event.preventDefault();
    const body = move.value.trim(),
      key = name.value.trim();
    if (!body || (!name.disabled && !/^[\p{L}\p{N}][\p{L}\p{N}\p{M} -]{0,31}$/u.test(key))) {
      note.textContent = "Use a movement and a short name made of letters, numbers, spaces or hyphens.";
      return;
    }
    if (name.disabled) {
      choose(body + (mode.value === "launch" ? " whenever the app opens" : " whenever I finish a task"));
    } else choose((mode.value === "design" ? "Design a move called " : "Teach me ") + key + ": " + body);
  };
  update();
  panel.append(dialog);
  if (dialog.showModal) dialog.showModal();
  else dialog.open = true;
}
