import { invoke, isTauri } from "@tauri-apps/api/core";

type Control = "stop" | "pause" | "resume";
interface Preview {
  steps: string[];
  modes: string[];
}
interface Report {
  summary: string;
  markers?: Marker[];
  deliveryOnly?: boolean;
  text?: string;
  path?: string;
  snapshot?: string;
}
interface Marker {
  name: string;
  role: string;
  enabled: boolean;
  x: number;
  y: number;
  w: number;
  h: number;
}
interface Context {
  petId: string;
  expires: number;
  guide: "file" | "export" | "notepad" | "control" | "field";
  name?: string;
}

let context: Context | undefined;
let clearPreview: (() => void) | undefined;
let control: ((action: Control) => void) | undefined;

/** The toolbar can also interrupt a request while chat is waiting on Windows. */
export function controlAgent(action: Control): boolean {
  if (!control) return false;
  control(action);
  return true;
}

export function resetAgentContext(stopTask = true) {
  context = undefined;
  clearPreview?.();
  if (stopTask) controlAgent("stop");
}

// These are owner utterances only. Model replies, window titles and document
// contents never pass through this interpreter or become permission decisions.
const phrases: [RegExp, string][] = [
  [
    /^(?:(?:map|show|identify)(?: me)? (?:the )?(?:visible )?controls (?:on|in) (?:this|the|my) (?:app|application|window)|map (?:the )?(?:visible )?controls|show me (?:a |the )?(?:window|control) map|help me (?:with|edit|edit with|work on) (?:my |this |the )?(?:project|video|footage|clip|movie))$/i,
    "map visible controls",
  ],
  [
    /^(?:watch|observe|monitor|compare)(?: (?:my|the))? screen(?: for)? changes(?: for (?:five|5) seconds)?$/i,
    "compare screen changes",
  ],
  [/^(?:open|launch|start)(?: windows)? notepad$/i, "open notepad"],
  [/^(?:open|launch|start) blender$/i, "open blender"],
  [/^(?:(?:switch to|focus|activate) notepad|bring notepad to (?:the )?front)$/i, "focus notepad"],
  [
    /^(?:read|show(?: me)?|observe) (?:the )?(?:visible text(?: in notepad)?|notepad(?: text)?|what(?:'s| is) in notepad)$/i,
    "read visible text",
  ],
  [/^scroll (?:notepad )?down(?: in notepad)?$/i, "scroll down"],
  [/^scroll (?:notepad )?up(?: in notepad)?$/i, "scroll up"],
  [/^save (?:a )?(?:local )?copy(?: of notepad)?$/i, "save a copy"],
  [/^close notepad(?: if (?:it's )?saved)?$/i, "close notepad if saved"],
  [
    /^(?:show(?: me)?(?: where)?|where is|highlight|point (?:to|at)|find) (?:the )?(?:notepad(?:'s)? )?file menu(?: is)?(?: in notepad)?$/i,
    "show file menu",
  ],
  [/^(?:open|click|expand) (?:the )?(?:notepad(?:'s)? )?file menu(?: in notepad)?$/i, "open file menu"],
  [
    /^(?:show(?: me)?(?: where)?|where is|highlight|point (?:to|at)|find) (?:the )?export button(?: is)?$/i,
    "show export button",
  ],
  [
    /^(?:(?:list|show(?: me)?) (?:the |my )?(?:visible |open |active )?windows?|what windows are open|(?:what|which) window is active|what(?:'s| is) the active window)$/i,
    "list windows",
  ],
  [
    /^(?:(?:capture|observe|show(?: me)?) (?:my |the )?(?:screen|primary display)|take (?:a )?screenshot|what(?:'s| is) on my screen)$/i,
    "capture primary display",
  ],
];

const unsupported =
  "I can't verify that request. Name a visible button or field, or ask which controls are available. No action started.";
const invalidPlan =
  "I can’t verify the full sequence. Use up to five Notepad steps, with quotes around text before another step.";
const desktopRequest =
  /^(?:open|launch|start (?:blender|notepad)|click|double[- ]click|right[- ]click|scroll|type|append|focus|close|switch to|use .+ instead|undo|install|uninstall|delete|send|publish|purchase|buy|run (?:a |the )?(?:command|script|terminal|powershell)|change (?:my )?(?:security|privacy)|drag|press|select|save (?:a )?copy|capture|observe|show me where|highlight|point (?:to|at))\b/i;

function clean(value: string): string {
  return value
    .trim()
    .replace(/^(?:(?:could you|can you|would you|now|please)[ ,]+)+/i, "")
    .replace(/[.?!]+$/, "")
    .replace(/(?:,? please| for me)$/i, "")
    .trim();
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

// Require a control type or a quoted name. A sentence that merely mentions
// a button never becomes an operation. Rust checks each structured step again.
function namedGoal(input: string): string | null {
  const make = (verb: string, name: string, value?: string) => "control " + JSON.stringify({ verb, name, value });
  const label = (raw: string) => {
    const s = raw.trim().replace(/^the\s+/i, "");
    return (
      s.match(/^["“]([^"”]+)["”](?: (?:button|control|field|slider|tab|item|menu))?$/i)?.[1] ||
      s
        .match(/^([^"“”]+?) (?:button|field|control|slider|tab|item|menu|checkbox|list|panel|dialog|link)$/i)?.[1]
        ?.trim()
    );
  };
  if (
    /^(?:list|inspect|read|show(?: me)?) (?:the )?(?:visible |available )?(?:controls|buttons|fields)(?: in (?:this|the active) window)?$/i.test(
      input,
    ) ||
    /^(?:what|which) controls are (?:available|visible)$/i.test(input)
  )
    return make("inspect", "");
  const window = input.match(
    /^(?:switch to|activate|focus|bring forward) (?:the )?(?:window (?:named )?)?["“]([^"”]+)["”](?: window)?$/i,
  );
  if (window && !/(?:button|field|control|tab|menu)$/i.test(input)) return make("window", window[1]);
  // Redirect to an existing, exactly titled window. Never replay the previous
  // action in the new application or launch a program inferred from a title.
  const redirect = input.match(
    /^use (?:the )?(?:window (?:named )?)?(?:["“]([^"”]+)["”]|(Premiere Pro|Adobe Premiere Pro|Blender|Notepad|DaVinci Resolve))(?: window)? instead$/i,
  );
  if (redirect) return make("window", redirect[1] || redirect[2]);
  const type = input.match(/^(?:type|enter|write) ["“]([^"”]+)["”] (?:in|into) (.+)$/i);
  if (type) {
    const name = label(type[2]);
    return name ? make("type", name, type[1]) : null;
  }
  const drag = input.match(/^drag (.+?) (?:to|onto) (.+)$/i);
  if (drag) {
    const from = label(drag[1]),
      to = label(drag[2]);
    return from && to ? make("drag", from, to) : null;
  }
  const shortcut = input.match(
    /^(?:press )?(ctrl\+a|ctrl\+z|select all|undo|find next|f3|esc(?:ape)?|tab|shift\+tab) (?:in|on|from) (.+)$/i,
  );
  if (shortcut) {
    const name = label(shortcut[2]);
    const keys: Record<string, string> = {
      "ctrl+a": "selectAll",
      "ctrl+z": "undo",
      "select all": "selectAll",
      undo: "undo",
      "find next": "find",
      f3: "find",
      esc: "escape",
      escape: "escape",
      tab: "next",
      "shift+tab": "previous",
    };
    return name ? make("shortcut", name, keys[shortcut[1].toLowerCase()]) : null;
  }
  const operation = input.match(
    /^(show me where|where is|guide me to|highlight|point (?:at|to)|circle|inspect|move (?:the )?(?:mouse|pointer|cursor) to|click(?: on)?|double[- ]click|right[- ]click|focus|select|expand|collapse|toggle|scroll (?:up|down)(?: in)?) (.+?)(?: is)?$/i,
  );
  if (!operation) return null;
  const name = label(operation[2]);
  if (!name) return null;
  const op = operation[1].toLowerCase();
  const verb = /^move /.test(op)
    ? "pointer"
    : /^double/.test(op)
      ? "doubleClick"
      : /^right/.test(op)
        ? "rightClick"
        : /^click/.test(op)
          ? "click"
          : /^scroll/.test(op)
            ? op.includes("down")
              ? "scrollDown"
              : "scrollUp"
            : /^(inspect|focus|select|expand|collapse|toggle)$/.test(op)
              ? op
              : "guide";
  return make(verb, name);
}

function goalFor(value: string, inNotepad: boolean): string | null {
  const parts = clauses(value);
  const goals: string[] = [];
  for (const [index, part] of parts.entries()) {
    const instruction = clean(part);
    const preset = phrases.find(([pattern]) => pattern.test(instruction))?.[1];
    if (preset) {
      goals.push(preset);
      continue;
    }
    const named = namedGoal(instruction);
    if (named) {
      goals.push(named);
      continue;
    }
    const literal = /^(?:type|append|write)(?: (?:in|into|to) notepad)?\s+(.+)$/is.exec(part);
    if (literal) {
      const explicitTarget = /\bnotepad\b/i.test(part);
      if (/^write /i.test(part) && !inNotepad && !explicitTarget && !goals.length) return null;
      let text = literal[1].replace(/\s+(?:in|into|to) notepad[.!?]?$/i, "");
      if (/^["“]/.test(text)) {
        text = text.replace(/[.!?]+$/, "").replace(/^“(.*)”$/s, '"$1"');
        try {
          text = JSON.parse(text);
        } catch {
          return null;
        }
      } else if (index !== parts.length - 1 || /["“”]/.test(text)) {
        // Never infer a second action from unquoted dictation.
        return null;
      }
      if (!text || typeof text !== "string" || [...text].length > 512) return null;
      goals.push("append " + JSON.stringify(text));
    } else return null;
  }
  return goals.length <= 5 ? goals.join(" then ") : null;
}

function validMarker(m: Marker) {
  return (
    !!m &&
    typeof m.name === "string" &&
    [...m.name].length <= 160 &&
    !!m.name.trim() &&
    typeof m.role === "string" &&
    m.role.length <= 48 &&
    typeof m.enabled === "boolean" &&
    [m.x, m.y, m.w, m.h].every(Number.isFinite) &&
    m.x >= 0 &&
    m.y >= 0 &&
    m.w > 0 &&
    m.h > 0 &&
    m.x + m.w <= 100.001 &&
    m.y + m.h <= 100.001
  );
}

function showMap(
  dialog: HTMLDialogElement,
  image: HTMLImageElement,
  markers: Marker[],
  video: boolean,
  point: (name: string) => void,
) {
  const map = document.createElement("div");
  map.className = "agent-map";
  const picture = document.createElement("div"),
    frame = document.createElement("span");
  picture.className = "agent-map-picture";
  frame.setAttribute("aria-hidden", "true");
  picture.append(image, frame);
  const hint = document.createElement("p");
  hint.textContent =
    "Select a control to see its location. Point asks Windows to highlight it in the app. It won’t click.";
  const search = document.createElement("input");
  search.type = "search";
  search.setAttribute("aria-label", "Filter visible controls");
  search.placeholder = video ? "Find a tool such as Split, Trim or Export" : "Find a button, field or menu";
  const list = document.createElement("div");
  list.className = "agent-map-list";
  const pointButton = document.createElement("button");
  pointButton.type = "button";
  pointButton.className = "agent-map-point";
  const empty = document.createElement("p");
  empty.textContent = "No matching control. Try another name or open the panel in the app.";
  let selection: Marker | undefined;
  function filter() {
    const q = search.value.toLowerCase().trim();
    const visible = markers.filter((m) => (m.role + " " + m.name).toLowerCase().includes(q));
    list.replaceChildren();
    selection = undefined;
    empty.hidden = !!visible.length;
    frame.hidden = pointButton.hidden = !visible.length;
    for (const m of visible) {
      const button = document.createElement("button");
      button.type = "button";
      button.setAttribute("aria-pressed", "false");
      button.dir = "auto";
      button.textContent = m.name + " · " + m.role + (m.enabled ? "" : " · disabled");
      button.onclick = () => {
        selection = m;
        for (const row of Array.from(list.children)) row.setAttribute("aria-pressed", String(row === button));
        Object.assign(frame.style, { left: m.x + "%", top: m.y + "%", width: m.w + "%", height: m.h + "%" });
        pointButton.disabled =
          !m.enabled || markers.filter((c) => c.name.toLowerCase() === m.name.toLowerCase()).length !== 1;
        pointButton.textContent = pointButton.disabled
          ? "Choose a unique, enabled control"
          : "Point to “" + m.name + "”";
      };
      list.append(button);
      if (!selection) button.click();
    }
  }
  // A guide carries a single literal name, never an instruction parsed from a window.
  pointButton.onclick = () => {
    if (selection && !pointButton.disabled && dialog.isConnected) point(selection.name);
  };
  search.oninput = filter;
  if (video)
    markers = markers
      .slice()
      .sort(
        (a, b) =>
          Number(/\b(trim|split|cut|export|timeline|clip|play)\b/i.test(b.name)) -
          Number(/\b(trim|split|cut|export|timeline|clip|play)\b/i.test(a.name)),
      );
  map.append(picture, hint, search, list, empty, pointButton);
  dialog.append(map);
  filter();
}

function localPreview(report: Report, point?: (name: string) => void, video = false) {
  const { text, path, snapshot } = report;
  if (text === undefined && !path && !snapshot) return;
  clearPreview?.();
  const dialog = document.createElement("dialog");
  dialog.dataset.agentPreview = "";
  dialog.setAttribute("aria-label", "Local desktop result");
  dialog.style.cssText =
    "width:min(640px,92vw);max-height:84vh;overflow:auto;padding:15px;color:#f4f2ed;background:#191f1e;border:1px solid #ffffff33;border-radius:16px;font:13px/1.5 'Segoe UI',sans-serif;pointer-events:auto";
  const title = document.createElement("strong");
  title.textContent = "Private preview · clears in one minute";
  const dismiss = document.createElement("button");
  dismiss.type = "button";
  dismiss.textContent = "Clear";
  dismiss.style.cssText =
    "float:right;padding:4px 10px;border:0;border-radius:8px;background:#edca8a;color:#231c11";
  dialog.append(dismiss, title);
  if (snapshot) {
    const image = document.createElement("img");
    image.alt = point ? "Selected window at the time of capture" : "Primary display at the time of capture";
    image.style.cssText = "display:block;width:100%;margin-top:12px";
    image.draggable = false;
    image.src = "data:image/png;base64," + snapshot;
    if (report.markers && point)
      showMap(dialog, image, report.markers, video, (name) => {
        clear();
        point(name);
      });
    else dialog.append(image);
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
    dialog.querySelector("img")?.removeAttribute("src");
    dialog.replaceChildren();
    dialog.remove();
    if (clearPreview === clear) clearPreview = undefined;
  }
  function hide() {
    if (document.hidden) clear();
  }
  const timeout = window.setTimeout(clear, 60_000);
  clearPreview = clear;
  dismiss.onclick = clear;
  dialog.oncancel = dialog.onclose = clear;
  document.addEventListener("visibilitychange", hide);
  document.body.append(dialog);
  if (dialog.showModal) dialog.showModal();
  else dialog.open = true;
}

function steeringAction(input: string): Control | undefined {
  const value = clean(input);
  if (/^(?:wait|pause(?: the task)?)$/i.test(value)) return "pause";
  if (/^(?:resume|continue)(?: the task)?$/i.test(value)) return "resume";
  if (/^(?:stop(?: the current operation)?|cancel|don['’]t click (?:it|that))$/i.test(value)) return "stop";
}

function taskBar() {
  const bar = document.createElement("div");
  bar.className = "pet-chat-actions";
  bar.dataset.agentTask = "";
  const status = document.createElement("span");
  status.setAttribute("role", "status");
  const pause = document.createElement("button"),
    stop = document.createElement("button");
  pause.type = stop.type = "button";
  pause.textContent = "Pause";
  stop.textContent = "Stop";
  pause.disabled = true;
  status.textContent = "Checking desktop request…";
  bar.append(status, pause, stop);
  const host = document.querySelector(".bean-pet-chat footer") ?? document.body;
  host.prepend(bar);
  const redirect = document.createElement("form");
  const draft = document.createElement("input");
  draft.placeholder = "Wait, resume, or change the task…";
  draft.setAttribute("aria-label", "Steer desktop task");
  draft.maxLength = 2000;
  draft.required = true;
  const change = document.createElement("button");
  change.type = "submit";
  change.textContent = "Update";
  redirect.append(draft, change);
  bar.append(redirect);
  return { bar, status, pause, stop, redirect, draft };
}

export async function agentCommand(
  text: string,
  signal: AbortSignal,
  petId: string,
  state?: (value: string) => void,
): Promise<string | null> {
  signal.throwIfAborted();
  const input = text.trim().replace(/^(?:(?:could you|can you|would you|now|please)[ ,]+)+/i, "");
  const normalized = clean(input);
  const steering = steeringAction(normalized);
  if (steering) {
    context = undefined;
    return controlAgent(steering) ? "Desktop control requested." : "No desktop task is active.";
  }
  const previousContext = context?.petId === petId && context.expires > Date.now() ? context : undefined;
  const previous = previousContext?.guide;
  context = undefined;
  if (/^undo (?:that|(?:the |your )?last (?:action|edit|change))$/i.test(normalized)) {
    if (previous !== "field" || !previousContext?.name || !isTauri()) return unsupported;
    // This is the selected control's own undo stack. Never imply that it
    // tracks our edits or send Ctrl+Z to an arbitrary foreground window.
    const name = previousContext.name;
    if (!window.confirm(
      "Request Undo in the field “" + name + "”? Windows can undo only its most recent edit. " +
      "Cancel if you changed the field since my edit. Check the window and field before approving in Windows.",
    )) return "Undo cancelled.";
    signal.throwIfAborted();
    return executeGoal("control " + JSON.stringify({ verb: "shortcut", name, value: "undo" }), signal, petId, state);
  }
  const followup = /^(?:click|open) (?:it|that)$/i.test(normalized);
  if (followup && (previous === "field" || (previous !== "file" && !previousContext?.name)))
    return "Ask me to point to a specific control first.";
  const goal = followup
    ? previous === "file"
      ? "open file menu"
      : "control " + JSON.stringify({ verb: "click", name: previousContext!.name })
    : goalFor(input, previous === "notepad" || previous === "file");
  if (!goal) {
    if (desktopRequest.test(normalized) || /^(?:read|write|show|save|bring)\b.*\bnotepad\b/i.test(normalized)) {
      return /\bnotepad\b/i.test(input) || /^(?:type|append)\b/i.test(input) ? invalidPlan : unsupported;
    }
    return null;
  }
  if (!isTauri()) return "Desktop actions require the installed Windows app.";
  return executeGoal(goal, signal, petId, state, /\b(video|footage|clip|movie)\b/i.test(normalized));
}

async function executeGoal(
  goal: string,
  signal: AbortSignal,
  petId: string,
  state?: (value: string) => void,
  video = false,
): Promise<string> {
  if (control) return "Another desktop task is active. Pause or stop it first.";
  clearPreview?.();
  const { bar, status, pause, stop, redirect, draft } = taskBar();
  state?.("planning");
  let running = false,
    stopped = false,
    paused = false;
  let details = "";
  function request(action: Control) {
    if (stopped || (action !== "stop" && (!running || pause.disabled))) return;
    pause.disabled = true;
    if (action === "stop") {
      state?.("interrupted");
      stopped = stop.disabled = true;
      status.textContent = "Stopping…";
    }
    if (!running) return;
    void invoke<boolean>("desktop_" + action)
      .then((accepted) => {
        if (!running || stopped) return;
        if (accepted) paused = action === "pause";
        pause.textContent = paused ? "Resume" : "Pause";
        status.textContent = paused ? "Paused · resume within 2 minutes" : details;
      })
      .catch(() => {
        status.textContent = "Use Esc to stop in Windows.";
      })
      .finally(() => {
        pause.disabled = stopped || !running;
      });
  }
  const cancel = () => request("stop");
  const composer = bar.parentElement?.querySelector<HTMLTextAreaElement>(".pet-composer textarea");
  let replacement = false;
  const stoppedMessage = () =>
    replacement
      ? "I stopped. Review the new instruction in chat and send it when ready. Earlier changes may remain."
      : "Stopped. Check the application for any earlier changes.";
  redirect.onsubmit = (event) => {
    event.preventDefault();
    const value = draft.value.trim();
    if (!value || stopped) return;
    const steering = steeringAction(value);
    if (steering) {
      request(steering);
      draft.value = "";
      return;
    }
    if (composer) {
      // Never execute a correction implicitly or carry over prior consent.
      composer.value = value.replace(/^no[,\s]+/i, "");
      replacement = true;
    }
    cancel();
  };
  control = request;
  pause.onclick = () => request(paused ? "resume" : "pause");
  stop.onclick = cancel;
  signal.addEventListener("abort", cancel, { once: true });
  try {
    // Native code independently parses the identical goal again on execution.
    // Only a Windows permission prompt can authorize each individual step.
    const preview = await invoke<Preview>("desktop_plan", { goal });
    signal.throwIfAborted();
    if (stopped) return replacement ? stoppedMessage() : "Desktop plan cancelled before it started.";
    if (
      !Array.isArray(preview?.steps) ||
      !preview.steps.length ||
      preview.steps.length > 5 ||
      !preview.steps.every((s) => typeof s === "string" && s.trim()) ||
      !Array.isArray(preview.modes) ||
      preview.modes.length !== preview.steps.length ||
      !preview.modes.every((s) => ["Observe", "Guide", "Assist"].includes(s))
    )
      return invalidPlan;
    details = preview.modes.join(" → ") + " · approve each step in Windows";
    if (goal.startsWith("control ") || goal === "map visible controls")
      details += " · select the target app after approval";
    state?.(preview.modes[0] === "Observe" ? "observing" : preview.modes[0] === "Guide" ? "helping" : "executing");
    status.textContent = details;
    running = true;
    pause.disabled = false;
    const report = await invoke<Report>("desktop_run_plan", { goal });
    signal.throwIfAborted();
    if (stopped) return stoppedMessage();
    if (!report?.summary || typeof report.summary !== "string") return "I couldn't verify this task.";
    if (goal === "map visible controls") {
      if (
        !report.snapshot ||
        !Array.isArray(report.markers) ||
        report.markers.length === 0 ||
        report.markers.length > 48 ||
        !report.markers.every(validMarker)
      )
        throw "I couldn’t verify this window map.";
      localPreview(
        report,
        (name) => {
          if (signal.aborted || control) return;
          context = undefined;
          const guide = "control " + JSON.stringify({ verb: "guide", name });
          void executeGoal(guide, signal, petId, state)
            .then((message) => {
              if (!signal.aborted && context?.petId !== petId && !control && !clearPreview)
                localPreview({ summary: message, text: message });
            })
            .catch(() => {})
            .finally(() => {
              if (!signal.aborted && !control) state?.("idle");
            });
        },
        video,
      );
    } else localPreview(report);
    if (goal.startsWith("control ") && preview.steps.length === 1) {
      const entry = JSON.parse(goal.slice(8));
      if (entry.verb === "guide")
        context = { petId, expires: Date.now() + 60_000, guide: "control", name: entry.name };
      else if (entry.verb === "type" && !report.deliveryOnly && preview.modes[0] === "Assist")
        context = { petId, expires: Date.now() + 60_000, guide: "field", name: entry.name };
    } else if (goal.endsWith("show file menu") || goal === "show export button" || goal.includes("notepad")) {
      context = {
        petId,
        expires: Date.now() + 60_000,
        name: goal === "show export button" ? "Export" : undefined,
        guide: goal.endsWith("show file menu") ? "file" : goal === "show export button" ? "export" : "notepad",
      };
    }
    // Deliberately exclude visible text, titles, file paths and pixels.
    state?.(report.deliveryOnly ? "idle" : "success");
    return report.summary;
  } catch (error) {
    state?.(signal.aborted || stopped ? "interrupted" : "error");
    signal.throwIfAborted();
    if (!running) return invalidPlan;
    if (stopped) return stoppedMessage();
    return typeof error === "string" ? "Desktop action ended. " + error : "I couldn't verify this desktop action.";
  } finally {
    signal.removeEventListener("abort", cancel);
    running = false;
    control = undefined;
    if (composer && !replacement && draft.value.trim() && !steeringAction(draft.value))
      composer.value = draft.value;
    bar.remove();
  }
}
