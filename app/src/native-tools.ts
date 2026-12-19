import { invoke } from "@tauri-apps/api/core";

interface ActionReport { summary: string; text?: string; path?: string }
interface KnowledgeHit { id: string; title: string; content: string; source: string; score: number }
let runningAction: Promise<ActionReport> | null = null;

export function desktopPageMarkup(): string {
  return `<div class="page-intro"><div class="eyebrow">RIISHE 0611 · WINDOWS</div>
    <h1>Desktop <em>actions.</em></h1>
    <p class="lead">Run a single Notepad action or preview a sequence. Windows will ask for permission before each step. Press Escape to interrupt.</p></div>
  <section class="native-tool" id="desktop-workspace">
    <h2>Single action</h2>
    <form id="desktop-tool">
      <div class="native-fields"><label>Application<select name="app"><option value="notepad">Notepad</option></select></label>
      <label>Action<select name="action">
        <option value="open">Open Notepad</option><option value="focus">Bring to front</option>
        <option value="fileMenu">Open File menu</option><option value="observe">Read visible text</option><option value="append">Append text</option>
        <option value="scrollUp">Scroll up</option><option value="scrollDown">Scroll down</option>
        <option value="saveCopy">Save a local copy</option><option value="close">Close if saved</option>
      </select></label></div>
      <label hidden>Text to append<textarea rows="4" name="text" maxlength="512" disabled></textarea></label>
      <div class="chat-actions"><button type="submit" class="primary-button">Run once</button></div>
    </form>
    <p>Keep one visible Notepad window with one document. Reading and verifying actions can expose document text here. Saved copies stay in local app data.</p>
    <article>
      <h2>Plan a sequence</h2>
      <p id="plan-help">Write up to five supported actions in English, joined with “then”. Previewing only checks the words on this device.</p>
      <form id="desktop-plan">
        <label>Notepad instructions<textarea rows="2" name="goal" maxlength="3072" required
          aria-describedby="plan-help" autocomplete="off" spellcheck="false"
          placeholder='Open Notepad then append "Hello" then save a copy'></textarea></label>
        <details><summary>Supported actions</summary>
          <p>Open Notepad, focus Notepad, read visible text, append "your text", scroll up, scroll down or save a copy.</p>
          <p>Put “open Notepad” first and use “save a copy” once at most. Keep text to append inside straight double quotes.</p>
          <p>Use “open File menu” or “close Notepad if saved” only as the final step. A plan that appends text must leave the document open.</p>
        </details>
        <div class="chat-actions"><button type="submit" class="secondary-button" data-preview>Preview steps</button></div>
        <div data-preview-panel hidden>
          <ol aria-label="Planned Notepad actions" data-steps></ol>
          <p>Review the steps above. You can decline each action in the Windows permission prompt.</p>
          <div class="chat-actions"><button type="button" class="primary-button" data-run-plan disabled>Run plan</button></div>
        </div>
      </form>
    </article>
    <div class="chat-actions" data-busy hidden>
      <button type="button" class="secondary-button" data-stop disabled>Stop</button>
      <progress aria-label="Desktop action"></progress>
    </div>
    <p role="status"></p><pre hidden tabindex="0" aria-label="Local result"></pre>
    <button type="button" class="secondary-button" data-clear hidden>Clear result</button>
  </section>`;
}

