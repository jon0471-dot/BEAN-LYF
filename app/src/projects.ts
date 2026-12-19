import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

interface Output { path: string; preview: string; manifest: { sha256: Record<string, string> } }
let running: Promise<Output> | undefined;

export function projectsMarkup(): string {
  return `<form class="native-tool" id="local-project">
    <div><h2>Create a local project</h2><p>RIISHE turns your brief into files in a new project folder. Your previous projects stay intact.</p></div>
    <div class="native-fields">
      <label>Output<select name="kind"><option value="rust_function">Rust function · GIFTZ</option><option value="narration">Narrated audio · GANZII</option></select></label>
      <label hidden>Speech language<select name="language"><option value="en">English</option><option value="ta">Tamil</option><option value="hi">Hindi</option><option value="ml">Malayalam</option><option value="te">Telugu</option><option value="kn">Kannada</option></select></label>
    </div>
    <label>Brief<textarea name="goal" maxlength="750" rows="3" required></textarea></label>
    <p data-scope></p>
    <div class="chat-actions">
      <button class="primary-button" type="submit">Create project</button>
      <button class="secondary-button" type="button" data-project-stop disabled>Stop</button>
      <progress aria-label="Project progress" hidden></progress>
    </div>
    <p role="status"></p><pre aria-label="Project output" tabindex="0" hidden></pre>
  </form>`;
}
export function bindProjects(root: HTMLElement, desktop: boolean): void {
  const form = root.querySelector<HTMLFormElement>("#local-project")!;
  const kind = form.querySelector<HTMLSelectElement>("[name=kind]")!;
  const language = form.querySelector<HTMLSelectElement>("[name=language]")!;
  const goal = form.querySelector<HTMLTextAreaElement>("textarea")!;
  const create = form.querySelector<HTMLButtonElement>("[type=submit]")!;
  const stop = form.querySelector<HTMLButtonElement>("[data-project-stop]")!;
  const progress = form.querySelector("progress")!;
  const status = form.querySelector<HTMLElement>("[role=status]")!;
  const output = form.querySelector("pre")!;
  const sync = () => {
    const rust = kind.value === "rust_function";
    language.parentElement!.hidden = rust;
    goal.placeholder = rust ? "Write a function that squares a signed 32-bit integer." : "Welcome visitors to a botanical garden in two sentences.";
    form.querySelector<HTMLElement>("[data-scope]")!.textContent = rust
      ? "One arithmetic or comparison function. GIFTZ checks the syntax and permitted operations. Review the source before use. Code is never run here."
      : "Creates a short script and WAV recording with a local synthetic voice. Review the wording and pronunciation.";
    kind.disabled = language.disabled = goal.disabled = !!running;
    create.disabled = !desktop || !!running;
    stop.disabled = progress.hidden = !running;
    if (!desktop) status.textContent = "Use the desktop app to save local projects.";
  };
  const follow = async (task: Promise<Output>) => {
    sync();
    output.hidden = true;
    status.textContent = "Preparing the local project…";
    const listener = listen<string>("project-progress", ({ payload }) => {
      if (task === running && form.isConnected) status.textContent = payload;
    }).catch(() => undefined);
    try {
      const result = await task;
      status.textContent = "Verified " + Object.keys(result.manifest.sha256).join(", ") + " in " + result.path;
      output.textContent = result.preview;
      output.hidden = false;
    } catch (error) {
      status.textContent = String(error);
    } finally {
      if (running === task) running = undefined;
      sync();
      (await listener)?.();
    }
  };
  kind.addEventListener("change", () => { output.hidden = true; status.textContent = ""; sync(); });
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (!desktop || running || !goal.value.trim()) return;
    const request = { goal: goal.value.trim(), kind: kind.value, language: language.value };
    running = invoke<Output>("project_create", { request });
    void follow(running);
  });
  stop.addEventListener("click", () => {
    if (running) void invoke("project_stop").catch((e) => { status.textContent = String(e); });
  });
  sync();
  if (running) void follow(running);
}
