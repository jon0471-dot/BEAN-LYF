import { invoke } from "@tauri-apps/api/core";
import { readPet } from "./pet-manager";
import { petArt, expressions } from "./pet-art";
import { readPicture } from "./pet-studio";
import { mesh, inspectMesh, riggedGltf } from "./studio-mesh";
import { makeSound, playSound, playTrack, stopSound, triggerEffect } from "./studio-effects";
import { bundle, motionFile } from "./studio-bundle";
import { blocked, specify, type Intent } from "./studio-intent";
import { verifyDraft } from "./studio-verify";
import {
  actions,
  behavior,
  checkedRules,
  execute,
  fresh,
  profile,
  rejectDraft,
  snapshot,
  type Row,
  type Turn,
  type Snapshot,
} from "./studio-plan";
import "./workspace.css";

const pages = [
  ["home", "Home", "M3 10 12 3l9 7v11h-6v-7H9v7H3Z"],
  ["create", "Create a Companion", "M10 3 8 9l-6 2 6 2 2 7 2-7 6-2-6-2Z M19 2v5m-2.5-2.5h5M19 16v5m-2.5-2.5h5"],
  ["companions", "My Companions", "M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z"],
  ["pets", "Pet Manager", "M3 6h4m5 0h9M3 18h10m5 0h3M7 4h5v4H7zM13 16h5v4h-5z"],
  [
    "settings",
    "Settings",
    "M9 3h6l1 3 3 1 2 5-2 5-3 1-1 3H9l-1-3-3-1-2-5 2-5 3-1Z M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0",
  ],
];
const esc = (v: unknown) =>
  String(v ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const uid = () => crypto.randomUUID();
function checklist(spec?: Intent) {
  if (!spec) return "";
  const checks = spec.requirements;
  const pending = checks.filter((r) => r.state !== "COMPLETED").length;
  return `<details class="ws-checklist" ${blocked(spec) ? "open" : ""}><summary>Requirements · ${checks.length - pending}/${checks.length} checked${spec.reviewed ? " · Approved" : ""}</summary>
    <small>${spec.freedom ? "Creative suggestions allowed" : "Only requested changes"}${spec.correction === undefined ? "" : " · Corrects v" + (spec.correction + 1)}</small>
    ${checks
      .map(
        (
          r,
        ) => `<div data-requirement="${esc(r.key)}" data-check="${esc(r.state)}"><span>${esc(r.label)}${r.negative || ["reference", "concept", "delta", "surface", "request"].includes(r.key) || r.expected === r.label ? "" : " · " + esc(r.expected)}</span>
      <b>${esc(r.state)}</b><small>${esc(r.engine)}${r.evidence ? " · " + esc(r.evidence) : ""}</small></div>`,
      )
      .join("")}
    ${spec.referenceNotes ? `<p>Reference · ${esc(spec.referenceNotes)}</p>` : ""}
    ${spec.candidateNotes ? `<p>Concept · ${esc(spec.candidateNotes)}</p>` : ""}
    </details>`;
}
let selected = "",
  editId = "";
const icon = (path: string) =>
  `<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linejoin="round" stroke-linecap="round"><path d="${path}"/></svg>`;
const titles = Object.fromEntries(pages.map(([key, label]) => [key, label]));
const prefs = () => ({
  language: localStorage.getItem("bean.default.language") || "auto",
  voice: localStorage.getItem("bean.default.voice") || "default",
});
export function workspaceFrame(page: string, logo: string, legacy: () => string) {
  const compact = window.innerWidth > 710 && localStorage.getItem("bean.compact") === "1";
  const pageBody =
    page === "create"
      ? editor()
      : page === "home" || page === "companions"
        ? '<div class="ws-library">Opening local library…</div>'
        : page === "settings"
          ? `<section class="ws-options"><h2>Workspace preferences</h2>
    <label>Appearance<select data-pref="density"><option value="normal">Standard</option><option value="dense">Compact</option></select></label>
    <label>New pet language<select data-pref="language"><option value="auto">Automatic</option>${["en", "ta", "te", "kn", "ml", "hi"].map((lang, i) => `<option value="${lang}">${["English", "Tamil", "Telugu", "Kannada", "Malayalam", "Hindi"][i]}</option>`).join("")}</select></label>
    <label>New pet voice<select data-pref="voice"><option value="default">Standard</option><option value="m3">Deep</option><option value="f3">Bright</option></select></label>
    <label>AI routing<select data-pref="routing"><option value="auto">Installed local models</option><option value="rules">Lightweight rules</option></select></label></section>` +
            legacy()
          : legacy();
  return `<div class="bean-workspace ${compact ? "ws-compact" : ""}" data-density="${localStorage.getItem("bean.default.density") === "dense" ? "dense" : "normal"}">
  <aside class="sidebar ws-rail"><div class="ws-logo"><img alt="" src="${logo}"><b>BEAN LYF</b></div>
  <button class="ws-new" data-new title="New creation"><span>＋</span><b>New creation</b></button>
  <nav aria-label="Main navigation">${pages.map(([id, label, path]) => `<button title="${label}" data-page="${id}" aria-current="${page === id ? "page" : "false"}">${icon(path)}<b>${label}</b></button>`).join("")}</nav>
  <div class="ws-history"><small>Recent sessions</small><div data-recents></div></div>
  <div class="ws-foot"><span>◉</span><b>On this device</b></div></aside>
  <main class="ws-main"><header class="ws-top"><button data-collapse aria-label="Toggle sidebar">${icon("M3 4h18v16H3zM9 4v16")}</button><strong>${titles[page] || "Companion tools"}</strong><span data-runtime>Checking runtime…</span>${page === "create" ? '<button data-pane title="Toggle preview" aria-label="Toggle preview">◫</button>' : ""}</header>
  <section id="page-content" class="ws-page ws-${page}">${pageBody}</section></main></div>`;
}

const examples = [
  "Create a cute purple dragon with gold eyes that flies, roars and breathes fire.",
  "Make a friendly little mint robot with headphones that dances on click.",
  "Design a sleepy fox with glowing eyes and a magic reaction.",
];
function editor() {
  return `<div class="ws-center"><div class="ws-log" aria-live="polite"></div><div class="ws-compose"><div data-attachment></div>
  <textarea aria-label="Instructions for RIISHE" rows="3" maxlength="1200" placeholder="Describe a companion or ask for a change…"></textarea>
  <div class="ws-line"><button data-attach title="Attach PNG or GIF" aria-label="Attach image">＋</button><input type="file" accept="image/png,image/gif" hidden>
  <span>RIISHE · Local</span><button data-stop hidden>Stop</button><button class="ws-gold" data-send title="Send instructions" aria-label="Send instructions">↑</button></div></div>
  <div class="ws-hint">Enter to send · Shift + Enter for a new line</div></div>
  <aside class="ws-preview"><div data-preview></div><div class="ws-approve"><button class="ws-gold" data-save disabled>Save companion</button></div></aside>`;
}
const example: Snapshot = {
  name: "Ember",
  appearance: "Dragon",
  accent: "#d6b77a",
  personality: "Curious",
  config: {
    species: "Fantasy",
    studioDragon: "yes",
    skin: "#b37242",
    eyeColor: "#ebcb84",
    motion: "fly",
    studioEffect: "fire",
  },
};
const download = (name: string, blob: Blob) => {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(a.href), 5000);
};
type Summary = { id: string; name: string; createdAt: string; isActive: boolean };
export function mountWorkspace(
  root: HTMLElement,
  page: string,
  go: (page: string) => void,
  refresh: () => Promise<void>,
  toast: (message: string) => void,
  items: Summary[],
) {
  const shell = root.querySelector<HTMLElement>(".bean-workspace")!;
  const q = <T extends HTMLElement = HTMLElement>(selector: string) => shell.querySelector<T>(selector)!;
  const button = (selector: string) => q<HTMLButtonElement>("[" + selector + "]");
  let ended = false,
    busy = false,
    controller: AbortController | undefined;
  let sessions: Row[] = [],
    project = fresh(),
    row: Row = { id: uid(), title: "New creation", petId: null, revision: 0 };
  const models = new Set<string>();
  const draft = () => project.versions[project.cursor];
  const text = q<HTMLTextAreaElement>(".ws-compose textarea");
  if (page === "companions") {
    const panel = document.createElement("section");
    panel.id = "artwork-review";
    panel.className = "artwork-review";
    panel.setAttribute("aria-live", "polite");
    q("#page-content").prepend(panel);
  }
  let attachment: string | undefined,
    expression = "idle",
    paused = false,
    showMesh = false,
    ready = false;
  const listMarkup = (count: number) =>
    sessions
      .slice(0, count)
      .map((r) => `<button data-open="${esc(r.id)}" title="${esc(r.title)}">${esc(r.title)}</button>`)
      .join("") || "<small>No creations yet</small>";
  async function recent() {
    sessions = await invoke<Row[]>("studio_list");
    if (ended) return;
    if (selected && !sessions.some((r) => r.id === selected)) selected = "";
    q("[data-recents]").innerHTML = listMarkup(25);
  }
  const open = (id = "", pet = "") => {
    selected = id;
    editId = pet;
    go("create");
  };
  const report = (e: unknown) => {
    if (!ended) toast(e instanceof Error ? e.message : String(e));
  };
  async function library() {
    const home = page === "home";
    const ids = await invoke<string[]>("pet_ids");
    const active = items.find((item) => item.isActive);
    if (active && ids.includes(active.id)) {
      ids.splice(ids.indexOf(active.id), 1);
      ids.unshift(active.id);
    }
    const box = q(".ws-library");
    box.innerHTML = home
      ? `<small>YOUR WORKSPACE</small><h1>Welcome back.</h1><p>${active ? esc(active.name) + " is active." : "Create your first desktop companion."}</p>
      <div class="ws-line"><button class="ws-gold" data-new>＋ Create a Companion</button>${sessions[0] ? `<button data-open="${esc(sessions[0].id)}">Continue creating →</button>` : ""}</div>
      <h2>Companions</h2>`
      : `<h1>My Companions</h1><p>Select a companion to open its project.</p>`;
    const cards = document.createElement("div");
    cards.className = "ws-cards";
    box.append(cards);
    if (!ids.length) cards.innerHTML = "<button data-new>＋ Start a new creation</button>";
    for (const id of home ? ids.slice(0, 4) : ids) {
      const card = document.createElement("button");
      card.dataset.pet = id;
      card.textContent = "Loading…";
      cards.append(card);
      const observer = new IntersectionObserver((entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        observer.disconnect();
        void readPet(id)
          .then((pet) => {
            card.innerHTML = `<div>${petArt(pet)}</div><strong>${esc(pet.name)}</strong><small>${esc(pet.config.subject || pet.config.species || "Companion")} · ${pet.archived ? "Archived" : pet.isActive ? "Active" : pet.hidden ? "Hidden" : "Saved"}</small><p>${esc(pet.personality.slice(0, 85))}</p><small>${esc(items.find((i) => i.id === id)?.createdAt?.slice(0, 10))}</small>`;
            if (pet.archived) card.dataset.archive = "true";
          })
          .catch(report);
      });
      observer.observe(card);
      observers.push(observer);
    }
    if (home)
      box.insertAdjacentHTML("beforeend", `<h2>Recent sessions</h2><div class="ws-links">${listMarkup(5)}</div>`);
    else box.insertAdjacentHTML("beforeend", "<button data-manage>Manage companions →</button>");
  }
  const observers: IntersectionObserver[] = [];
  function log() {
    const box = q(".ws-log");
    const pinned = box.scrollHeight - box.scrollTop - box.clientHeight < 100;
    if (!project.turns.length) {
      box.innerHTML = `<div class="ws-intro"><div class="ws-spark">✧</div><small>RIISHE</small><h1>${draft() ? "What should change?" : "Who shall we create?"}</h1>
      <p>${draft() ? "Describe one detail or try a new behavior." : "Start with a look, a personality or a special ability."}</p>
      ${examples.map((s, i) => `<button data-example="${i}">${s}<span>↗</span></button>`).join("")}</div>`;
      return;
    }
    box.innerHTML = project.turns
      .map(
        (
          t,
          i,
        ) => `<article><div class="ws-bubble">${esc(t.text)}${t.attachment ? `<img alt="Reference" src="${esc(project.images[t.attachment])}">` : ""}</div>
    <button data-edit="${i}">Edit instruction</button>
    <h3>✧　RIISHE</h3><details ${i === project.turns.length - 1 ? "open" : ""}><summary>${t.steps.filter((s) => s.state === "done").length} of ${t.steps.length} tasks complete</summary>
    ${t.steps.map((s) => `<div class="ws-task" data-state="${esc(s.state)}"><b>${esc(s.engine)}</b> ${esc(s.label)} <em>${esc(s.state)}</em>${s.detail ? `<small>${esc(s.detail)}</small>` : ""}</div>`).join("")}</details>
    ${checklist(t.intent)}
    <p>${esc(t.rejected ? "Rejected · The original instructions are retained for correction." : t.note)}</p>${t.result !== undefined ? `<button data-rev="${t.result}">View revision ${t.result + 1}</button>` : ""}${t.retry && !busy ? `<button data-retry="${i}">Retry</button>` : ""}</article>`,
      )
      .join("");
    if (pinned || !busy) box.scrollTop = box.scrollHeight;
  }
  function preview() {
    const s = draft() || example,
      c = s.config,
      pet = profile(project, row, s);
    const live = !!draft(),
      model = c.mesh === "yes",
      audio = c.sound && c.sound !== "none";
    if (c.danceOnBeat !== "yes") stopSound();
    const history = project.versions
      .map(
        (v, i) =>
          `<option value="${i}" ${i === project.cursor ? "selected" : ""}>v${i + 1} · ${esc(v.name)}${i === project.published ? " · Saved" : ""}</option>`,
      )
      .join("");
    const out = q("[data-preview]");
    const existing = out.querySelector<HTMLInputElement>("[data-name]");
    const name = existing?.dataset.version === String(project.cursor) ? existing.value : s.name;
    out.innerHTML = `<div class="ws-line"><b>Live preview</b><small>${!live ? "Example" : project.published === project.cursor ? "Saved" : "Draft"}</small></div>
      <div class="ws-stage ${paused ? "studio-paused" : ""}">${showMesh && model ? '<canvas width="540" height="540" aria-label="Drag to rotate the mesh"></canvas>' : `<button data-studio-trigger aria-label="Trigger reaction">${petArt(pet, expression)}</button>`}</div>
      <div class="ws-line">${model ? "<button data-mesh>" + (showMesh ? "2D" : "3D") + "</button>" : ""}${!showMesh || !model || c.rig === "yes" ? `<button data-pause>${paused ? "Play" : "Pause"}</button>` : ""}${!showMesh || !model ? `<select aria-label="Expression" data-expression>${expressions.map((x) => `<option ${x === expression ? "selected" : ""}>${x}</option>`).join("")}</select><button data-trigger>Test</button>` : `<small>Drag to rotate · ${c.rig === "yes" ? "Rigged" : "Unrigged"}</small>`}</div>
      ${c.danceOnBeat === "yes" ? `<div class="ws-track"><button data-music>Play local track</button> <button data-mute>Stop</button><input type="file" hidden data-track accept="audio/*"><small>Dance to the beat in 2D. Audio stays on this device and is never saved.</small></div>` : ""}
      ${
        live
          ? `<div class="ws-info"><input maxlength="48" aria-label="Companion name" data-name data-version="${project.cursor}" value="${esc(name)}"><p>${esc(c.subject || (c.studioDragon === "yes" ? "Dragon" : c.species))} · ${esc(s.personality)}</p>
      <label>Revision<select data-history>${history}</select></label>
      ${s.rejected ? "<p>Rejected. Describe a correction to make a new draft.</p>" : project.published !== project.cursor ? "<button data-reject>Reject & correct</button>" : ""}
      ${checklist(s.intent)}
      <h4>Project files</h4>
      <details><summary>Sources & history</summary><pre>${esc(JSON.stringify(s.files || {}, null, 2))}</pre></details>
      ${s.concept ? `<div class="ws-concept"><img alt="LAXII concept" src="${esc(project.images[s.concept])}"><button data-concept>${s.imageKey === s.concept ? "Use vector" : "Use concept"}</button><button data-png>↓ PNG</button></div>` : ""}
      ${s.imageKey && s.imageKey !== s.concept ? "<button data-vector>Use vector artwork</button>" : ""}
      ${model ? "<button data-obj>↓ companion.obj</button>" : ""}
      ${model && c.rig === "yes" ? "<button data-gltf>↓ Rigged glTF</button>" : ""}
      ${s.files?.["motion.json"] ? `<details><summary>motion.json</summary><pre>${esc(motionFile(c))}</pre></details>` : ""}
      ${audio ? `<div class="ws-line"><button data-play>▷ ${esc(c.sound)}</button><button data-mute>Stop</button><button data-wav>↓ WAV</button></div>` : ""}
      <details><summary>behavior.json</summary><textarea aria-label="Behavior code" data-code rows="7">${esc(JSON.stringify(behavior(c), null, 2))}</textarea><small>${esc(
        Object.entries(actions)
          .map(([k, v]) => k + " · " + v.join(", "))
          .join("\n"),
      )}${esc("\nspeed · 0.3–3\nsoundSeconds · 0.2–5 with a sound")}</small><button data-apply>Validate & stage</button></details>
      <details><summary>companion.json</summary><pre>${esc(JSON.stringify(c, null, 2))}</pre></details>
      <button data-export>↓ Export project ZIP</button> <button data-json>↓ JSON</button><small>Includes all revisions, prompts and attachments.</small></div>`
          : ""
      }
      ${row.revision ? "<button data-delete-session>Delete session</button>" : ""}`;
    if (showMesh && model) inspectMesh(q("canvas"), mesh(c), c);
    button("data-save").disabled = !live || busy || !!s.rejected || !!blocked(s.intent);
  }
  function block(value: boolean) {
    if (value) stopSound();
    busy = value;
    button("data-stop").hidden = !value || !controller;
    button("data-send").disabled = value || !ready;
    button("data-attach").disabled = value;
    button("data-save").disabled = value || !draft() || !!draft()?.rejected || !!blocked(draft()?.intent);
    text.disabled = value;
    q("[data-preview]").inert = value;
    q("[data-attachment]").inert = value;
  }
  async function persist(updateList = true) {
    const data = JSON.stringify(project);
    if (new Blob([data]).size > 16 * 1024 * 1024)
      throw Error("This revision exceeds the 16 MiB session limit. Export your project or start a new creation.");
    row.revision = await invoke<number>("studio_store", {
      id: row.id,
      title: row.title,
      petId: row.petId,
      revision: row.revision,
      data,
    });
    if (!ended) selected = row.id;
    if (updateList && !ended) await recent().catch(report);
  }
  function attach(uri?: string) {
    attachment = uri;
    q("[data-attachment]").innerHTML = uri
      ? `<img alt="Attached artwork" src="${esc(uri)}"><button data-detach>Remove</button>${uri.startsWith("data:image/png;") && models.has("LAXII") ? '<label class="ws-guide"><input type="checkbox" data-guide> Use once to guide a LAXII concept instead of replacing the artwork. Choose a 64–1024 px RGB or RGBA PNG.</label>' : ""}`
      : "";
  }
  async function submit(again?: Turn) {
    const prompt = again?.text ?? text.value.trim();
    if (!ready || busy || !prompt) return;
    if (again?.guided && !again.conceptReady && !confirm("Use this PNG once more to guide LAXII on this device?"))
      return;
    const id = uid(),
      source = again?.result ?? again?.source ?? project.cursor;
    const turn: Turn = {
      id,
      source,
      text: prompt,
      steps: [],
      note: "Planning…",
      retry: true,
      attachment: again?.attachment,
      guided: again?.guided ?? !!shell.querySelector("[data-guide]:checked"),
      conceptReady: again?.conceptReady,
    };
    if (!again && attachment) {
      turn.attachment = Object.keys(project.images).find((key) => project.images[key] === attachment) || id;
      project.images[turn.attachment] = attachment;
    }
    const control = new AbortController();
    controller = control;
    if (!row.revision) row.title = prompt.slice(0, 72);
    project.turns.push(turn);
    block(true);
    try {
      try {
        await persist();
      } catch (error) {
        project.turns.pop();
        delete project.images[id];
        throw error;
      }
      if (ended) return;
      text.value = "";
      attach();
      log();
      const savedVersion = project.cursor;
      const savedCount = project.versions.length;
      const savedKeys = new Set(Object.keys(project.images));
      try {
        await execute(project, row, turn, control.signal, models, log, () => persist(false));
        if (source < 0 && turn.result !== undefined)
          Object.assign(draft().config, { ...prefs(), ...draft().config });
      } catch (e) {
        turn.note = control.signal.aborted ? "Stopped. Retry when ready." : String(e);
        turn.retry = true;
        for (const task of turn.steps) if (["waiting", "running"].includes(task.state)) task.state = "stopped";
      }
      try {
        await persist();
      } catch (error) {
        project.cursor = savedVersion;
        project.versions.length = savedCount;
        for (const key of Object.keys(project.images)) if (!savedKeys.has(key)) delete project.images[key];
        turn.note = "Could not save this revision. " + String(error);
        turn.result = undefined;
        turn.conceptReady = undefined;
        turn.retry = true;
        throw error;
      }
    } finally {
      controller = undefined;
      if (!ended) {
        block(false);
        log();
        preview();
        text.focus();
      }
    }
  }
  async function stage(s: Snapshot) {
    const old = project.cursor;
    const before = profile(project, row, draft());
    const after = profile(project, row, s);
    const changedArtwork = !!s.imageKey && s.imageKey !== draft().imageKey;
    const intent = specify(
      before,
      after,
      changedArtwork ? "Use the selected artwork" : "Apply manual settings",
      uid(),
      old,
      draft().intent,
    );
    if (changedArtwork)
      intent.requirements.push({
        key: "review",
        label: "Check selected image against the approved design",
        source: intent.turn,
        engine: "LAXII",
        expected: "Identity and appearance",
        state: "NEEDS USER INPUT",
      });
    if (draft().intent) intent.candidateNotes = draft().intent?.candidateNotes;
    await verifyDraft(intent, after, { ...s.config }, {}, true);
    if (blocked(intent)) throw Error("This change conflicts with the current design. Review the requirements.");
    s.intent = intent;
    s.rejected = false;
    project.cursor = project.versions.push(s) - 1;
    block(true);
    try {
      await persist();
    } catch (error) {
      project.versions.pop();
      project.cursor = old;
      throw error;
    } finally {
      block(false);
      preview();
    }
  }
  async function publish() {
    const s = draft();
    if (s.rejected || blocked(s.intent)) throw Error("Correct the outstanding requirements first.");
    const review =
      s.intent?.requirements.filter(
        (r) =>
          r.state === "NEEDS USER INPUT" &&
          (r.key !== "concept" ||
            s.imageKey === s.concept ||
            /(?:concept|portrait|image|repaint|redraw)/i.test(s.intent!.original)),
      ) || [];
    const name = q<HTMLInputElement>("[data-name]").value.trim();
    if (!name) throw Error("Give this companion a name.");
    const old = project.published !== undefined ? project.versions[project.published] : undefined;
    const changes = [...new Set([...Object.keys(old?.config || {}), ...Object.keys(s.config)])]
      .filter((k) => old?.config[k] !== s.config[k])
      .map((k) => k + " · " + (old?.config[k] || "—") + " → " + (s.config[k] || "removed"));
    if (old?.imageKey !== s.imageKey) changes.unshift(s.imageKey ? "Use selected image" : "Use vector artwork");
    if (old && old.name !== name) changes.unshift(old.name + " → " + name);
    if (old && old.personality !== s.personality) changes.unshift("Personality → " + s.personality);
    const dialog = document.createElement("dialog");
    dialog.className = "ws-dialog";
    dialog.innerHTML = `<h2>${row.petId ? "Update" : "Save"} ${esc(name)}?</h2><p>${row.petId ? "Apply the selected revision to this pet. Earlier versions stay in this session." : "Add this draft to My Companions."}</p>${s.config.follow === "yes" ? "<p>Follow uses the pointer position while your desktop pet is visible. Positions are never recorded.</p>" : ""}<pre>${esc(changes.join("\n") || "Identity and artwork")}</pre>
      <form method="dialog">${review.length ? `<label class="ws-confirm"><input data-confirm-design type="checkbox" required> I checked ${esc(review.map((r) => r.label).join(", "))} against my instructions.</label>` : ""}<button formnovalidate>Cancel</button><button class="ws-gold" value="approve">Approve & save</button></form>`;
    shell.append(dialog);
    dialog.onclose = () => {
      dialog.remove();
      if (dialog.returnValue === "approve" && !ended && !busy) void commit().catch(report);
    };
    dialog.showModal();
    async function commit() {
      block(true);
      const publish = structuredClone(project);
      if (s.name !== name) publish.cursor = publish.versions.push({ ...structuredClone(s), name }) - 1;
      const reviewSpec = publish.versions[publish.cursor].intent;
      if (reviewSpec) {
        reviewSpec.reviewed = true;
        for (const r of reviewSpec.requirements) {
          if (r.key === "name") r.expected = name;
          if (r.state === "NEEDS USER INPUT" && review.some((item) => item.key === r.key)) {
            r.state = "COMPLETED";
            r.evidence = "Confirmed by the user during approval.";
          }
        }
      }
      publish.published = publish.cursor;
      try {
        const saved = await invoke<Awaited<ReturnType<typeof readPet>>>("studio_publish", {
          id: row.id,
          title: row.title,
          revision: row.revision,
          data: JSON.stringify(publish),
          draft: profile(publish, row, publish.versions[publish.cursor]),
        });
        row.petId = saved.id;
        row.revision++;
        publish.petRevision = saved.revision;
        project = publish;
        await refresh();
        await recent();
        preview();
        toast(saved.name + " saved to My Companions.");
      } finally {
        block(false);
      }
    }
  }
  async function click(e: Event) {
    const b = (e.target as Element).closest("button");
    if (!b || ended) return;
    const d = b.dataset;
    if ("collapse" in d) {
      localStorage.setItem("bean.compact", shell.classList.toggle("ws-compact") ? "1" : "0");
      return;
    }
    if ("pane" in d) {
      shell.classList.toggle("ws-panel-toggle");
      return;
    }
    if ("stop" in d) {
      controller?.abort();
      return;
    }
    if (busy) return;
    if ("new" in d) return open();
    if (d.open) return open(d.open);
    if ("manage" in d || d.archive) return go("pets");
    if (d.pet) return open(sessions.find((r) => r.petId === d.pet)?.id, d.pet);
    if (page !== "create" || !ready) return;
    if ("send" in d) return submit();
    if ("attach" in d) return q<HTMLInputElement>(".ws-compose input[type=file]").click();
    if ("detach" in d) return attach();
    if (d.example !== undefined) {
      text.value = examples[+d.example];
      text.focus();
      return;
    }
    if (d.edit !== undefined) {
      const t = project.turns[+d.edit];
      text.value = t.text;
      attach(t.attachment ? project.images[t.attachment] : undefined);
      text.focus();
      return;
    }
    if (d.retry !== undefined) return submit(project.turns[+d.retry]);
    if ("save" in d) return publish();
    if ("reject" in d) {
      const old = structuredClone(project);
      rejectDraft(project);
      block(true);
      try {
        await persist();
      } catch (error) {
        project = old;
        throw error;
      } finally {
        block(false);
        log();
        preview();
      }
      text.placeholder = "What should I correct? The saved companion is unchanged.";
      text.focus();
      return;
    }
    if (
      "deleteSession" in d &&
      confirm("Delete this creation session and its revision history? The saved pet will remain.")
    ) {
      await invoke("studio_delete", { id: row.id, revision: row.revision });
      open();
      return;
    }
    if (d.rev !== undefined) {
      project.cursor = +d.rev;
      preview();
      return;
    }
    if ("pause" in d) {
      paused = !paused;
      preview();
      return;
    }
    if ("trigger" in d) return triggerEffect(q(".ws-stage"));
    if ("mesh" in d) {
      showMesh = !showMesh;
      preview();
      return;
    }
    if (!draft()) return;
    const s = structuredClone(draft());
    if ("play" in d) return playSound(s.config.sound, s.config.soundSeconds);
    if ("music" in d) return q<HTMLInputElement>("[data-track]").click();
    if ("mute" in d) return stopSound();
    if ("concept" in d || "vector" in d) {
      s.imageKey = "vector" in d || s.imageKey === s.concept ? undefined : s.concept;
      if (s.imageKey) {
        s.config.pixelWidth = s.config.pixelHeight = "512";
        s.config.frames = "1";
      }
      return stage(s);
    }
    if ("apply" in d) {
      const rules = checkedRules(q<HTMLTextAreaElement>("[data-code]").value);
      for (const k of [...Object.keys(actions), "speed", "soundSeconds"]) delete s.config[k];
      const manual = {
        engine: "Editor" as const,
        task: uid(),
        input: "behavior.json",
        version: project.versions.length + 1,
      };
      s.files = { ...s.files, "behavior.json": manual, "motion.json": manual };
      if (
        s.config.rig === "yes" &&
        (rules.motion !== draft().config.motion || rules.speed !== draft().config.speed)
      )
        s.files["companion.gltf"] = manual;
      if (rules.sound && rules.sound !== "none") s.files["reaction.wav"] = manual;
      else delete s.files["reaction.wav"];
      Object.assign(s.config, rules);
      return stage(s);
    }
    if ("obj" in d) download("companion.obj", new Blob([mesh(s.config)]));
    if ("gltf" in d) download("companion.gltf", new Blob([riggedGltf(s.config)], { type: "model/gltf+json" }));
    if ("wav" in d) download("reaction.wav", makeSound(s.config.sound, s.config.soundSeconds));
    if ("png" in d && s.concept) {
      const bytes = Uint8Array.from(atob(project.images[s.concept].split(",")[1]), (x) => x.charCodeAt(0));
      download("concept.png", new Blob([bytes], { type: "image/png" }));
    }
    if ("export" in d) download("companion-project.zip", await bundle(project));
    if ("json" in d)
      download(
        "companion-project.json",
        new Blob([JSON.stringify(project, null, 2)], { type: "application/json" }),
      );
  }
  shell.onclick = (e) => void click(e).catch(report);
  shell.addEventListener("bean-library-change", () => void recent().catch(report));
  shell.onchange = (e) => {
    const field = e.target as HTMLInputElement;
    if (field.dataset.pref) {
      localStorage.setItem("bean.default." + field.dataset.pref, field.value);
      if (field.dataset.pref === "density") shell.dataset.density = field.value;
    }
    if (field.matches("[data-expression]")) {
      expression = field.value;
      preview();
    }
    if (field.matches("[data-history]")) {
      project.cursor = +field.value;
      preview();
    }
    if (field.files?.[0]) {
      const file = field.files[0];
      field.value = "";
      if (field.matches("[data-track]")) {
        if (!busy && !ended) void playTrack(file).catch(report);
        return;
      }
      void readPicture(file)
        .then((pic) => {
          if (!busy && !ended) attach(pic.uri);
        })
        .catch(report);
    }
  };
  shell
    .querySelectorAll<HTMLSelectElement>("[data-pref]")
    .forEach((s) => (s.value = localStorage.getItem("bean.default." + s.dataset.pref) || s.value));
  if (text) {
    block(true);
    button("data-stop").hidden = true;
    text.onkeydown = (e) => {
      if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        void submit().catch(report);
      }
    };
  }
  async function init() {
    const status = invoke<{ specialists: { id: string; route_available: boolean }[] }>("riishe_request", {
      method: "status",
      params: {},
    }).catch(() => undefined);
    await recent();
    const runtime = await status;
    if (ended) return;
    if (localStorage.getItem("bean.default.routing") !== "rules")
      runtime?.specialists.filter((s) => s.route_available).forEach((s) => models.add(s.id));
    q("[data-runtime]").textContent = models.has("RIISHE") ? "◉  RIISHE · Local" : "◉  Local rules";
    if (["home", "companions"].includes(page)) return library();
    if (!text) return;
    if (selected) {
      const saved = await invoke<Row>("studio_load", { id: selected });
      row = { ...saved, data: undefined };
      project = JSON.parse(saved.data!);
      for (const turn of project.turns)
        if (turn.retry && turn.note === "Planning…") {
          turn.note = "Interrupted. Retry to continue.";
          for (const step of turn.steps) if (["running", "waiting"].includes(step.state)) step.state = "stopped";
        }
    }
    if (editId || row.petId) {
      const pet = await readPet(row.petId || editId);
      if (pet.archived) throw Error("Restore this companion in Pet Manager before editing.");
      if (!project.versions.length || project.petRevision !== pet.revision) {
        row.petId = pet.id;
        row.title = pet.name;
        project.petRevision = pet.revision;
        const key = uid();
        if (pet.image) project.images[key] = pet.image;
        project.cursor = project.versions.push(snapshot(pet, pet.image ? key : undefined)) - 1;
        project.published = project.cursor;
        await persist();
      }
    }
    if (ended) return;
    selected = row.id;
    editId = "";
    if (!row.revision) selected = "";
    ready = true;
    block(false);
    log();
    preview();
  }
  void init().catch((e) => {
    report(e);
    if (text && !ended) {
      busy = false;
      q(".ws-log").textContent = String(e);
    }
  });
  return () => {
    ended = true;
    controller?.abort();
    stopSound();
    observers.forEach((o) => o.disconnect());
  };
}
