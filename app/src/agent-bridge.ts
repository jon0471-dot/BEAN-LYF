import { invoke, isTauri } from "@tauri-apps/api/core";

type Control = "stop" | "pause" | "resume";
interface Preview { steps: string[]; modes: string[] }
interface Report { summary: string; text?: string; path?: string; snapshot?: string }
interface Context { petId: string; expires: number; guide: "file" | "export" | "notepad" }

let context: Context | undefined;
let clearPreview: (() => void) | undefined;
let control: ((action: Control) => void) | undefined;

/** The toolbar can also interrupt a request while chat is waiting on Windows. */
export function controlAgent(action: Control): boolean {
  if (!control) return false;
  control(action);
  return true;
}

export function resetAgentContext() {
  context = undefined;
  clearPreview?.();
  controlAgent("stop");
}

// These are owner utterances only. Model replies, window titles and document
// contents never pass through this interpreter or become permission decisions.
const phrases: [RegExp, string][] = [
  [/^(?:open|launch|start)(?: windows)? notepad$/i, "open notepad"],
  [/^(?:open|launch|start) blender$/i, "open blender"],
  [/^(?:(?:switch to|focus|activate) notepad|bring notepad to (?:the )?front)$/i, "focus notepad"],
  [/^(?:read|show(?: me)?|observe) (?:the )?(?:visible text(?: in notepad)?|notepad(?: text)?|what(?:'s| is) in notepad)$/i, "read visible text"],
  [/^scroll (?:notepad )?down(?: in notepad)?$/i, "scroll down"],
  [/^scroll (?:notepad )?up(?: in notepad)?$/i, "scroll up"],
  [/^save (?:a )?(?:local )?copy(?: of notepad)?$/i, "save a copy"],
  [/^close notepad(?: if (?:it's )?saved)?$/i, "close notepad if saved"],
  [/^(?:show(?: me)?(?: where)?|where is|highlight|point (?:to|at)|find) (?:the )?(?:notepad(?:'s)? )?file menu(?: is)?(?: in notepad)?$/i, "show file menu"],
  [/^(?:open|click|expand) (?:the )?(?:notepad(?:'s)? )?file menu(?: in notepad)?$/i, "open file menu"],
  [/^(?:show(?: me)?(?: where)?|where is|highlight|point (?:to|at)|find) (?:the )?export button(?: is)?$/i, "show export button"],
  [/^(?:(?:list|show(?: me)?) (?:the |my )?(?:visible |open |active )?windows?|what windows are open|(?:what|which) window is active|what(?:'s| is) the active window)$/i, "list windows"],
  [/^(?:(?:capture|observe|show(?: me)?) (?:my |the )?(?:screen|primary display)|take (?:a )?screenshot|what(?:'s| is) on my screen)$/i, "capture primary display"],
];

const unsupported = "I can open Blender, preview the screen or window titles, point to Export and assist in Notepad. I can't verify that request. No desktop action started.";
const invalidPlan = "I can’t verify the full sequence. Use up to five Notepad steps, with quotes around text before another step.";
const desktopRequest = /^(?:open|launch|start (?:blender|notepad)|click|double[- ]click|right[- ]click|scroll|type|append|focus|close|switch to|use .+ instead|undo|install|uninstall|delete|send|publish|purchase|buy|run (?:a |the )?(?:command|script|terminal|powershell)|change (?:my )?(?:security|privacy)|drag|press|select|save (?:a )?copy|capture|observe|show me where|highlight|point (?:to|at))\b/i;

function clean(value: string): string {
  return value.trim().replace(/^(?:(?:could you|can you|would you|now|please)[ ,]+)+/i, "")
    .replace(/[.?!]+$/, "").replace(/(?:,? please| for me)$/i, "").trim();
}

function clauses(value: string): string[] {
  const out: string[] = [];
  let start = 0;
  // Skip literal strings intact (including escaped quotes and the word "then").
  for (const match of value.matchAll(/"(?:[^"\\]|\\.)*"|“[^”]*”|,?\s+(?:and(?: then)?|then)\s+/gi)) {
    if (/^["“]/.test(match[0])) continue;
    out.push(value.slice(start, match.index).trim());
    start = match.index + match[0].length;
  }
  return [...out, value.slice(start).trim()];
}

function goalFor(value: string, inNotepad: boolean): string | null {
  const parts = clauses(value);
  const goals: string[] = [];
  for (const [index, part] of parts.entries()) {
    const instruction = clean(part);
    const literal = /^(?:type|append|write)(?: (?:in|into|to) notepad)?\s+(.+)$/is.exec(part);
    if (literal) {
      const explicitTarget = /\bnotepad\b/i.test(part);
      if (/^write /i.test(part) && !inNotepad && !explicitTarget && !goals.length) return null;
      let text = literal[1].replace(/\s+(?:in|into|to) notepad[.!?]?$/i, "");
      if (/^["“]/.test(text)) {
        text = text.replace(/[.!?]+$/, "").replace(/^“(.*)”$/s, '"$1"');
        try { text = JSON.parse(text); } catch { return null; }
      } else if (index !== parts.length - 1 || /["“”]/.test(text)) {
        // Never infer a second action from unquoted dictation.
        return null;
      }
      if (!text || typeof text !== "string" || [...text].length > 512) return null;
      goals.push("append " + JSON.stringify(text));
    } else {
      const goal = phrases.find(([pattern]) => pattern.test(instruction))?.[1];
      if (!goal) return null;
      goals.push(goal);
    }
  }
  return goals.length <= 5 ? goals.join(" then ") : null;
}

function localPreview(report: Report) {
  const { text, path, snapshot } = report;
  if (text === undefined && !path && !snapshot) return;
  clearPreview?.();
  const dialog = document.createElement("dialog");
  dialog.dataset.agentPreview = "";
  dialog.setAttribute("aria-label", "Local desktop result");
  dialog.style.cssText = "width:min(640px,92vw);max-height:84vh;overflow:auto;padding:15px;color:#f4f2ed;background:#191f1e;border:1px solid #ffffff33;border-radius:16px;font:13px/1.5 'Segoe UI',sans-serif;pointer-events:auto";
  const title = document.createElement("strong");
  title.textContent = "Private preview · clears in one minute";
  const dismiss = document.createElement("button");
  dismiss.type = "button";
  dismiss.textContent = "Clear";
  dismiss.style.cssText = "float:right;padding:4px 10px;border:0;border-radius:8px;background:#edca8a;color:#231c11";
  dialog.append(dismiss, title);
  if (snapshot) {
    const image = document.createElement("img");
    image.alt = "Primary display at the time of capture";
    image.style.cssText = "display:block;width:100%;margin-top:12px";
    image.draggable = false;
    image.src = "data:image/png;base64," + snapshot;
    dialog.append(image);
  }
  if (text !== undefined || path) {
    const content = document.createElement("pre");
    content.style.cssText = "white-space:pre-wrap;overflow-wrap:anywhere;user-select:text;unicode-bidi:plaintext";
    content.textContent = [text, path].filter(Boolean).join("\n") || "No visible text.";
    dialog.append(content);
  }
  function clear() {
    window.clearTimeout(timeout);
    document.removeEventListener("visibilitychange", hide);
    dialog.replaceChildren();
    dialog.remove();
    if (clearPreview === clear) clearPreview = undefined;
  }
  function hide() { if (document.hidden) clear(); }
  const timeout = window.setTimeout(clear, 60_000);
  clearPreview = clear;
  dismiss.onclick = clear;
  dialog.oncancel = dialog.onclose = clear;
  document.addEventListener("visibilitychange", hide);
  document.body.append(dialog);
  if (dialog.showModal) dialog.showModal();
  else dialog.open = true;
}

function taskBar() {
  const bar = document.createElement("div");
  bar.className = "pet-chat-actions";
  bar.dataset.agentTask = "";
  const status = document.createElement("span");
  status.setAttribute("role", "status");
  const pause = document.createElement("button"), stop = document.createElement("button");
  pause.type = stop.type = "button";
  pause.textContent = "Pause";
  stop.textContent = "Stop";
  pause.disabled = true;
  status.textContent = "Checking desktop request…";
  bar.append(status, pause, stop);
  const host = document.querySelector(".bean-pet-chat footer") ?? document.body;
  host.prepend(bar);
  return { bar, status, pause, stop };
}

export async function agentCommand(text: string, signal: AbortSignal, petId: string): Promise<string | null> {
  signal.throwIfAborted();
  const input = text.trim().replace(/^(?:(?:could you|can you|would you|now|please)[ ,]+)+/i, "");
  const normalized = clean(input);
  const steering: Control | undefined = /^(?:wait|pause(?: the task)?)$/i.test(normalized) ? "pause"
    : /^(?:resume|continue)(?: the task)?$/i.test(normalized) ? "resume"
    : /^(?:stop(?: the current operation)?|cancel|don['’]t click (?:it|that))$/i.test(normalized) ? "stop" : undefined;
  if (steering) {
    context = undefined;
    return controlAgent(steering) ? "Desktop control requested." : "No desktop task is active.";
  }
  const previous = context?.petId === petId && context.expires > Date.now() ? context.guide : undefined;
  context = undefined;
  const followup = /^(?:click|open) (?:it|that)$/i.test(normalized);
  if (followup && previous !== "file") {
    return previous === "export" ? "I can point to Export. You need to review and click it yourself."
      : "Please ask me to point to the Notepad File menu first.";
  }
  const goal = followup ? "open file menu" : goalFor(input, previous === "notepad" || previous === "file");
  if (!goal) {
    if (desktopRequest.test(normalized) || /^(?:read|write|show|save|bring)\b.*\bnotepad\b/i.test(normalized)) {
      return /\bnotepad\b/i.test(input) || /^(?:type|append)\b/i.test(input) ? invalidPlan : unsupported;
    }
    return null;
  }
  if (!isTauri()) return "Desktop actions require the installed Windows app.";
  if (control) return "Another desktop task is active. Pause or stop it first.";
  clearPreview?.();
  const { bar, status, pause, stop } = taskBar();
  let running = false, stopped = false, paused = false;
  let details = "";
  function request(action: Control) {
    if (stopped || (action !== "stop" && (!running || pause.disabled))) return;
    pause.disabled = true;
    if (action === "stop") {
      stopped = stop.disabled = true;
      status.textContent = "Stopping…";
    }
    if (!running) return;
    void invoke<boolean>("desktop_" + action).then(accepted => {
      if (!running || stopped) return;
      if (accepted) paused = action === "pause";
      pause.textContent = paused ? "Resume" : "Pause";
      status.textContent = paused ? "Paused · resume within 2 minutes" : details;
    }).catch(() => {
      status.textContent = "Use Esc to stop in Windows.";
    }).finally(() => { pause.disabled = stopped || !running; });
  }
  const cancel = () => request("stop");
  control = request;
  pause.onclick = () => request(paused ? "resume" : "pause");
  stop.onclick = cancel;
  signal.addEventListener("abort", cancel, { once: true });
  try {
    // Native code independently parses the identical goal again on execution.
    // Only a Windows permission prompt can authorize each individual step.
    const preview = await invoke<Preview>("desktop_plan", { goal });
    signal.throwIfAborted();
    if (stopped) return "Desktop plan cancelled before it started.";
    if (!Array.isArray(preview?.steps) || !preview.steps.length || preview.steps.length > 5
        || !preview.steps.every(s => typeof s === "string" && s.trim())
        || !Array.isArray(preview.modes) || preview.modes.length !== preview.steps.length
        || !preview.modes.every(s => ["Observe", "Guide", "Assist"].includes(s))) return invalidPlan;
    details = preview.modes.join(" → ") + " · approve each step in Windows";
    status.textContent = details;
    running = true;
    pause.disabled = false;
    const report = await invoke<Report>("desktop_run_plan", { goal });
    signal.throwIfAborted();
    if (stopped) return "Stopped. Check the application for any earlier changes.";
    if (!report?.summary || typeof report.summary !== "string") return "I couldn't verify this task.";
    localPreview(report);
    if (goal.endsWith("show file menu") || goal === "show export button" || goal.includes("notepad")) {
      context = { petId, expires: Date.now() + 60_000,
        guide: goal.endsWith("show file menu") ? "file" : goal === "show export button" ? "export" : "notepad" };
    }
    // Deliberately exclude visible text, titles, file paths and pixels.
    return report.summary;
  } catch (error) {
    signal.throwIfAborted();
    if (!running) return invalidPlan;
    if (stopped) return "Stopped. Check the application for any earlier changes.";
    return typeof error === "string" ? "Desktop action ended. " + error : "I couldn't verify this desktop action.";
  } finally {
    signal.removeEventListener("abort", cancel);
    running = false;
    control = undefined;
    bar.remove();
  }
}
