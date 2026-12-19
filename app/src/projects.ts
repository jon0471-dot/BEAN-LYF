import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

interface Signature { parameters: string[]; returns: string }
interface Output { path: string; preview: string; manifest: { sha256: Record<string, string> }; sandbox?: Signature | null }
interface Check { actual: string; passed: boolean }
interface Saved { id: string; digest: string; kind: "narration" | "rust_function"; created: string }
interface Page { items: Saved[]; skipped: number; total: number; pageSize: number }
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
    <article data-library hidden>
      <h3>Saved projects</h3>
      <p>Open a project to check its files and preview the text. Export copies the two verified files and their manifest to a new folder in Downloads.</p>
      <div class="chat-actions">
        <button type="button" class="secondary-button" data-list>Load projects</button>
        <button type="button" class="secondary-button" data-prev hidden>Newer</button>
        <button type="button" class="secondary-button" data-next hidden>Older</button>
      </div>
      <p data-count></p>
      <div class="native-fields" data-saved hidden>
        <label>Project<select data-choice></select></label>
        <button type="button" class="secondary-button" data-open>Verify and open</button>
        <button type="button" class="secondary-button" data-copy disabled>Export to Downloads</button>
      </div>
    </article>
    <p role="status"></p><pre aria-label="Project output" tabindex="0" hidden></pre>
    <article data-sandbox hidden>
      <h3>Test one example</h3>
      <p>A limited in-memory interpreter checks this expression locally. It runs no native code or compiler.</p>
      <p data-signature></p>
      <div class="native-fields">
        <label>Arguments in order, separated by commas
          <input data-arguments type="text" maxlength="128" autocomplete="off" spellcheck="false" disabled>
        </label>
        <label>Expected result
          <input data-expected type="text" maxlength="12" autocomplete="off" spellcheck="false" disabled>
        </label>
        <button type="button" class="secondary-button" data-check disabled>Check result</button>
      </div>
      <p role="status" data-verdict></p>
    </article>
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
  const library = form.querySelector<HTMLElement>("[data-library]")!;
  const saved = library.querySelector<HTMLElement>("[data-saved]")!;
  const choice = library.querySelector<HTMLSelectElement>("[data-choice]")!;
  const load = library.querySelector<HTMLButtonElement>("[data-list]")!;
  const prev = library.querySelector<HTMLButtonElement>("[data-prev]")!;
  const next = library.querySelector<HTMLButtonElement>("[data-next]")!;
  const open = library.querySelector<HTMLButtonElement>("[data-open]")!;
  const copy = library.querySelector<HTMLButtonElement>("[data-copy]")!;
  const panel = form.querySelector<HTMLElement>("[data-sandbox]")!;
  const signature = panel.querySelector<HTMLElement>("[data-signature]")!;
  const args = panel.querySelector<HTMLInputElement>("[data-arguments]")!;
  const expected = panel.querySelector<HTMLInputElement>("[data-expected]")!;
  const check = panel.querySelector<HTMLButtonElement>("[data-check]")!;
  const verdict = panel.querySelector<HTMLElement>("[data-verdict]")!;
  let sandbox: Signature | undefined;
  let revision = 0;
  let items: Saved[] = [];
  let page = 0;
  let verified: Saved | undefined;
  let busy = false;
  library.hidden = !desktop;
  const sync = () => {
    const rust = kind.value === "rust_function";
    language.parentElement!.hidden = rust;
    goal.placeholder = rust ? "Write a function that squares a signed 32-bit integer." : "Welcome visitors to a botanical garden in two sentences.";
    form.querySelector<HTMLElement>("[data-scope]")!.textContent = rust
      ? "GIFTZ checks the syntax and permitted operations of one function. Reopen a saved draft to test supported i32 and bool expressions. Review the source before use."
      : "Creates a short script and WAV recording with a local synthetic voice. Review the wording and pronunciation.";
    const active = busy || !!running;
    kind.disabled = language.disabled = goal.disabled = active;
    create.disabled = !desktop || active;
    stop.disabled = progress.hidden = !active;
    load.disabled = prev.disabled = next.disabled = choice.disabled = open.disabled = active;
    copy.disabled = active || !verified || verified !== items[choice.selectedIndex];
    panel.hidden = !desktop || !sandbox || !verified || verified !== items[choice.selectedIndex];
    args.disabled = expected.disabled = check.disabled = active || panel.hidden;
    if (!desktop) status.textContent = "Use the desktop app to save local projects.";
  };
  const reset = () => {
    revision++;
    verified = sandbox = undefined;
    output.hidden = true;
    args.value = expected.value = signature.textContent = verdict.textContent = "";
    output.textContent = status.textContent = "";
    sync();
  };
  const configureCheck = (spec: Signature) => {
    sandbox = spec;
    signature.textContent = "(" + spec.parameters.join(", ") + ") → " + spec.returns;
    args.parentElement!.hidden = !spec.parameters.length;
    args.placeholder = spec.parameters.map(p => p.endsWith("bool") ? "true" : "3").join(", ");
    expected.placeholder = spec.returns === "bool" ? "true or false" : "Signed 32-bit integer";
  };
  const evaluate = async () => {
    const selected = verified;
    if (!desktop || busy || running || !selected || selected !== items[choice.selectedIndex] || !sandbox) return;
    const values = args.value.trim() ? args.value.split(",").map(s => s.trim()) : [];
    const answer = expected.value.trim();
    if (values.length !== sandbox.parameters.length || values.includes("") || !answer) {
      verdict.textContent = "Enter one value per parameter and an expected result.";
      return;
    }
    const current = revision;
    busy = true;
    sync();
    verdict.textContent = "Verifying files and checking this example…";
    try {
      const result = await invoke<Check>("project_check", {
        id: selected.id, digest: selected.digest, arguments: values, expected: answer,
      });
      if (current !== revision || selected !== items[choice.selectedIndex]) return;
      verdict.textContent = result.passed
        ? "Passed · Returned " + result.actual
        : "Failed · Expected " + answer + ", received " + result.actual;
    } catch (error) {
      if (current === revision) verdict.textContent = String(error);
    } finally {
      busy = false;
      sync();
    }
  };
  check.addEventListener("click", () => void evaluate());
  for (const input of [args, expected]) {
    input.addEventListener("input", () => { verdict.textContent = ""; });
    input.addEventListener("keydown", event => {
      if (event.key === "Enter") {
        event.preventDefault();
        if (!event.isComposing) void evaluate();
      }
    });
  }
  const show = (result: Output) => {
    status.textContent = "Verified " + Object.keys(result.manifest.sha256).join(", ") + " in " + result.path;
    output.textContent = result.preview;
    output.hidden = false;
  };
  const browse = async (action: "list" | "open" | "export", index = 0) => {
    if (!desktop || running || busy) return;
    const selected = items[choice.selectedIndex];
    if (action !== "list" && (!selected || (action === "export" && selected !== verified))) return;
    busy = true;
    reset();
    const current = revision;
    status.textContent = action === "list" ? "Reading project manifests…" : "Checking project files…";
    try {
      if (action === "list") {
        const result = await invoke<Page>("project_list", { page: index });
        items = result.items;
        page = index;
        choice.replaceChildren(...items.map(item => new Option(
          (item.kind === "narration" ? "Narration" : "Rust") + " · " + new Date(item.created).toLocaleString() + " · " + item.id.slice(0, 8), item.id
        )));
        saved.hidden = !items.length;
        prev.hidden = page === 0;
        next.hidden = (page + 1) * result.pageSize >= result.total;
        load.textContent = "Refresh projects";
        library.querySelector<HTMLElement>("[data-count]")!.textContent =
          result.total + " saved · " + result.skipped + " unreadable manifests";
        status.textContent = items.length ? "" : "No projects on this page.";
      } else {
        const result = await invoke<Output>(action === "open" ? "project_open" : "project_export",
          { id: selected.id, digest: selected.digest });
        if (current !== revision || selected !== items[choice.selectedIndex]) return;
        verified = selected;
        show(result);
        if (action === "open" && selected.kind === "rust_function" && result.sandbox) {
          configureCheck(result.sandbox);
        }
      }
    } catch (error) {
      if (current === revision) status.textContent = String(error);
    } finally {
      busy = false;
      sync();
    }
  };
  choice.addEventListener("change", reset);
  load.addEventListener("click", () => void browse("list"));
  prev.addEventListener("click", () => void browse("list", page - 1));
  next.addEventListener("click", () => void browse("list", page + 1));
  open.addEventListener("click", () => void browse("open"));
  copy.addEventListener("click", () => void browse("export"));
  const follow = async (task: Promise<Output>) => {
    reset();
    status.textContent = "Preparing the local project…";
    const listener = listen<string>("project-progress", ({ payload }) => {
      if (task === running && form.isConnected) status.textContent = payload;
    }).catch(() => undefined);
    try {
      show(await task);
    } catch (error) {
      status.textContent = String(error);
    } finally {
      if (running === task) running = undefined;
      sync();
      (await listener)?.();
    }
  };
  kind.addEventListener("change", reset);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (!desktop || running || busy || !goal.value.trim()) return;
    const request = { goal: goal.value.trim(), kind: kind.value, language: language.value };
    running = invoke<Output>("project_create", { request });
    void follow(running);
  });
  stop.addEventListener("click", () => {
    if (running || busy) void invoke("project_stop").catch((e) => { status.textContent = String(e); });
  });
  sync();
  if (running) void follow(running);
}