export function bindDesktop(root: HTMLElement, desktop: boolean): void {
  const workspace = root.querySelector<HTMLElement>("#desktop-workspace")!;
  const form = workspace.querySelector<HTMLFormElement>("#desktop-tool")!;
  const app = form.querySelector<HTMLSelectElement>('[name="app"]')!;
  const action = form.querySelector<HTMLSelectElement>('[name="action"]')!;
  const input = form.querySelector<HTMLTextAreaElement>('[name="text"]')!;
  const run = form.querySelector<HTMLButtonElement>('[type="submit"]')!;
  const plan = workspace.querySelector<HTMLFormElement>("#desktop-plan")!;
  const goal = plan.querySelector<HTMLTextAreaElement>('[name="goal"]')!;
  const preview = plan.querySelector<HTMLButtonElement>("[data-preview]")!;
  const panel = plan.querySelector<HTMLElement>("[data-preview-panel]")!;
  const steps = plan.querySelector<HTMLOListElement>("[data-steps]")!;
  const runPlan = plan.querySelector<HTMLButtonElement>("[data-run-plan]")!;
  const stop = workspace.querySelector<HTMLButtonElement>("[data-stop]")!;
  const clear = workspace.querySelector<HTMLButtonElement>("[data-clear]")!;
  const busy = workspace.querySelector<HTMLElement>("[data-busy]")!;
  const output = workspace.querySelector<HTMLElement>("pre")!;
  const status = workspace.querySelector<HTMLElement>('[role="status"]')!;
  let revision = 0;
  let reviewed = "";
  let checking = false;
  const invalidate = () => {
    ++revision;
    reviewed = "";
    panel.hidden = true;
    steps.replaceChildren();
  };
  const sync = () => {
    const pending = !!runningAction;
    run.disabled = pending || checking || !desktop;
    goal.disabled = pending || !desktop;
    preview.disabled = pending || checking || !desktop || !goal.value.trim();
    runPlan.disabled = pending || checking || !desktop || !reviewed || reviewed !== goal.value;
    app.disabled = action.disabled = pending;
    input.parentElement!.hidden = action.value !== "append";
    input.required = action.value === "append";
    input.disabled = pending || !input.required;
    stop.disabled = busy.hidden = !pending;
    if (!desktop) status.textContent = "Install the Windows app to use desktop actions.";
  };
  const reset = () => {
    output.textContent = status.textContent = "";
    output.hidden = clear.hidden = true;
  };
  async function show(task: Promise<ActionReport>): Promise<void> {
    reset();
    sync();
    status.textContent = "Desktop request active · check the permission prompt.";
    busy.scrollIntoView?.({ block: "nearest" });
    try {
      const result = await task;
      if (!form.isConnected) return;
      status.textContent = result.summary;
      output.textContent = [result.text, result.path].filter(Boolean).join("\n");
      output.hidden = !output.textContent;
      clear.hidden = false;
    } catch (error) {
      status.textContent = "Desktop action ended. " + String(error);
      clear.hidden = false;
    } finally {
      if (runningAction === task) runningAction = null;
      sync();
    }
  }
  clear.addEventListener("click", reset);
  action.addEventListener("change", () => { reset(); sync(); });
  goal.addEventListener("input", () => {
    if (reviewed || checking) reset();
    invalidate();
    sync();
  });
  plan.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (preview.disabled || runningAction || !desktop || checking) return;
    invalidate();
    reset();
    const instruction = goal.value;
    const ticket = revision;
    checking = true;
    sync();
    status.textContent = "Checking instructions locally…";
    try {
      const result = await invoke<{ steps: string[] }>("desktop_plan", { goal: instruction });
      if (!plan.isConnected || ticket !== revision || instruction !== goal.value) return;
      if (!Array.isArray(result.steps) || !result.steps.length || result.steps.length > 5
        || !result.steps.every(step => typeof step === "string" && step.trim())) {
        throw new Error("Expected one to five supported steps.");
      }
      for (const step of result.steps) {
        const item = document.createElement("li");
        item.textContent = step;
        item.style.overflowWrap = "anywhere";
        item.style.whiteSpace = "pre-wrap";
        steps.append(item);
      }
      reviewed = instruction;
      panel.hidden = false;
      status.textContent = "Preview ready. No desktop action has started.";
    } catch (error) {
      if (ticket === revision) status.textContent = "Could not preview the plan. " + String(error);
    } finally {
      checking = false;
      sync();
    }
  });
  runPlan.addEventListener("click", () => {
    if (runPlan.disabled || !desktop || runningAction || checking || !reviewed || reviewed !== goal.value) return;
    runningAction = invoke<ActionReport>("desktop_run_plan", { goal: reviewed });
    invalidate();
    void show(runningAction);
  });
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (!desktop || runningAction || checking) return;
    invalidate();
    const request = { app: app.value, action: action.value,
      ...(action.value === "append" ? { text: input.value } : {}) };
    runningAction = invoke<ActionReport>("desktop_action", { request });
    void show(runningAction);
  });
  stop.addEventListener("click", async () => {
    const task = runningAction;
    if (!task) return;
    try {
      const accepted = await invoke<boolean>("desktop_stop");
      if (task === runningAction) status.textContent = accepted ? "Stopping…" : "Waiting for the action result…";
    } catch (error) {
      if (task === runningAction) status.textContent = "Stop failed. " + String(error);
    }
  });
  if (runningAction) void show(runningAction);
  else sync();
}

