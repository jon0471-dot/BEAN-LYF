import { invoke, isTauri } from "@tauri-apps/api/core";
import "./styles.css";

type Page = "home" | "create" | "companions" | "ai-team" | "library" | "settings";

interface Companion {
  id: string;
  name: string;
  appearance: string;
  personality: string;
  purpose: string;
  accent: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  resting: boolean;
  interactionCount: number;
  lastInteractedAt: string | null;
}

interface CompanionDraft {
  name: string;
  appearance: string;
  personality: string;
  purpose: string;
  accent: string;
}

interface LocalStatus {
  appVersion: string;
  dataDirectory: string;
  databaseFile: string;
  companionCount: number;
}

const appRoot = document.querySelector<HTMLDivElement>("#app");
if (!appRoot) throw new Error("BEAN LYF app root is missing");

const isDesktop = isTauri();
const companionSurface = document.body.dataset.surface === "companion" || new URLSearchParams(window.location.search).get("surface") === "companion";
const navItems: Array<{ id: Page; label: string; icon: string }> = [
  { id: "home", label: "Home", icon: "⌂" },
  { id: "create", label: "Create a companion", icon: "✳" },
  { id: "companions", label: "My companions", icon: "◉" },
  { id: "ai-team", label: "AI team", icon: "✧" },
  { id: "library", label: "Library", icon: "▤" },
  { id: "settings", label: "Settings", icon: "⚙" },
];

let currentPage: Page = "home";
let companions: Companion[] = [];
let localStatus: LocalStatus | null = null;
let toastTimer: number | undefined;

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[char] ?? char);
}

function safeAccent(value: string): string {
  return /^#[0-9a-fA-F]{6}$/.test(value) ? value : "#c99b52";
}

function activeCompanion(): Companion | undefined {
  return companions.find((item) => item.isActive) ?? companions[0];
}

function toast(message: string): void {
  let element = document.querySelector<HTMLDivElement>(".toast");
  if (!element) {
    element = document.createElement("div");
    element.className = "toast";
    document.body.append(element);
  }
  element.textContent = message;
  element.classList.add("visible");
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => element?.classList.remove("visible"), 2800);
}

async function refreshData(): Promise<void> {
  if (isDesktop) {
    const [items, status] = await Promise.all([
      invoke<Companion[]>("list_companions"),
      invoke<LocalStatus>("local_status"),
    ]);
    companions = items;
    localStatus = status;
    return;
  }
  try {
    const saved = JSON.parse(localStorage.getItem("bean-lyf-companions") ?? "[]") as Companion[];
    companions = Array.isArray(saved) ? saved.map((item) => ({
      ...item,
      resting: item.resting === true,
      interactionCount: Number.isSafeInteger(item.interactionCount) && item.interactionCount >= 0 ? item.interactionCount : 0,
      lastInteractedAt: typeof item.lastInteractedAt === "string" ? item.lastInteractedAt : null,
    })) : [];
  } catch {
    companions = [];
  }
  localStatus = {
    appVersion: "browser-preview",
    dataDirectory: "Browser preview only",
    databaseFile: "localStorage preview",
    companionCount: companions.length,
  };
}

function avatarMarkup(accent: string, size = "large"): string {
  const color = safeAccent(accent);
  return `<div class="creature-avatar ${size}" style="--creature-accent:${color}" aria-label="Illustrated companion preview">
    <span class="creature-ear ear-left"></span><span class="creature-ear ear-right"></span>
    <span class="creature-body"><span class="creature-eye eye-left"></span><span class="creature-eye eye-right"></span><span class="creature-mouth"></span><span class="creature-belly"></span></span>
    <span class="creature-shadow"></span>
  </div>`;
}

function shellMarkup(): string {
  const active = activeCompanion();
  return `
    <div class="app-shell">
      <aside class="sidebar">
        <div class="brand-lockup"><div class="brand-mark">b.</div><div><div class="brand-name">BEAN <span>LYF</span></div><div class="brand-subtitle">YOUR LITTLE UNIVERSE</div></div></div>
        <div class="sidebar-label">WORKSPACE</div>
        <nav class="nav-list" aria-label="Main navigation">
          ${navItems.map((item) => `<button class="nav-item ${currentPage === item.id ? "active" : ""}" data-page="${item.id}"><span class="nav-icon">${item.icon}</span><span>${item.label}</span>${item.id === "create" ? '<span class="nav-plus">+</span>' : ""}</button>`).join("")}
        </nav>
        <div class="sidebar-bottom">
          <div class="privacy-chip"><span class="privacy-dot"></span><div><strong>Private by default</strong><small>Your companion stays here</small></div></div>
          <div class="sidebar-version">DESKTOP PREVIEW · 0.1.0</div>
        </div>
      </aside>
      <main class="main-area">
        <header class="topbar">
          <div class="breadcrumb"><span>BEAN LYF</span><i>/</i><strong>${navItems.find((item) => item.id === currentPage)?.label ?? "Home"}</strong></div>
          <div class="topbar-right"><span class="local-indicator"><span></span> LOCAL SPACE</span><div class="profile-dot">B</div></div>
        </header>
        <section class="page-content" id="page-content">${pageMarkup(active)}</section>
      </main>
    </div>`;
}

function pageMarkup(active: Companion | undefined): string {
  switch (currentPage) {
    case "create": return createPageMarkup();
    case "companions": return companionsPageMarkup();
    case "ai-team": return aiTeamPageMarkup();
    case "library": return libraryPageMarkup();
    case "settings": return settingsPageMarkup();
    default: return homePageMarkup(active);
  }
}

function homePageMarkup(active: Companion | undefined): string {
  if (!active) {
    return `
      <div class="welcome-row"><div><div class="eyebrow">A NEW KIND OF DESKTOP COMPANION</div><h1>Make room for a little <em>life.</em></h1><p class="lead">Imagine a creature that feels like yours. Give it a name, a personality and a place in your day.</p></div><div class="welcome-orbit"><div class="orbit orbit-one"></div><div class="orbit orbit-two"></div><div class="orbit-creature">${avatarMarkup("#c99b52", "hero")}</div></div></div>
      <div class="empty-create-card"><div class="empty-symbol">✳</div><div><h2>Your story starts with a creature.</h2><p>Create your first companion and give it an identity.</p></div><button class="primary-button" data-go="create">Create your companion <span>→</span></button></div>
      <div class="section-heading"><div><div class="eyebrow">THE BEAN LYF PROMISE</div><h2>A companion, not another app to manage.</h2></div></div>
      <div class="feature-grid"><article class="feature-card"><span>01</span><h3>Made around you</h3><p>Describe the creature you imagine. Shape its identity in your own words.</p></article><article class="feature-card"><span>02</span><h3>Lives on your desktop</h3><p>Keep a small, expressive companion close while you work and create.</p></article><article class="feature-card"><span>03</span><h3>Yours to keep</h3><p>Identity and companion records are saved locally on this device.</p></article></div>`;
  }
  return `
    <div class="welcome-row compact"><div><div class="eyebrow">YOUR LITTLE UNIVERSE</div><h1>Good to see you <em>again.</em></h1><p class="lead">A little company makes the day better.</p></div><div class="welcome-stamp">LYF<br><span>01</span></div></div>
    <div class="companion-hero-card">
      <div class="companion-copy"><div class="eyebrow">YOUR ACTIVE COMPANION</div><div class="companion-name-row"><h2>${escapeHtml(active.name)}</h2><span class="active-pill">${active.resting ? "RESTING" : "AT HOME"}</span></div><p>${escapeHtml(active.personality)}</p><div class="companion-meta"><span>✧ ${escapeHtml(active.purpose)}</span><span>♡ ${active.interactionCount} little hello${active.interactionCount === 1 ? "" : "s"}</span><span>◉ Saved on this device</span></div><div class="hero-actions"><button class="primary-button" data-action="open-companion">Bring ${escapeHtml(active.name)} to desktop <span>↗</span></button><button class="quiet-button" data-page="companions">View identity</button></div></div>
      <div class="hero-art" style="--creature-accent:${safeAccent(active.accent)}">${avatarMarkup(active.accent, "hero")}<div class="hero-art-caption"><span class="online-dot"></span> YOUR COMPANION</div></div>
    </div>
    <div class="dashboard-grid"><article class="dashboard-card"><div class="card-kicker">IDENTITY</div><h3>One of a kind.</h3><p>${escapeHtml(active.appearance)}</p><button class="text-button" data-page="companions">Open companion profile →</button></article><article class="dashboard-card"><div class="card-kicker">AI TEAM</div><h3>Creation is a team effort.</h3><p>RIISHE coordinates your ideas with the BEAN specialist systems.</p><button class="text-button" data-page="ai-team">Explore the team →</button></article><article class="dashboard-card"><div class="card-kicker">YOUR LIBRARY</div><h3>${companions.length} companion ${companions.length === 1 ? "identity" : "identities"}</h3><p>Your saved companions and their portable identity packages.</p><button class="text-button" data-page="library">Open library →</button></article></div>`;
}