export function recoveryMarkup(): string {
  return `<section class="native-tool" id="recovery-tool">
    <h2>Recover a database copy</h2>
    <p>Restore a local snapshot into a separate recovery folder. Your current database and companion identities stay in place.</p>
    <button type="button" class="secondary-button" data-list>Find snapshots</button>
    <label hidden>Available snapshots<select data-file></select></label>
    <label hidden><span><input type="checkbox" data-confirm> Create a separate recovery copy of this snapshot</span></label>
    <button type="button" class="secondary-button" data-recover disabled hidden>Restore copy</button>
    <p role="status"></p>
  </section>`;
}

export function bindRecovery(root: HTMLElement, desktop: boolean): void {
  const section = root.querySelector<HTMLElement>("#recovery-tool")!;
  const list = section.querySelector<HTMLButtonElement>("[data-list]")!;
  const select = section.querySelector<HTMLSelectElement>("[data-file]")!;
  const confirm = section.querySelector<HTMLInputElement>("[data-confirm]")!;
  const restore = section.querySelector<HTMLButtonElement>("[data-recover]")!;
  const status = section.querySelector<HTMLElement>('[role="status"]')!;
  list.disabled = !desktop;
  if (!desktop) status.textContent = "Database recovery requires the installed app.";
  const reset = () => {
    restore.disabled = true;
    confirm.checked = false;
  };
  select.addEventListener("change", reset);
  confirm.addEventListener("change", () => { restore.disabled = !select.value || !confirm.checked; });
  list.addEventListener("click", async () => {
    list.disabled = true;
    reset();
    select.replaceChildren();
    status.textContent = "Looking for snapshots…";
    try {
      const files = await invoke<string[]>("list_backups");
      for (const file of files) select.add(new Option(file, file));
      status.textContent = files.length ? "" : "No local snapshots found.";
    } catch (error) {
      status.textContent = "Could not list backups. " + String(error);
    } finally {
      list.disabled = false;
      restore.hidden = select.parentElement!.hidden = confirm.closest("label")!.hidden = !select.value;
    }
  });
  restore.addEventListener("click", async () => {
    if (!desktop || !select.value || !confirm.checked || restore.disabled) return;
    list.disabled = select.disabled = confirm.disabled = true;
    reset();
    status.textContent = "Verifying and copying the snapshot…";
    try {
      const directory = await invoke<string>("restore_backup", { filename: select.value });
      status.textContent = "Recovery copy verified in " + directory;
    } catch (error) {
      status.textContent = "Recovery failed. " + String(error);
    } finally {
      list.disabled = select.disabled = confirm.disabled = false;
    }
  });
}

export function knowledgeMarkup(): string {
  return `<form class="native-tool" id="knowledge-tool">
    <div class="eyebrow">BEAN AI BRAIN</div><h2>Search local knowledge</h2>
    <div class="native-fields">
      <label>Collection<select name="specialist"><option value="shared">Shared</option>
        <option>RIISHE</option><option>LAXII</option><option>JAZMII</option><option>NIIKI</option>
        <option>GIFTZ</option><option value="GANGZII">GANZII</option></select></label>
      <label>Keywords<input name="query" type="search" maxlength="200" required placeholder="Search reviewed records"></label>
      <button class="primary-button" type="submit">Search</button>
    </div><p role="status"></p><div data-results></div>
  </form>`;
}