function createPageMarkup(): string {
  return `
    <div class="page-intro"><div class="eyebrow">THE FIRST HELLO</div><h1>Imagine your <em>companion.</em></h1><p class="lead">Start with a feeling, a creature or a wild idea. You can shape the details as you go.</p></div>
    <form class="create-layout" id="create-form">
      <div class="form-panel"><div class="form-step"><span>01</span><div><h2>Give them a name</h2><p>What should we call your new friend?</p></div></div><label class="field-label" for="companion-name">COMPANION NAME</label><input id="companion-name" name="name" maxlength="48" required placeholder="e.g. Miso" autocomplete="off" />
      <div class="form-step second"><span>02</span><div><h2>Describe their look</h2><p>Write what you picture. This is your creative brief.</p></div></div><label class="field-label" for="companion-appearance">APPEARANCE NOTES</label><textarea id="companion-appearance" name="appearance" maxlength="1200" required rows="4" placeholder="A tiny cloud fox with soft round ears, warm amber eyes and a tail that glows like a lantern..."></textarea>
      <div class="two-fields"><div><label class="field-label" for="companion-personality">PERSONALITY</label><input id="companion-personality" name="personality" maxlength="500" required placeholder="Curious, gentle, playful" /></div><div><label class="field-label" for="companion-purpose">PURPOSE</label><input id="companion-purpose" name="purpose" maxlength="500" required placeholder="Keep me company while I work" /></div></div>
      <div class="field-label">SIGNATURE COLOUR</div><div class="colour-row"><label class="colour-choice selected"><input type="radio" name="accent" value="#c99b52" checked /><span style="--swatch:#c99b52"></span>Amber</label><label class="colour-choice"><input type="radio" name="accent" value="#7da9a0" /><span style="--swatch:#7da9a0"></span>Sage</label><label class="colour-choice"><input type="radio" name="accent" value="#a58bc7" /><span style="--swatch:#a58bc7"></span>Lavender</label><label class="colour-choice"><input type="radio" name="accent" value="#d98788" /><span style="--swatch:#d98788"></span>Rose</label></div>
      <div class="form-footer"><span>Saved locally on this device.</span><button class="primary-button" type="submit">Save companion identity <span>→</span></button></div></div>
      <aside class="creation-preview"><div class="preview-label">A LITTLE PREVIEW</div><div class="preview-stage" id="creation-avatar">${avatarMarkup("#c99b52", "hero")}</div><div class="preview-caption"><strong id="preview-name">Your new friend</strong><span id="preview-mood">Waiting to meet you</span></div><div class="preview-note">This illustrated starter appearance is a UI preview, not AI-generated artwork.</div></aside>
    </form>`;
}

function companionsPageMarkup(): string {
  if (!companions.length) return `<div class="page-intro"><div class="eyebrow">YOUR CREATURES</div><h1>My <em>companions.</em></h1><p class="lead">Every companion begins with an idea.</p></div><div class="empty-state"><div class="empty-symbol">◉</div><h2>No companions yet</h2><p>Create your first identity to see it here.</p><button class="primary-button" data-go="create">Create a companion →</button></div>`;
  return `<div class="page-intro"><div class="eyebrow">YOUR CREATURES</div><h1>My <em>companions.</em></h1><p class="lead">The identities you have created and saved on this device.</p></div><div class="companion-list">${companions.map((item) => `<article class="companion-list-card"><div class="list-avatar">${avatarMarkup(item.accent, "small")}</div><div class="list-copy"><div class="list-title-row"><h2>${escapeHtml(item.name)}</h2>${item.isActive ? '<span class="active-pill">ACTIVE</span>' : ""}</div><p>${escapeHtml(item.personality)}</p><small>${escapeHtml(item.appearance)}</small></div><div class="list-actions">${item.isActive ? '<span class="current-label">CURRENT COMPANION</span>' : `<button class="secondary-button" data-activate="${item.id}">Make active</button>`}</div></article>`).join("")}</div><button class="secondary-button add-another" data-go="create">+ Create another companion</button>`;
}

function aiTeamPageMarkup(): string {
  const team = [
    ["RIISHE", "Conversation and orchestration", "Understands your idea and coordinates the creation journey.", "✧"],
    ["LAXII", "Creature artwork and image assets", "Creates the visual artwork and portrait assets for your companion.", "◈"],
    ["GIFTZ", "Behaviour and coding", "Builds validated companion behaviour within permission boundaries.", "⌘"],
    ["JAZMII", "Animation and motion", "Creates expressive animation and motion assets.", "〰"],
    ["NIIKI", "VFX and compositing", "Creates visual effects and compositing assets.", "✦"],
    ["GANGZII", "Sound and voice", "Creates speech, sound effects and audio assets.", "♫"],
  ];
  return `<div class="page-intro"><div class="eyebrow">THE CREATIVE TEAM</div><h1>Meet the <em>AI team.</em></h1><p class="lead">Each specialist has a focused role in bringing your companion to life.</p></div><div class="team-grid">${team.map(([name, role, description, icon]) => `<article class="team-card"><div class="team-icon">${icon}</div><div class="team-card-top"><span class="eyebrow">BEAN SPECIALIST</span><span class="team-state">ROLE DEFINED</span></div><h2>${name}</h2><h3>${role}</h3><p>${description}</p></article>`).join("")}</div><div class="honesty-note"><span>✧</span><p>AI-generated artwork, behaviour and audio are only presented as completed when a compatible local model has actually produced and validated the result. This screen does not simulate specialist output.</p></div>`;
}

function libraryPageMarkup(): string {
  return `<div class="page-intro"><div class="eyebrow">YOUR COLLECTION</div><h1>The <em>library.</em></h1><p class="lead">Companion identities and portable packages stay on this device.</p></div><div class="library-card"><div class="library-icon">▤</div><div><h2>Companion identity packages</h2><p>${companions.length} saved identity record(s). A package backup contains companion profiles and their appearance notes.</p></div><button class="secondary-button" data-action="backup">Create backup</button></div><div class="library-footnote">Artwork, animation and audio assets will appear here as real local generation and import pipelines are connected.</div>`;
}

function settingsPageMarkup(): string {
  return `<div class="page-intro"><div class="eyebrow">YOUR SPACE, YOUR RULES</div><h1>Settings & <em>privacy.</em></h1><p class="lead">Your companion identity database lives in your local application data folder.</p></div><div class="settings-grid"><article class="settings-card"><div class="card-kicker">LOCAL STORAGE</div><h2>On this device</h2><dl><dt>App version</dt><dd>${escapeHtml(localStatus?.appVersion ?? "—")}</dd><dt>Database</dt><dd>${escapeHtml(localStatus?.databaseFile ?? "—")}</dd><dt>Local data folder</dt><dd>${escapeHtml(localStatus?.dataDirectory ?? "—")}</dd><dt>Saved companions</dt><dd>${localStatus?.companionCount ?? companions.length}</dd></dl></article><article class="settings-card"><div class="card-kicker">PRIVACY</div><h2>Private by default</h2><p>There is no account requirement and this desktop shell does not start a network listener. Local AI components are connected through a separate integration boundary.</p><span class="status-line"><span class="privacy-dot"></span> Local application data</span></article><article class="settings-card"><div class="card-kicker">BACKUPS</div><h2>Keep a copy</h2><p>Export a portable JSON package of your companion identities.</p><button class="secondary-button" data-action="backup">Create companion backup</button></article></div>`;
}