export function bindKnowledge(root: HTMLElement, desktop: boolean): void {
  const form = root.querySelector<HTMLFormElement>("#knowledge-tool")!;
  const status = form.querySelector<HTMLElement>('[role="status"]')!;
  const results = form.querySelector<HTMLElement>("[data-results]")!;
  const button = form.querySelector<HTMLButtonElement>("button")!;
  const query = form.querySelector<HTMLInputElement>("input")!;
  const specialist = form.querySelector<HTMLSelectElement>("select")!;
  button.disabled = !desktop;
  if (!desktop) status.textContent = "Local search requires the installed application.";
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (button.disabled || !query.value.trim()) return;
    results.replaceChildren();
    status.textContent = "Searching…";
    button.disabled = query.disabled = specialist.disabled = true;
    try {
      const hits = await invoke<KnowledgeHit[]>("knowledge_search", { query: query.value.trim(), specialist: specialist.value });
      if (!form.isConnected) return;
      status.textContent = hits.length ? `${hits.length} local result${hits.length === 1 ? "" : "s"}` : "No matching records in this collection.";
      for (const hit of hits) {
        const item = document.createElement("article");
        const title = document.createElement("h3");
        const content = document.createElement("p");
        const citation = document.createElement("small");
        title.textContent = hit.title;
        content.textContent = hit.content;
        citation.textContent = [hit.source, hit.id].filter(Boolean).join(" · ");
        item.append(title, content, citation);
        results.append(item);
      }
    } catch (error) {
      status.textContent = "Local search failed. " + String(error);
    } finally {
      button.disabled = query.disabled = specialist.disabled = false;
    }
  });
}

interface HardwareSnapshot {
  cpuThreads: number | null;
  cpuUsagePercent: number | null;
  ramTotalBytes: number | null;
  ramAvailableBytes: number | null;
  diskTotalBytes: number | null;
  diskAvailableBytes: number | null;
  adapters: {
    name: string;
    dedicatedBytes: number;
    processLocalBytes: number | null;
    processBudgetBytes: number | null;
  }[];
  lowSpec: boolean;
  recommendation: string;
}

export function hardwareMarkup(): string {
  return `<section class="native-tool" id="hardware-tool">
    <h2>Hardware and model capacity</h2>
    <p>Check current system load and the drive used for local data. Measurements stay on this device.</p>
    <button type="button" class="secondary-button" data-sample>Check resources</button>
    <p role="status"></p>
    <dl hidden></dl><small hidden>GPU usage and budget cover the desktop process only. Separate inference processes have their own allocations.</small>
  </section>`;
}

export function bindHardware(root: HTMLElement, desktop: boolean): void {
  const section = root.querySelector<HTMLElement>("#hardware-tool")!;
  const sample = section.querySelector<HTMLButtonElement>("[data-sample]")!;
  const status = section.querySelector<HTMLElement>('[role="status"]')!;
  const measurements = section.querySelector("dl")!;
  const footnote = section.querySelector("small")!;
  const gib = (n: number | null) => n == null ? "unavailable" : (n / 2 ** 30).toFixed(1) + " GiB";
  const usage = (n: number | null) => n == null ? "unavailable" : n.toFixed(1) + "%";
  const add = (label: string, value: string) => {
    const term = document.createElement("dt");
    const detail = document.createElement("dd");
    term.textContent = label;
    detail.textContent = value;
    measurements.append(term, detail);
  };
  sample.disabled = !desktop;
  if (!desktop) status.textContent = "Open the Windows app to check resources.";
  sample.addEventListener("click", async () => {
    if (!desktop || sample.disabled) return;
    sample.disabled = true;
    measurements.hidden = footnote.hidden = true;
    measurements.replaceChildren();
    status.textContent = "Measuring available resources…";
    try {
      const result = await invoke<HardwareSnapshot>("hardware_status");
      if (!section.isConnected) return;
      add("CPU", `${result.cpuThreads ?? "Unknown"} logical threads · Usage ${usage(result.cpuUsagePercent)}`);
      add("RAM", `Available ${gib(result.ramAvailableBytes)} · Total ${gib(result.ramTotalBytes)}`);
      add("App drive", `Available ${gib(result.diskAvailableBytes)} · Total ${gib(result.diskTotalBytes)}`);
      if (!result.adapters.length) add("GPU", "No GPU measurements available");
      for (const gpu of result.adapters) {
        add(gpu.name, `Dedicated ${gib(gpu.dedicatedBytes)} · App usage ${gib(gpu.processLocalBytes)} · App budget ${gib(gpu.processBudgetBytes)}`);
      }
      measurements.hidden = false;
      footnote.hidden = !result.adapters.length;
      const time = new Date().toLocaleTimeString();
      status.textContent = [time, result.lowSpec && "Limited resources", result.recommendation].filter(Boolean).join(" · ");
      sample.textContent = "Refresh resources";
    } catch (error) {
      status.textContent = "Hardware check failed. " + String(error);
    } finally {
      sample.disabled = false;
    }
  });
}