function bindShellEvents(): void {
  appRoot?.querySelectorAll<HTMLElement>("[data-page]").forEach((element) => {
    element.addEventListener("click", () => {
      const page = element.dataset.page as Page | undefined;
      if (page) navigate(page);
    });
  });
  appRoot?.querySelectorAll<HTMLElement>("[data-go]").forEach((element) => {
    element.addEventListener("click", () => navigate(element.dataset.go as Page));
  });
  appRoot?.querySelector<HTMLElement>("[data-action='open-companion']")?.addEventListener("click", openCompanion);
  appRoot?.querySelectorAll<HTMLButtonElement>("[data-activate]").forEach((button) => {
    button.addEventListener("click", async () => {
      const id = button.dataset.activate;
      if (!id) return;
      try {
        if (isDesktop) await invoke("set_active_companion", { id });
        else companions = companions.map((item) => ({ ...item, isActive: item.id === id }));
        if (!isDesktop) localStorage.setItem("bean-lyf-companions", JSON.stringify(companions));
        await refreshData();
        renderShell();
        toast("Active companion updated.");
      } catch (error) {
        toast(`Could not update companion: ${String(error)}`);
      }
    });
  });
  appRoot?.querySelectorAll<HTMLElement>("[data-action='backup']").forEach((button) => {
    button.addEventListener("click", async () => {
      try {
        if (isDesktop) {
          const path = await invoke<string>("create_companion_backup");
          toast(`Backup saved: ${path}`);
        } else {
          const json = JSON.stringify({ format: "bean-lyf-companions", version: 1, companions }, null, 2);
          const url = URL.createObjectURL(new Blob([json], { type: "application/json" }));
          const link = document.createElement("a");
          link.href = url;
          link.download = "bean-lyf-companions.json";
          link.click();
          URL.revokeObjectURL(url);
          toast("Companion backup downloaded.");
        }
      } catch (error) {
        toast(`Backup failed: ${String(error)}`);
      }
    });
  });
  bindCreateForm();
}

function bindCreateForm(): void {
  const form = appRoot?.querySelector<HTMLFormElement>("#create-form");
  if (!form) return;
  const nameInput = form.elements.namedItem("name") as HTMLInputElement;
  const previewName = appRoot?.querySelector<HTMLElement>("#preview-name");
  nameInput.addEventListener("input", () => {
    if (previewName) previewName.textContent = nameInput.value.trim() || "Your new friend";
  });
  form.querySelectorAll<HTMLInputElement>("input[name='accent']").forEach((input) => {
    input.addEventListener("change", () => {
      form.querySelectorAll(".colour-choice").forEach((choice) => choice.classList.remove("selected"));
      input.closest(".colour-choice")?.classList.add("selected");
      const stage = appRoot?.querySelector<HTMLElement>("#creation-avatar");
      if (stage) stage.innerHTML = avatarMarkup(input.value, "hero");
    });
  });
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const values = new FormData(form);
    const draft: CompanionDraft = {
      name: String(values.get("name") ?? ""),
      appearance: String(values.get("appearance") ?? ""),
      personality: String(values.get("personality") ?? ""),
      purpose: String(values.get("purpose") ?? ""),
      accent: String(values.get("accent") ?? "#c99b52"),
    };
    const submit = form.querySelector<HTMLButtonElement>("button[type='submit']");
    if (submit) submit.disabled = true;
    try {
      if (isDesktop) {
        await invoke<Companion>("save_companion", { draft });
      } else {
        const now = new Date().toISOString();
        const next: Companion = { ...draft, id: crypto.randomUUID(), isActive: companions.length === 0, createdAt: now, updatedAt: now, resting: false, interactionCount: 0, lastInteractedAt: null };
        companions = [next, ...companions.map((item) => ({ ...item, isActive: false }))];
        localStorage.setItem("bean-lyf-companions", JSON.stringify(companions));
      }
      await refreshData();
      currentPage = "companions";
      renderShell();
      toast("Companion identity saved on this device.");
    } catch (error) {
      toast(`Could not save companion: ${String(error)}`);
      if (submit) submit.disabled = false;
    }
  });
}

async function openCompanion(): Promise<void> {
  if (!isDesktop) {
    toast("The floating desktop window is available in the installed app.");
    return;
  }
  try {
    await invoke("open_companion_window");
    toast("Your companion is on the desktop.");
  } catch (error) {
    toast(`Could not open companion: ${String(error)}`);
  }
}

function navigate(page: Page): void {
  currentPage = page;
  renderShell();
}

function renderShell(): void {
  if (!appRoot) return;
  appRoot.innerHTML = shellMarkup();
  bindShellEvents();
}

function companionWindowMarkup(active: Companion | undefined): string {
  if (!active) return `<div class="companion-window empty-companion"><div class="companion-window-top"><span>BEAN LYF</span><button data-close aria-label="Close">×</button></div><div class="empty-symbol">✳</div><h2>Your companion is waiting.</h2><button class="companion-pill" data-open-main>Create a companion</button></div>`;
  return `<div class="companion-window" data-companion-id="${escapeHtml(active.id)}" data-resting="${active.resting ? "true" : "false"}" data-interaction-count="${active.interactionCount}" style="--creature-accent:${safeAccent(active.accent)}"><div class="companion-window-top" data-tauri-drag-region><span>BEAN <b>LYF</b></span><div class="window-controls"><button data-open-main title="Open BEAN LYF">↗</button><button data-close title="Close companion">×</button></div></div><div class="companion-bubble" id="companion-bubble">RIISHE replies will appear here after a completed chat turn.</div><button class="floating-creature-button" id="floating-creature" aria-label="Pet ${escapeHtml(active.name)}">${avatarMarkup(active.accent, "floating")}</button><div class="companion-window-name">${escapeHtml(active.name)}</div><div class="companion-window-caption">${escapeHtml(active.personality)}</div><div class="companion-window-actions"><button class="companion-pill" data-pet>♡ Say hello</button><button class="companion-icon-button" data-open-main title="Open BEAN LYF">✧</button></div></div>`;
}

async function renderCompanionWindow(): Promise<void> {
  await refreshData();
  const active = activeCompanion();
  if (!appRoot) return;
  appRoot.innerHTML = companionWindowMarkup(active);
  appRoot.querySelectorAll<HTMLElement>("[data-close]").forEach((button) => {
    button.addEventListener("click", async () => {
      if (isDesktop) await invoke("close_companion_window");
    });
  });
  appRoot.querySelectorAll<HTMLElement>("[data-open-main]").forEach((button) => {
    button.addEventListener("click", async () => {
      if (isDesktop) await invoke("open_main_window");
    });
  });
  const bubble = appRoot.querySelector<HTMLElement>("#companion-bubble");
  const creature = appRoot.querySelector<HTMLElement>("#floating-creature");
  const hello = () => {
    if (bubble) bubble.textContent = "Interaction received. Open BEAN LYF to talk with RIISHE.";
    creature?.classList.remove("bounce");
    void creature?.offsetWidth;
    creature?.classList.add("bounce");
  };
  appRoot.querySelector("[data-pet]")?.addEventListener("click", hello);
  creature?.addEventListener("click", hello);
  if (active) {
    document.title = `${active.name} · BEAN LYF`;
  }
}

async function start(): Promise<void> {
  if (companionSurface) {
    await renderCompanionWindow();
    return;
  }
  try {
    await refreshData();
  } catch (error) {
    toast(`Local data could not be loaded: ${String(error)}`);
  }
  renderShell();
}

void start();
