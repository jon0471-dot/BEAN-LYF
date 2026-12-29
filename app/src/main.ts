import { invoke, isTauri } from "@tauri-apps/api/core";
import { downloadJsonFile } from "./browser-download";
import "./styles.css";
import "./native-tools.css";
import { bindProjects, projectsMarkup } from "./projects";
import { bindDesktop, bindHardware, bindKnowledge, bindRecovery, desktopPageMarkup, hardwareMarkup, knowledgeMarkup, recoveryMarkup } from "./native-tools";
import { bindCompanionControls } from "./companion-controls";
import { mountManager, readPet, type Destination } from "./pet-manager";
import { followDesktop, initPetDesktop } from "./pet-desktop";
import { bindPetToolbar } from "./pet-toolbar";
import { workspaceFrame, mountWorkspace } from "./workspace";
import { installEffects } from "./studio-effects";
import { petArt } from "./pet-art";
import type { PetProfile } from "./pet-types";
import { analyzePersonality } from "./behavior";
import { createLatestElementRequestGuard } from "./latest-element-request";
import * as portraitReview from "./portrait-review";
import { normalizeBrowserCompanionRuntimeState } from "./browser-companion-state";
import { applyLocalFriendVisit, applyLocalHomeTheme, applyLocalPetAction, applyLocalRoutine, readBrowserJsonArray, readBrowserPetLifeSnapshot, saveBrowserPetLifeSnapshots, type PetLifeSnapshot } from "./pet-life";
import { bindCreatorStudio, bindMyCharacters, creatorStudioPageMarkup, myCharactersPageMarkup, prepareCreatorEdit } from "./creator-studio";
import { bindCreatorGallery, creatorGalleryPageMarkup } from "./creator-gallery";
import { mountWorkflowPanels } from "./workflow-panels";

// Public assets are served unchanged by Vite and remain compatible with the classic-script UI harness.
const beanLyfDarkLogo = "/branding/bean-lyf-logo-dark.png";
const beanLyfLightLogo = "/branding/bean-lyf-logo-light.png";
const beanLyfAppIcon = "/branding/bean-lyf-app-icon.png";

type Page = "home" | "riishe" | "desktop" | "create" | "creator-studio" | "my-characters" | "gallery" | "companions" | "pet-life" | "pet-home" | "collection" | "ai-team" | "library" | "settings" | "pets";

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

interface FreeCreature {
  presetId: string; name: string; appearance: string; personality: string; purpose: string;
  description: string; preferredInteraction: string; accent: string;
  companionId: string | null; favorite: boolean; isActive: boolean;
}

interface ArtworkState { pending: Array<{assetId: string; status: string}>; currentAssetId: string | null;
  revision: number; canRollback: boolean; }
interface ArtworkPreview { assetId: string; dataUri: string; width: number; height: number;
  prompt: string; generatedUnix: number; }

interface LocalStatus {
  appVersion: string;
  dataDirectory: string;
  databaseFile: string;
  companionCount: number;
  companionAlwaysOnTop?: boolean;
}

const appRoot = document.querySelector<HTMLDivElement>("#app");
if (!appRoot) throw new Error("BEAN LYF app root is missing");

const isDesktop = isTauri();
const companionSurface = document.body.dataset.surface === "companion" || new URLSearchParams(window.location.search).get("surface") === "companion";
const navItems: Array<{ id: Page; label: string; icon: string }> = [
  { id: "home", label: "Home", icon: "⌂" },
  { id: "create", label: "Create a companion", icon: "✳" },
  { id: "creator-studio", label: "Create Studio", icon: "✧" },
  { id: "my-characters", label: "My Characters", icon: "◈" },
  { id: "gallery", label: "Gallery", icon: "▧" },
  { id: "riishe", label: "RIISHE 0611", icon: "✧" },
  { id: "desktop", label: "Desktop actions", icon: "⌘" },
  { id: "companions", label: "My companions", icon: "◉" },
  { id: "pet-life", label: "Pet Life", icon: "♡" },
  { id: "pet-home", label: "Pet Home", icon: "⌂" },
  { id: "collection", label: "Free creatures", icon: "✦" },
  { id: "ai-team", label: "AI team", icon: "✧" },
  { id: "library", label: "Library", icon: "▤" },
  { id: "settings", label: "Settings", icon: "⚙" },
];

const hasStudio = isDesktop && typeof mountManager === "function";
const workspaceEnabled = hasStudio && !/Android/i.test(navigator.userAgent) && typeof mountWorkspace === "function";
let closeWorkspace: (()=>void) | undefined;
if (hasStudio && !/Android/i.test(navigator.userAgent)) navItems.splice(1,0,{id:"pets",label:"Pet Manager",icon:"✿"});
let destination: Destination = "manager";
let unmountManager: (()=>void)|undefined;
let studioPet: PetProfile | undefined;
const mobilePrimaryNav: Array<{ id: Page; label: string; icon: string }> = [
  { id: "home", label: "Home", icon: "⌂" },
  { id: "create", label: "Create", icon: "✳" },
  { id: "companions", label: "Pets", icon: "◉" },
  { id: "pet-life", label: "Pet Life", icon: "♡" },
];

let currentPage: Page = "home";
let reviewCompanionId = "";
let reviewRequest = 0;
let companions: Companion[] = [];
let browserCompanionStoreHealthy = true;
let localStatus: LocalStatus | null = null;
let toastTimer: number | undefined;
let freeCreatures: FreeCreature[] = [];
let petLifeSnapshot: PetLifeSnapshot | null = null;
let petLifeCompanionId = "";
let selectedPreset = "beryl";

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[char] ?? char);
}

function safeAccent(value: string): string {
  return /^#[0-9a-fA-F]{6}$/.test(value) ? value : "#c99b52";
}

function activeCompanion(): Companion | undefined {
  return companions.find((item) => item.isActive) ?? (hasStudio ? undefined : companions[0]);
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

function assertBrowserCompanionStoreHealthy(): void {
  if (!browserCompanionStoreHealthy) {
    throw new Error("Saved companion data is unreadable; changes are blocked to protect the original browser data.");
  }
}

function isBrowserCompanionRecord(value: unknown): value is Companion {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const item = value as Record<string, unknown>;
  const boundedString = (field: unknown, maximum: number): field is string =>
    typeof field === "string" && field.trim().length > 0 && field.length <= maximum;

  return boundedString(item.id, 128)
    && boundedString(item.name, 80)
    && boundedString(item.appearance, 1200)
    && boundedString(item.personality, 500)
    && boundedString(item.purpose, 500)
    && typeof item.accent === "string" && /^#[0-9a-fA-F]{6}$/.test(item.accent)
    && typeof item.isActive === "boolean"
    && boundedString(item.createdAt, 80)
    && boundedString(item.updatedAt, 80)
    && normalizeBrowserCompanionRuntimeState(item) !== null;
}

function saveBrowserCompanions(next: Companion[]): void {
  assertBrowserCompanionStoreHealthy();
  saveBrowserPetLifeSnapshots(localStorage, [], [
    { key: "bean-lyf-companions", value: JSON.stringify(next) },
  ]);
  companions = next;
}

async function refreshData(): Promise<void> {
  if (isDesktop) {
    const [items, status] = await Promise.all([
      invoke<Companion[]>("list_companions"),
      invoke<LocalStatus>("local_status"),
    ]);
    companions = items;
    localStatus = status;
    const pet=items.find(item=>item.isActive);
    studioPet=hasStudio && pet ? await readPet(pet.id).catch(()=>undefined) : undefined;
    return;
  }
  try {
    const saved = readBrowserJsonArray(localStorage, "bean-lyf-companions", isBrowserCompanionRecord);
    const ids = new Set<string>();
    for (const item of saved) {
      if (ids.has(item.id)) {
        throw new Error("Saved browser companion data contains duplicate IDs; the original record was preserved");
      }
      ids.add(item.id);
    }
    companions = saved.map((item) => ({
      ...item,
      ...normalizeBrowserCompanionRuntimeState(item)!,
    }));
    browserCompanionStoreHealthy = true;
  } catch (error) {
    // Never turn corrupt data into an empty list: that could overwrite the user's only copy.
    browserCompanionStoreHealthy = false;
    toast("Saved browser companion data could not be read. The original data was preserved; editing is disabled. " + String(error));
  }
  localStatus = {
    appVersion: "browser-preview",
    dataDirectory: "Browser preview only",
    databaseFile: "localStorage preview",
    companionCount: companions.length,
  };
}

const builtInIds = new Set(["beryl", "kumo", "pip", "lumi", "moss", "nova", "nori", "taffy", "cinder", "puddle", "pebble", "orbit", "fable", "coral"]);
function builtInImage(presetId: string, name: string): string {
  return builtInIds.has(presetId) ? '<img src="/creatures/' + presetId + '.svg" alt="Original 2D illustration of ' + escapeHtml(name) + '" draggable="false" />' : "";
}
function avatarMarkup(accent: string, size = "large", id = "", name = "companion"): string {
  if (studioPet?.id===id && (studioPet.config.species || studioPet.image)) {
    if(size==="floating" && (studioPet.image || studioPet.config.runtimeFormat==="3d" || studioPet.config.rig==="yes"))return "";
    return petArt(studioPet,activeCompanion()?.resting?"sleeping":"idle");
  }
  const presetId = freeCreatures.find((item) => item.companionId === id)?.presetId ??
    (studioPet?.id === id ? studioPet.config.preset : "") ?? "";
  if (builtInIds.has(presetId)) return '<div class="creature-avatar ' + size + ' built-in-art" aria-label="' + escapeHtml(name) + ' illustration">' + builtInImage(presetId, name) + '</div>';
  const color = safeAccent(accent);
  return `<div class="creature-avatar ${size}" style="--creature-accent:${color}" aria-label="Illustrated companion preview">
    <span class="creature-ear ear-left"></span><span class="creature-ear ear-right"></span>
    <span class="creature-body"><span class="creature-eye eye-left"></span><span class="creature-eye eye-right"></span><span class="creature-mouth"></span><span class="creature-belly"></span></span>
    <span class="creature-shadow"></span>
  </div>`;
}

function shellMarkup(): string {
  const active = activeCompanion();
  const mobileMoreItems = navItems.filter((item) => !mobilePrimaryNav.some((primary) => primary.id === item.id));
  const mobileMoreActive = mobileMoreItems.some((item) => item.id === currentPage);
  return `
    <div class="app-shell">
      <aside class="sidebar">
        <div class="brand-lockup"><picture><source srcset="${beanLyfLightLogo}" media="(prefers-color-scheme: light)" /><img class="brand-logo-image" src="${beanLyfDarkLogo}" alt="BEAN LYF — Your little universe" /></picture></div>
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
          <div class="topbar-right"><span class="local-indicator"><span></span> LOCAL SPACE</span><div class="profile-dot"><img src="${beanLyfAppIcon}" alt="BEAN LYF" /></div></div>
        </header>
        <section class="page-content" id="page-content">${pageMarkup(active)}</section>
      </main>
      <nav class="mobile-nav" aria-label="Mobile navigation">
        ${mobilePrimaryNav.map((item) => `<button type="button" class="mobile-nav-item ${currentPage === item.id ? "active" : ""}" data-page="${item.id}" aria-current="${currentPage === item.id ? "page" : "false"}"><span class="nav-icon">${item.icon}</span><span>${item.label}</span></button>`).join("")}
        <details class="mobile-more ${mobileMoreActive ? "active" : ""}">
          <summary aria-label="More pages" title="More pages" aria-controls="mobile-more-panel" aria-expanded="false"><span class="nav-icon">⋯</span><span>More</span></summary>
          <div class="mobile-more-panel" id="mobile-more-panel">
            <div class="mobile-more-heading">MORE WORKSPACE</div>
            ${mobileMoreItems.map((item) => `<button type="button" class="mobile-nav-item ${currentPage === item.id ? "active" : ""}" data-page="${item.id}" aria-current="${currentPage === item.id ? "page" : "false"}"><span class="nav-icon">${item.icon}</span><span>${item.label}</span></button>`).join("")}
          </div>
        </details>
      </nav>
    </div>`;
}

function pageMarkup(active: Companion | undefined): string {
  const studio = hasStudio ? '<button class="pm-link" data-pet-go="create">＋ Create Pet Studio</button><button class="pm-link" data-pet-go="manager">Pet Manager</button>' : "";
  switch (currentPage) {
    case "pets": return '<div id="pet-manager"></div>';
    case "create": return studio + createPageMarkup();
    case "creator-studio": return creatorStudioPageMarkup();
    case "my-characters": return myCharactersPageMarkup();
    case "gallery": return creatorGalleryPageMarkup();
    case "riishe": return chatPageMarkup();
    case "desktop": return desktopPageMarkup() + projectsMarkup();
    case "companions": return studio + companionsPageMarkup() + freeCollectionPageMarkup();
    case "pet-life": return petLifePageMarkup();
    case "pet-home": return petHomePageMarkup();
    case "collection": return freeCollectionPageMarkup();
    case "ai-team": return aiTeamPageMarkup();
    case "library": return libraryPageMarkup();
    case "settings": return (hasStudio && /Windows/i.test(navigator.userAgent) ? '<button class="pm-link" data-pet-go="desktop">Desktop pet preferences</button>' : "") + settingsPageMarkup();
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
    <div class="welcome-row compact"><div><div class="eyebrow">YOUR LITTLE UNIVERSE</div><h1>Good to see you <em>again.</em></h1><p class="lead">A little company makes the day better.</p></div></div>
    <div class="companion-hero-card">
      <div class="companion-copy"><div class="eyebrow">YOUR ACTIVE COMPANION</div><div class="companion-name-row"><h2>${escapeHtml(active.name)}</h2><span class="active-pill">${active.resting ? "RESTING" : "AT HOME"}</span></div><p>${escapeHtml(active.personality)}</p><div class="companion-meta"><span>✧ ${escapeHtml(active.purpose)}</span><span>♡ ${active.interactionCount} little hello${active.interactionCount === 1 ? "" : "s"}</span><span>◉ Saved on this device</span></div><div class="hero-actions"><button class="primary-button" data-action="open-companion">Bring ${escapeHtml(active.name)} to desktop <span>↗</span></button><button class="quiet-button" data-page="companions">View identity</button></div></div>
      <div class="hero-art" style="--creature-accent:${safeAccent(active.accent)}"><div data-portrait="${escapeHtml(active.id)}">${avatarMarkup(active.accent, "hero", active.id, active.name)}</div><div class="hero-art-caption"><span class="online-dot"></span> YOUR COMPANION</div></div>
    </div>
    <div class="dashboard-grid"><article class="dashboard-card"><div class="card-kicker">IDENTITY</div><h3>One of a kind.</h3><p>${escapeHtml(active.appearance)}</p><button class="text-button" data-page="companions">Open companion profile →</button></article><article class="dashboard-card"><div class="card-kicker">AI TEAM</div><h3>Creation is a team effort.</h3><p>RIISHE coordinates your ideas with the BEAN specialist systems.</p><button class="text-button" data-page="ai-team">Explore the team →</button></article><article class="dashboard-card"><div class="card-kicker">YOUR LIBRARY</div><h3>${companions.length} companion ${companions.length === 1 ? "identity" : "identities"}</h3><p>Your saved companions and their portable identity packages.</p><button class="text-button" data-page="library">Open library →</button></article></div>`;
}

function createPageMarkup(): string {
  return `
    <div class="page-intro"><div class="eyebrow">THE FIRST HELLO</div><h1>Imagine your <em>companion.</em></h1><p class="lead">Start with a feeling, a creature or a wild idea. You can shape the details as you go.</p></div>
    <section class="creation-path"><div><span class="eyebrow">CREATE WITH RIISHE</span><h2>Start with your idea, not a form.</h2><p>Talk through the details, review RIISHE’s proposed identity, then choose whether to save it. A local model is required; nothing is saved automatically.</p></div><button class="primary-button" type="button" id="create-with-riishe">Start a conversation →</button></section>
    <p class="manual-label">OR CREATE MANUALLY · THE ORIGINAL IDENTITY FORM</p>
    <form class="create-layout" id="create-form">
      <div class="form-panel"><div class="form-step"><span>01</span><div><h2>Give them a name</h2><p>What should we call your new friend?</p></div></div><label class="field-label" for="companion-name">COMPANION NAME</label><input id="companion-name" name="name" maxlength="48" required placeholder="e.g. Miso" autocomplete="off" />
      <div class="form-step second"><span>02</span><div><h2>Describe their look</h2><p>Write what you picture. This is your creative brief.</p></div></div><label class="field-label" for="companion-appearance">APPEARANCE NOTES</label><textarea id="companion-appearance" name="appearance" maxlength="1200" required rows="4" placeholder="A tiny cloud fox with soft round ears, warm amber eyes and a tail that glows like a lantern..."></textarea>
      <div class="two-fields"><div><label class="field-label" for="companion-personality">PERSONALITY</label><input id="companion-personality" name="personality" maxlength="500" required placeholder="Curious, gentle, playful" /><p class="personality-feedback" id="personality-feedback" role="status">Their personality will shape their little habits and reactions.</p></div><div><label class="field-label" for="companion-purpose">PURPOSE</label><input id="companion-purpose" name="purpose" maxlength="500" required placeholder="Keep me company while I work" /></div></div>
      <div class="field-label">SIGNATURE COLOUR</div><div class="colour-row"><label class="colour-choice selected"><input type="radio" name="accent" value="#c99b52" checked /><span style="--swatch:#c99b52"></span>Amber</label><label class="colour-choice"><input type="radio" name="accent" value="#7da9a0" /><span style="--swatch:#7da9a0"></span>Sage</label><label class="colour-choice"><input type="radio" name="accent" value="#a58bc7" /><span style="--swatch:#a58bc7"></span>Lavender</label><label class="colour-choice"><input type="radio" name="accent" value="#d98788" /><span style="--swatch:#d98788"></span>Rose</label></div>
      <div class="form-footer"><span>Saved locally on this device.</span><button class="primary-button" type="submit">Save companion identity <span>→</span></button></div></div>
      <aside class="creation-preview"><div class="preview-label">A LITTLE PREVIEW</div><div class="preview-stage" id="creation-avatar">${avatarMarkup("#c99b52", "hero")}</div><div class="preview-caption"><strong id="preview-name">Your new friend</strong><span id="preview-mood">Waiting to meet you</span></div><div class="preview-note">This illustrated starter appearance is a UI preview, not AI-generated artwork.</div></aside>
    </form>`;
}

function companionsPageMarkup(): string {
  if (!companions.length) return `<div class="page-intro"><div class="eyebrow">YOUR CREATURES</div><h1>My <em>companions.</em></h1><p class="lead">Every companion begins with an idea.</p></div><div class="empty-state"><div class="empty-symbol">◉</div><h2>No companions yet</h2><p>Create your first identity to see it here.</p><button class="primary-button" data-go="create">Create a companion →</button></div>`;
  return `<div class="page-intro"><div class="eyebrow">YOUR CREATURES</div><h1>My <em>companions.</em></h1><p class="lead">The identities you have created and saved on this device.</p></div><div class="companion-list">${companions.map((item) => `<article class="companion-list-card"><div class="list-avatar" data-portrait="${escapeHtml(item.id)}">${avatarMarkup(item.accent, "small", item.id, item.name)}</div><div class="list-copy"><div class="list-title-row"><h2>${escapeHtml(item.name)}</h2>${item.isActive ? '<span class="active-pill">ACTIVE</span>' : ""}</div><p>${escapeHtml(item.personality)}</p><small>${escapeHtml(item.appearance)}</small></div><div class="list-actions"><button class="secondary-button" data-review="${escapeHtml(item.id)}" type="button" aria-label="Review artwork for ${escapeHtml(item.name)}">Review artwork</button>${item.isActive ? '<span class="current-label">CURRENT COMPANION</span>' : `<button class="secondary-button" data-activate="${item.id}">Make active</button>`}</div></article>`).join("")}</div><section id="artwork-review" class="artwork-review" aria-label="Companion artwork review" aria-live="polite"></section><button class="secondary-button add-another" data-go="create">+ Create another companion</button>`;
}



function petLifePageMarkup(): string {
  const active = activeCompanion();
  if (!active) {
    return `<div class="page-intro"><div class="eyebrow">A LIVING LITTLE WORLD</div><h1>Pet <em>Life.</em></h1><p class="lead">Create a companion first, then build its daily life together.</p><button class="primary-button" data-go="create">Create your first pet →</button></div>`;
  }
  if (!petLifeSnapshot || petLifeCompanionId !== active.id) {
    return `<div class="page-intro"><div class="eyebrow">A LIVING LITTLE WORLD</div><h1>${escapeHtml(active.name)}'s <em>little life.</em></h1><p class="lead">Loading your companion's local life profile…</p></div>`;
  }
  const life = petLifeSnapshot;
  const need = (label: string, value: number, key: string) =>
    `<div class="pet-need"><div><span>${label}</span><strong>${Math.round(value)}%</strong></div><div class="pet-need-track"><span class="pet-need-fill ${key}" style="width:${Math.max(0, Math.min(100, value))}%"></span></div></div>`;
  const accessoryLabels: Record<string, string> = {
    cap: "Cap", glasses: "Glasses", scarf: "Scarf", bow: "Bow", crown: "Crown", backpack: "Backpack",
  };
  const accessories = life.unlockedItems.map((item) =>
    `<button class="pet-chip ${life.equippedItems.includes(item) ? "selected" : ""}" type="button" data-life-action="${life.equippedItems.includes(item) ? "unequip" : "equip"}" data-life-item="${escapeHtml(item)}">${life.equippedItems.includes(item) ? "✓ " : "+ "}${escapeHtml(accessoryLabels[item] ?? item)}</button>`
  ).join("");
  const friendOptions = companions.filter((item) => item.id !== active.id)
    .map((item) => `<option value="${escapeHtml(item.id)}">${escapeHtml(item.name)}</option>`).join("");
  const friends = life.friends.length
    ? life.friends.map((friend) => `<span class="pet-friend-chip">♡ ${escapeHtml(friend.name)} · ${friend.affinity}% friendship</span>`).join("")
    : '<p class="pet-muted">Your pet has not made any friends yet.</p>';
  const diary = life.diary.slice(0, 5).map((entry) =>
    `<article class="pet-journal-entry"><strong>${escapeHtml(entry.title)}</strong><p>${escapeHtml(entry.detail)}</p><small>${escapeHtml(new Date(entry.createdAt).toLocaleString())}</small></article>`
  ).join("") || '<p class="pet-muted">Your shared story starts with the first little moment.</p>';
  const memories = life.memories.slice(0, 6).map((memory) =>
    `<li>${escapeHtml(memory.text)}</li>`
  ).join("") || "<li>There are no saved memories yet.</li>";
  const themes = ["cozy", "meadow", "moonlit", "sunny", "rainy"].map((theme) =>
    `<button class="pet-chip ${life.homeTheme === theme ? "selected" : ""}" type="button" data-home-theme="${theme}">${theme[0].toUpperCase() + theme.slice(1)}</button>`
  ).join("");
  const xpProgress = life.level >= 50 ? 100 : Math.round((life.experience / (life.level * 100)) * 100);
  const routineLabel = life.routinePhase || "Little adventures";
  return `
    <div class="page-intro pet-life-intro"><div class="eyebrow">YOUR PET'S WORLD</div><h1>${escapeHtml(active.name)}'s <em>little life.</em></h1><p class="lead">Care for them, play together, build memories and watch their personality shine.</p></div>
    <section class="pet-life-hero" data-home-theme-current="${escapeHtml(life.homeTheme)}">
      <div><span class="eyebrow">RIGHT NOW</span><h2>${escapeHtml(active.name)}</h2><p class="pet-mood-line">Feeling <strong>${escapeHtml(life.mood)}</strong> · ${escapeHtml(life.currentActivity)}</p><p class="pet-muted">${escapeHtml(active.personality)}</p></div>
      <div class="pet-level"><strong>LV ${life.level}</strong><span>${life.bond}% bond</span><div class="pet-need-track"><span class="pet-need-fill xp" style="width:${xpProgress}%"></span></div><small>${life.level >= 50 ? "MAX LEVEL · 50" : `${life.experience} / ${life.level * 100} XP`}</small></div>
    </section>
    <section class="pet-life-section"><div class="section-heading"><div><div class="eyebrow">HOW THEY FEEL</div><h2>Little needs</h2></div><span class="pet-muted">Gentle care, never punishment</span></div>
      <div class="pet-needs-grid">${need("Fullness", life.needs.hunger, "hunger")}${need("Energy", life.needs.energy, "energy")}${need("Fun", life.needs.fun, "fun")}${need("Freshness", life.needs.cleanliness, "clean")}</div>
    </section>
    <section class="pet-life-section"><div class="section-heading"><div><div class="eyebrow">SPEND TIME TOGETHER</div><h2>Activities</h2></div><span class="pet-muted">${life.totalInteractions} shared moments</span></div>
      <div class="pet-action-grid">
        <button type="button" data-life-action="pet"><span>♡</span><strong>Give a cuddle</strong><small>Affection and bonding</small></button>
        <button type="button" data-life-action="feed"><span>✿</span><strong>Give a snack</strong><small>Refill fullness</small></button>
        <button type="button" data-life-action="play"><span>⚽</span><strong>Play together</strong><small>Fun and friendship</small></button>
        <button type="button" data-life-action="${active.resting ? "wake" : "nap"}"><span>${active.resting ? "☀" : "☾"}</span><strong>${active.resting ? "Wake up" : "Take a nap"}</strong><small>${active.resting ? "Start the day together" : "Restore energy"}</small></button>
        <button type="button" data-life-action="clean"><span>✧</span><strong>Freshen up</strong><small>Restore freshness</small></button>
        <button type="button" data-life-action="train"><span>★</span><strong>Learn a trick</strong><small>Earn experience</small></button>
        <button type="button" data-life-action="celebrate"><span>🎉</span><strong>Celebrate</strong><small>Share a little joy</small></button>
      </div>
    </section>
    <div class="pet-life-two-column">
      <section class="pet-life-panel"><div class="eyebrow">DAILY RHYTHM</div><h2>${routineLabel}</h2><p class="pet-muted">A gentle routine that follows your pet's own pace.</p>
        <form id="pet-routine-form" class="pet-routine-form">
          <label>Wake-up <select name="wakeHour">${Array.from({length:24},(_,i)=>`<option value="${i}" ${i===life.routine.wakeHour?"selected":""}>${String(i).padStart(2,"0")}:00</option>`).join("")}</select></label>
          <label>Bedtime <select name="sleepHour">${Array.from({length:24},(_,i)=>`<option value="${i}" ${i===life.routine.sleepHour?"selected":""}>${String(i).padStart(2,"0")}:00</option>`).join("")}</select></label>
          <label>Play time <select name="playMinutes">${[5,10,15,20,30,45,60,90].map((v)=>`<option value="${v}" ${v===life.routine.playMinutes?"selected":""}>${v} min</option>`).join("")}</select></label>
          <button class="secondary-button" type="submit">Save routine</button>
        </form>
      </section>
      <section class="pet-life-panel"><div class="eyebrow">MAKE A HOME</div><h2>Their little corner</h2><p class="pet-muted">Pick a theme for their personal space.</p><div class="pet-chip-row">${themes}</div><p class="pet-home-caption">Current home: <strong>${escapeHtml(life.homeTheme)}</strong></p></section>
    </div>
    <div class="pet-life-two-column">
      <section class="pet-life-panel"><div class="eyebrow">STYLE & ACCESSORIES</div><h2>Dress them up</h2><p class="pet-muted">A few starter accessories are ready. New items unlock as they grow.</p><div class="pet-chip-row">${accessories}</div></section>
      <section class="pet-life-panel"><div class="eyebrow">FRIENDSHIP</div><h2>Meet a companion</h2><p class="pet-muted">Let two pets visit and build a friendship on this device.</p>
        ${friendOptions ? `<div class="pet-social-row"><select id="pet-friend-select">${friendOptions}</select><button class="secondary-button" type="button" data-life-action="socialize">Visit friend</button></div>` : '<p class="pet-muted">Create another companion to unlock pet-to-pet visits.</p>'}
        <div class="pet-friends-list">${friends}</div>
      </section>
    </div>
    <div class="pet-life-two-column">
      <section class="pet-life-panel"><div class="eyebrow">MILESTONES</div><h2>Growing together</h2><p class="pet-growth-stat">Level <strong>${life.level}</strong> · Bond <strong>${life.bond}%</strong> · ${life.totalInteractions} interactions</p><p class="pet-muted">Shared activities earn experience and unlock new accessories. There are no fail states or pet deaths.</p><div class="pet-unlocks">Unlocked: ${life.unlockedItems.map((x)=>escapeHtml(x)).join(" · ")}</div></section>
      <section class="pet-life-panel"><div class="eyebrow">MEMORIES</div><h2>Little things remembered</h2><ul class="pet-memory-list">${memories}</ul></section>
    </div>
    <section class="pet-life-panel pet-diary-panel"><div class="eyebrow">YOUR SHARED STORY</div><h2>Pet diary</h2><div class="pet-diary-list">${diary}</div></section>
  `;
}


function petHomePageMarkup(): string {
  const active = activeCompanion();
  if (!active) {
    return `<div class="page-intro"><div class="eyebrow">A LITTLE PLACE OF THEIR OWN</div><h1>Pet <em>Home.</em></h1><p class="lead">Create a companion first, then decorate a room and play together.</p><button class="primary-button" data-go="create">Create your first pet →</button></div>`;
  }
  if (!petLifeSnapshot || petLifeCompanionId !== active.id) {
    return `<div class="page-intro"><div class="eyebrow">A LITTLE PLACE OF THEIR OWN</div><h1>${escapeHtml(active.name)}'s <em>home.</em></h1><p class="lead">Preparing the room…</p></div>`;
  }

  const life = petLifeSnapshot;
  const toys = [
    { id: "ball", icon: "⚽", name: "Bouncy ball", detail: "A lively chase that uses a little energy" },
    { id: "feather", icon: "🪶", name: "Feather wand", detail: "A gentle pounce-and-follow game" },
    { id: "puzzle", icon: "🧩", name: "Puzzle box", detail: "A thoughtful little challenge" },
    { id: "plush", icon: "🧸", name: "Plush friend", detail: "A comforting cuddle and play" },
    { id: "bubbles", icon: "🫧", name: "Bubbles", detail: "A joyful floating-bubble chase" },
  ];
  const furniture = [
    { id: "bed", icon: "🛏️", name: "Cozy bed", slot: "bed" },
    { id: "rug", icon: "🟣", name: "Soft rug", slot: "rug" },
    { id: "window", icon: "🪟", name: "Window", slot: "window" },
    { id: "plant", icon: "🪴", name: "Little plant", slot: "plant" },
    { id: "lamp", icon: "💡", name: "Warm lamp", slot: "lamp" },
    { id: "shelf", icon: "📚", name: "Book shelf", slot: "shelf" },
  ];
  const placedFurniture = furniture.filter((item) => life.roomFurniture.includes(item.id));
  const props = placedFurniture.filter((item) => item.id !== "window").map((item) =>
    `<div class="pet-room-object object-${item.slot}" aria-label="${item.name}" title="${item.name}">${item.icon}</div>`
  ).join("");
  const windowMarkup = life.roomFurniture.includes("window")
    ? '<div class="pet-room-window-frame"><span class="window-pane pane-one"></span><span class="window-pane pane-two"></span><span class="window-sky-sun"></span></div>'
    : "";
  const toysMarkup = toys.map((toy) =>
    `<button class="pet-toy-card ${life.favoriteToy === toy.id ? "favorite" : ""}" type="button" data-home-toy="${toy.id}" aria-label="Play with ${toy.name}"><span class="pet-toy-icon">${toy.icon}</span><strong>${toy.name}</strong><small>${toy.detail}</small><span class="pet-toy-action">Play together ↗</span></button>`
  ).join("");
  const furnitureMarkup = furniture.map((item) =>
    `<button class="pet-furniture-chip ${life.roomFurniture.includes(item.id) ? "placed" : ""}" type="button" data-home-furniture="${item.id}" aria-pressed="${life.roomFurniture.includes(item.id)}"><span>${item.icon}</span><strong>${item.name}</strong><small>${life.roomFurniture.includes(item.id) ? "In the room · Remove" : "Add to room"}</small></button>`
  ).join("");
  const toyIcon = toys.find((toy) => toy.id === life.lastToyPlayed)?.icon ?? "";
  const favouriteToyName = toys.find((toy) => toy.id === life.favoriteToy)?.name ?? "Not picked yet";
  const lastToyName = toys.find((toy) => toy.id === life.lastToyPlayed)?.name ?? "No toy yet";
  const personality = analyzePersonality(active.personality).primaryTrait;
  return `
    <div class="page-intro pet-home-intro">
      <div class="eyebrow">A LITTLE PLACE OF THEIR OWN</div>
      <h1>${escapeHtml(active.name)}'s <em>home.</em></h1>
      <p class="lead">A cozy room for your companion to rest, explore and play. Their home and favourite toys are saved on this device.</p>
    </div>
    <section class="pet-home-status">
      <div><span class="eyebrow">HOME MOOD</span><strong>${escapeHtml(life.mood)}</strong><small>${escapeHtml(life.currentActivity)}</small></div>
      <div><span class="eyebrow">FAVOURITE TOY</span><strong>${escapeHtml(favouriteToyName)}</strong><small>${life.toyPlayCount} toy play sessions</small></div>
      <div><span class="eyebrow">ROOM STYLE</span><strong>${escapeHtml(life.homeTheme)}</strong><small>Level ${life.level} · ${life.bond}% bond</small></div>
    </section>
    <section class="pet-room-shell">
      <div class="pet-room-heading"><div><div class="eyebrow">YOUR COMPANION'S ROOM</div><h2>A space to call home</h2></div><span class="pet-room-theme-label">${escapeHtml(life.homeTheme)} · ${placedFurniture.length} furnishings</span></div>
      <div class="pet-room-scene theme-${escapeHtml(life.homeTheme)} trait-${escapeHtml(personality)}" data-last-toy="${escapeHtml(life.lastToyPlayed ?? "")}">
        <div class="pet-room-wall"></div>
        <div class="pet-room-window-glow"></div>
        ${windowMarkup}
        <div class="pet-room-wall-art">✦</div>
        <div class="pet-room-props">${props}</div>
        <div class="pet-room-companion">
          ${avatarMarkup(active.accent, "hero", active.id, active.name)}
          <strong>${escapeHtml(active.name)}</strong>
          <small>${life.currentActivity === "wandering" ? "Looking around their room" : escapeHtml(life.currentActivity)}</small>
        </div>
        <div class="pet-room-floor"></div>
        <div class="pet-room-rug-shadow"></div>
        <div class="pet-room-toy ${life.lastToyPlayed ? "toy-in-motion" : ""}" aria-hidden="true">${toyIcon}</div>
        <div class="pet-room-caption"><span class="pet-room-online-dot"></span> ${escapeHtml(active.name)} is at home</div>
      </div>
      <div class="pet-room-footnote">The floating desktop pet stays transparent. This illustrated room is only shown inside the Pet Home page.</div>
    </section>
    <section class="pet-home-section">
      <div class="pet-room-heading"><div><div class="eyebrow">PLAY TOGETHER</div><h2>Pick a toy</h2></div><span class="pet-muted">Each toy creates a different play session</span></div>
      <div class="pet-toy-grid">${toysMarkup}</div>
    </section>
    <section class="pet-home-section">
      <div class="pet-room-heading"><div><div class="eyebrow">MAKE IT THEIRS</div><h2>Arrange the room</h2></div><span class="pet-muted">Add or remove furnishings any time</span></div>
      <div class="pet-furniture-grid">${furnitureMarkup}</div>
    </section>
    <div class="pet-home-bottom-row">
      <section class="pet-home-note"><span class="eyebrow">A LITTLE MEMORY</span><strong>${escapeHtml(life.lastToyPlayed ? `Last played with the ${lastToyName}` : "The first playtime is waiting")}</strong><p>${life.memories[0] ? escapeHtml(life.memories[0].text) : "Choose a toy to create your first Pet Home memory."}</p></section>
      <button class="secondary-button" type="button" data-page="pet-life">Open Pet Life needs and diary →</button>
    </div>
  `;
}

function bindPetHome(): void {
  const active = activeCompanion();
  const snapshot = petLifeSnapshot;
  if (!active || !snapshot || petLifeCompanionId !== active.id) return;
  appRoot?.querySelectorAll<HTMLButtonElement>("[data-home-toy],[data-home-furniture]").forEach((button) => {
    button.addEventListener("click", async () => {
      const toy = button.dataset.homeToy;
      const furniture = button.dataset.homeFurniture;
      const action = toy ? "play_toy" : "decorate";
      const item = toy ?? furniture;
      if (!item) return;
      button.disabled = true;
      try {
        if (isDesktop) {
          petLifeSnapshot = await invoke<PetLifeSnapshot>("pet_life_action", {
            companionId: active.id, action, item, targetCompanionId: null,
          });
        } else {
          petLifeSnapshot = applyLocalPetAction(snapshot, action, item);
          saveBrowserPetLife();
        }
        renderShell();
        toast(toy ? "Playtime saved to your companion's diary." : "Pet Home updated.");
      } catch (error) {
        toast("Pet Home could not be updated: " + String(error));
        button.disabled = false;
      }
    });
  });
}

async function loadPetLife(): Promise<void> {
  petLifeSnapshot = null;
  petLifeCompanionId = "";
  if (!isDesktop && !browserCompanionStoreHealthy) {
    petLifeSnapshot = null;
    petLifeCompanionId = "";
    return;
  }
  const active = activeCompanion();
  if (!active) { petLifeSnapshot = null; petLifeCompanionId = ""; return; }
  try {
    if (isDesktop) {
      petLifeSnapshot = await invoke<PetLifeSnapshot>("pet_life_state", { companionId: active.id });
    } else {
      petLifeSnapshot = readBrowserPetLifeSnapshot(localStorage, active.id);
    }
    petLifeCompanionId = active.id;
    if (currentPage === "pet-life") renderShell();
  } catch (error) {
    toast("Pet life data could not be loaded: " + String(error));
  }
}

function saveBrowserPetLife(): void {
  if (!isDesktop && petLifeSnapshot && petLifeCompanionId) {
    assertBrowserCompanionStoreHealthy();
    saveBrowserPetLifeSnapshots(localStorage, [
      { companionId: petLifeCompanionId, snapshot: petLifeSnapshot },
    ]);
  }
}

function bindPetLife(): void {
  const active = activeCompanion();
  const snapshot = petLifeSnapshot;
  if (!active || !snapshot || petLifeCompanionId !== active.id) return;
  appRoot?.querySelectorAll<HTMLButtonElement>("[data-life-action]").forEach((button) => {
    button.addEventListener("click", async () => {
      const action = button.dataset.lifeAction ?? "";
      const item = button.dataset.lifeItem;
      const friendSelect = appRoot?.querySelector<HTMLSelectElement>("#pet-friend-select");
      const targetCompanionId = action === "socialize" ? friendSelect?.value : undefined;
      const friend = targetCompanionId ? companions.find((item) => item.id === targetCompanionId) : undefined;
      if (action === "socialize" && !friend) { toast("Choose another companion first."); return; }
      button.disabled = true;
      try {
        if (isDesktop) {
          petLifeSnapshot = await invoke<PetLifeSnapshot>("pet_life_action", {
            companionId: active.id, action, item: item ?? null, targetCompanionId: targetCompanionId ?? null,
          });
          if (action === "nap" || action === "wake") await refreshData();
        } else {
          assertBrowserCompanionStoreHealthy();
          const nextSnapshot = applyLocalPetAction(snapshot, action, item, friend ? {id:friend.id,name:friend.name} : undefined);
          const petUpdates = [{ companionId: active.id, snapshot: nextSnapshot }];
          if (action === "socialize" && friend) {
            const friendSnapshot = readBrowserPetLifeSnapshot(localStorage, friend.id);
            const nextFriendSnapshot = applyLocalFriendVisit(friendSnapshot, active);
            petUpdates.push({ companionId: friend.id, snapshot: nextFriendSnapshot });
          }
          const nextCompanions = action === "nap" || action === "wake"
            ? companions.map((item) => ({ ...item, resting: item.id === active.id ? action === "nap" : item.resting }))
            : null;
          const companionWrites = nextCompanions
            ? [{ key: "bean-lyf-companions", value: JSON.stringify(nextCompanions) }]
            : [];
          // Pet Life and companion-resting state are one localStorage commit.
          saveBrowserPetLifeSnapshots(localStorage, petUpdates, companionWrites);
          petLifeSnapshot = nextSnapshot;
          if (nextCompanions) companions = nextCompanions;
        }
        renderShell();
      } catch (error) {
        toast("Could not update pet life: " + String(error));
        button.disabled = false;
      }
    });
  });
  appRoot?.querySelector<HTMLFormElement>("#pet-routine-form")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.currentTarget as HTMLFormElement;
    const values = new FormData(form);
    const wakeHour = Number(values.get("wakeHour"));
    const sleepHour = Number(values.get("sleepHour"));
    const playMinutes = Number(values.get("playMinutes"));
    try {
      if (isDesktop) petLifeSnapshot = await invoke<PetLifeSnapshot>("set_pet_routine", {
        companionId: active.id, wakeHour, sleepHour, playMinutes,
      });
      else petLifeSnapshot = applyLocalRoutine(snapshot, wakeHour, sleepHour, playMinutes);
      saveBrowserPetLife(); renderShell(); toast("Daily routine saved.");
    } catch (error) { toast("Could not save routine: " + String(error)); }
  });
  appRoot?.querySelectorAll<HTMLButtonElement>("[data-home-theme]").forEach((button) => {
    button.addEventListener("click", async () => {
      const theme = button.dataset.homeTheme;
      if (!theme) return;
      try {
        if (isDesktop) petLifeSnapshot = await invoke<PetLifeSnapshot>("set_pet_home_theme", {companionId:active.id,theme});
        else petLifeSnapshot = applyLocalHomeTheme(snapshot, theme);
        saveBrowserPetLife(); renderShell(); toast("Pet home theme updated.");
      } catch (error) { toast("Could not update home: " + String(error)); }
    });
  });
}

function freeCollectionPageMarkup(): string {
  const chosen = freeCreatures.find((item) => item.presetId === selectedPreset) ?? freeCreatures[0];
  const tiles = freeCreatures.map((item) =>
    '<button class="free-creature-tile ' + (item.presetId === chosen?.presetId ? 'selected' : '') + '" type="button" data-preview-preset="' + escapeHtml(item.presetId) + '" aria-label="Preview ' + escapeHtml(item.name) + '">' +
    builtInImage(item.presetId, item.name) + '<strong>' + escapeHtml(item.name) + '</strong><small>' +
    (item.companionId ? (item.isActive ? 'ACTIVE' : 'ADOPTED') : 'FREE') + '</small></button>'
  ).join('');
  const preview = chosen ? (
    '<article class="free-creature-preview"><div class="free-preview-art">' + builtInImage(chosen.presetId, chosen.name) + '</div><div>' +
    '<span class="eyebrow">FREE · 2D COMPANION</span><h2>' + escapeHtml(chosen.name) + '</h2>' +
    '<p>' + escapeHtml(chosen.description) + '</p><p>' + escapeHtml(chosen.appearance) + '</p>' +
    '<p><strong>Personality:</strong> ' + escapeHtml(chosen.personality) + '</p>' +
    '<p><strong>Purpose:</strong> ' + escapeHtml(chosen.purpose) + '</p>' +
    '<p><strong>Enjoys:</strong> ' + escapeHtml(chosen.preferredInteraction) + '</p><div class="free-actions">' +
    (!chosen.companionId
      ? '<button class="primary-button" data-adopt="' + escapeHtml(chosen.presetId) + '"' + (!isDesktop ? ' disabled' : '') + '>Adopt ' + escapeHtml(chosen.name) + ' for free</button>'
      : '<button class="secondary-button" data-switch="' + escapeHtml(chosen.companionId) + '"' + (chosen.isActive ? ' disabled' : '') + '>' + (chosen.isActive ? 'Active companion' : 'Make active') + '</button>' +
        '<button class="secondary-button" data-favorite="' + escapeHtml(chosen.presetId) + '" aria-pressed="' + String(chosen.favorite) + '">' + (chosen.favorite ? '★ Favorited' : '☆ Favorite') + '</button>') +
    '</div></div></article>'
  ) : '';
  return '<div class="page-intro"><div class="eyebrow">NO PURCHASE REQUIRED</div><h1>Meet the <em>free creatures.</em></h1>' +
    '<p class="lead">Fourteen original, locally bundled 2D friends. Preview before choosing; your existing companions stay yours.</p></div>' +
    '<section id="free-collection" aria-label="Free creature collection">' +
    (freeCreatures.length ? '<div class="free-creature-grid">' + tiles + '</div>' : '<p>Loading free creatures from this device…</p>') +
    preview + '<button class="secondary-button" data-restore-companion' + (!isDesktop ? ' disabled' : '') + '>Restore previous companion</button>' +
    '<p class="library-footnote">Illustrations are built-in artwork, not AI-generated model output. Adoption saves an identity only when you choose Adopt.</p></section>';
}

async function loadFreeCollection(): Promise<void> {
  if (!isDesktop) { freeCreatures = []; return; }
  try {
    freeCreatures = await invoke<FreeCreature[]>("list_free_creatures");
    if (currentPage === "collection" || currentPage === "companions") renderShell();
  } catch (error) {
    toast("Free creature collection unavailable: " + String(error));
  }
}

function bindFreeCollection(): void {
  appRoot?.querySelectorAll<HTMLButtonElement>("[data-preview-preset]").forEach((button) => {
    button.addEventListener("click", () => {
      selectedPreset = button.dataset.previewPreset ?? "beryl";
      renderShell();
    });
  });
  appRoot?.querySelectorAll<HTMLButtonElement>("[data-adopt],[data-switch],[data-favorite],[data-restore-companion]").forEach((button) => {
    button.addEventListener("click", async () => {
      if (!isDesktop) return;
      button.disabled = true;
      try {
        if (button.dataset.adopt) await invoke("adopt_free_creature", { presetId: button.dataset.adopt });
        else if (button.dataset.switch) await invoke("set_active_companion", { id: button.dataset.switch });
        else if (button.dataset.favorite) await invoke("favorite_free_creature", {
          presetId: button.dataset.favorite,
          favorite: button.getAttribute("aria-pressed") !== "true",
        });
        else await invoke("restore_previous_companion");
        await refreshData();
        await loadFreeCollection();
        toast("Creature collection saved on this device.");
      } catch (error) {
        button.disabled = false;
        toast("Could not update collection: " + String(error));
      }
    });
  });
}

function aiTeamPageMarkup(): string {
  const team = [
    ["RIISHE", "Conversation and orchestration", "Understands your idea and coordinates the creation journey.", "✧"],
    ["LAXII", "Creature artwork and image assets", "Creates the visual artwork and portrait assets for your companion.", "◈"],
    ["GIFTZ", "Behaviour and coding", "Drafts and reviews code using the compact local text model.", "⌘"],
    ["JAZMII", "Animation and motion", "Exports a short camera move over an approved portrait as an MP4.", "〰"],
    ["NIIKI", "3D design", "Exports an OBJ relief mesh from the light and dark areas of your portrait.", "✦"],
    ["GANZII", "Sound and voice", "Transcribes short recordings and reads text aloud in six languages.", "♫"],
  ];
  return `<div class="page-intro"><div class="eyebrow">THE CREATIVE TEAM</div><h1>Meet the <em>AI team.</em></h1><p class="lead">Each specialist has a focused role in bringing your companion to life.</p></div><div class="team-grid">${team.map(([name, role, description, icon]) => `<article class="team-card"><div class="team-icon">${icon}</div><div class="team-card-top"><span class="eyebrow">BEAN SPECIALIST</span><span class="team-state">ROLE DEFINED</span></div><h2>${name}</h2><h3>${role}</h3><p>${description}</p></article>`).join("")}</div><div class="honesty-note"><span>✧</span><p>AI-generated artwork, behaviour and audio are only presented as completed when a compatible local model has actually produced and validated the result. This screen does not simulate specialist output.</p></div>`;
}

interface ChatReply { status: string; error?: string; reason?: string; available?: boolean; provider_remote?: boolean;
  specialists?: Array<{ id: string; chat_available: boolean; reason?: string; operational?: boolean }>;
  operational?: boolean; request_id?: string; model_setup?: {model_id: string; model_file: string;
    model_sha256: string; model_directories: string[]; runtime_file: string; runtime_configured: boolean};
  events?: Array<{kind: string; text: string; model_id?: string; memory_persisted?: boolean}>;
  has_more?: boolean; messages?: Array<{role: string; content: string}>;
  conversations?: Array<{conversation_id: string; message_count: number; updated_unix?: number; latest_content?: string}>;
  draft?: CompanionDraft; }
let conversationId: string = crypto.randomUUID();
let activeChatId = "";
let chatRunning = false;
let stopRequested = false;
let chatMessages: Array<{role: string; content: string; speaker?: string}> = [];
let chatConsent = false;
let creationMode = false;
let proposedDraft: CompanionDraft | null = null;
let creatingSave = false;

async function riishe(method: string, params: Record<string, unknown>): Promise<ChatReply> {
  if (!isDesktop) return { status: "unavailable", error: "Local AI requires the installed desktop application." };
  return invoke<ChatReply>("riishe_request", { method, params });
}

function chatPageMarkup(): string {
  return `<div class="page-intro"><div class="eyebrow">RIISHE 0611</div><h1>Work with <em>RIISHE.</em></h1><p class="lead">Chat with a local specialist or switch to companion creation to refine an identity before saving.</p></div>
    <div class="chat-panel"><p id="chat-readiness" role="status">Checking local AI…</p>
    <section id="chat-model-setup" aria-label="Local RIISHE model setup" hidden></section>
    <label><input type="checkbox" id="chat-consent" ${chatConsent ? "checked" : ""}> Save and read this conversation on this device</label>
    <div><button class="secondary-button" id="chat-history">Read saved conversation</button> <button class="secondary-button" id="chat-list">Saved conversations</button> <button class="secondary-button" id="chat-new">New conversation</button></div>
    <label for="chat-specialist">AI team</label><select id="chat-specialist" aria-describedby="chat-specialist-status">
      <option value="RIISHE">RIISHE · local conversation and coordination</option>
      <option value="GIFTZ">GIFTZ · coding</option>
      <option value="LAXII">LAXII · images</option>
      <option value="JAZMII">JAZMII · motion</option>
      <option value="NIIKI">NIIKI · 3D</option>
      <option value="GANGZII">GANZII · audio</option>
    </select><p id="chat-specialist-status" role="status">Checking available local routes…</p>
    <div id="chat-saved" aria-label="Saved local conversations"></div>
    ${creationMode ? `<section class="creation-brief"><span class="eyebrow">EVOLVING BRIEF · IN THIS SESSION</span><p id="creation-brief-text"></p><div class="chat-actions"><button type="button" class="secondary-button" id="chat-propose">Prepare identity for review</button><button type="button" class="secondary-button" id="chat-reject">Reject proposal</button><button type="button" class="secondary-button" id="chat-return">Return to chat</button></div><div id="chat-proposal"></div></section>` : `<button class="secondary-button" type="button" id="chat-create">Create with RIISHE</button>`}
    <div class="chat-messages" id="chat-messages" aria-live="polite"></div>
    <form id="chat-form"><label for="chat-prompt">Your message</label><textarea id="chat-prompt" maxlength="14000" required placeholder="Write a message…"></textarea><div class="chat-actions"><button class="primary-button" type="submit" id="chat-send" disabled>Send</button><button class="secondary-button" type="button" id="chat-stop" disabled>Stop</button></div></form></div>`;
}

function renderChatMessages(): void {
  const panel = appRoot?.querySelector<HTMLElement>("#chat-messages");
  if (!panel) return;
  panel.replaceChildren();
  for (const item of chatMessages) {
    const message = document.createElement("p");
    message.className = `chat-message ${item.role === "user" ? "user" : "assistant"}`;
    message.textContent = `${item.role === "user" ? "You" : item.speaker ?? "Assistant"}: ${item.content}`;
    panel.append(message);
  }
  panel.scrollTop = panel.scrollHeight;
  renderCreationReview();
}

function renderCreationReview(): void {
  const brief = appRoot?.querySelector<HTMLElement>("#creation-brief-text");
  if (brief) {
    const ownerTurns = chatMessages.filter((m) => m.role === "user" &&
      !m.content.startsWith("Please propose the companion identity based on our conversation.")).slice(-4);
    brief.textContent = ownerTurns.length ? ownerTurns.map((m) => m.content).join(" · ").slice(0, 1800)
      : "Describe the companion you imagine. RIISHE can ask follow-up questions; this brief stays in memory unless you opt into history.";
  }
  const panel = appRoot?.querySelector<HTMLElement>("#chat-proposal");
  if (!panel) return;
  panel.replaceChildren();
  if (!proposedDraft) return;
  const title = document.createElement("h3");
  title.textContent = "Review this proposed identity";
  panel.append(title);
  for (const field of ["name", "appearance", "personality", "purpose", "accent"] as const) {
    const row = document.createElement("p");
    const label = document.createElement("strong");
    label.textContent = `${field}: `;
    row.append(label, document.createTextNode(proposedDraft[field]));
    panel.append(row);
  }
  const note = document.createElement("p");
  note.textContent = "This is model-generated text, not artwork or a saved companion. Review every detail. Approve to save the identity locally, or describe revisions in chat.";
  panel.append(note);
  const approve = document.createElement("button");
  approve.className = "primary-button";
  approve.textContent = "Approve and save identity →";
  approve.disabled = creatingSave;
  approve.addEventListener("click", async () => {
    if (!proposedDraft || creatingSave || activeChatId) return;
    if (!isDesktop) { toast("Saving requires the installed desktop application."); return; }
    creatingSave = true;
    approve.disabled = true;
    try {
      await invoke<Companion>("save_companion", {draft: proposedDraft});
      proposedDraft = null;
      await refreshData();
      currentPage = "companions";
      renderShell();
      toast("Approved identity saved locally.");
    } catch (error) { toast(`Could not save identity: ${String(error)}`); }
    finally { creatingSave = false; approve.disabled = false; }
  });
  panel.append(approve);
}


function bindChat(): void {
  const panel = appRoot?.querySelector<HTMLFormElement>("#chat-form");
  if (!panel) return;
  renderChatMessages();
  appRoot?.querySelector<HTMLElement>("#chat-create")?.addEventListener("click", () => {
    if (chatRunning) return;
    creationMode = true; proposedDraft = null; renderShell();
  });
  appRoot?.querySelector<HTMLElement>("#chat-return")?.addEventListener("click", () => {
    if (chatRunning) return;
    creationMode = false; proposedDraft = null; renderShell();
  });
  appRoot?.querySelector<HTMLElement>("#chat-reject")?.addEventListener("click", () => {
    proposedDraft = null; renderCreationReview(); toast("Proposal rejected; nothing saved.");
  });
  appRoot?.querySelector<HTMLElement>("#chat-propose")?.addEventListener("click", () => {
    if (chatRunning) { toast("Wait for the current turn to finish."); return; }
    if (!chatMessages.some((m) => m.role === "user")) { toast("Describe your companion first."); return; }
    const input = appRoot?.querySelector<HTMLTextAreaElement>("#chat-prompt");
    if (!input) return;
    input.value = "Please propose the companion identity based on our conversation. If essential details are missing, do not guess; ask me first.";
    panel.requestSubmit();
  });
  const indicator = appRoot?.querySelector<HTMLElement>("#chat-readiness");
  const specialist = appRoot?.querySelector<HTMLSelectElement>("#chat-specialist");
  const send = panel.querySelector<HTMLButtonElement>("#chat-send")!;
  const stop = panel.querySelector<HTMLButtonElement>("#chat-stop")!;
  const info = appRoot?.querySelector<HTMLElement>("#chat-specialist-status");
  const promptInput = panel.querySelector<HTMLTextAreaElement>("#chat-prompt")!;
  let routes: NonNullable<ChatReply["specialists"]> = [];
  const sync = () => {
    const route = routes.find((item) => item.id === specialist?.value);
    if (specialist) specialist.disabled = chatRunning || creationMode;
    promptInput.disabled = chatRunning;
    const consent = appRoot?.querySelector<HTMLInputElement>("#chat-consent");
    if (consent) consent.disabled = chatRunning;
    send.disabled = !route?.chat_available || chatRunning;
    stop.disabled = !chatRunning || stopRequested;
    if (info) info.textContent = chatRunning ? (stopRequested ? "Stopping…" : "Thinking…")
      : route?.chat_available ? route.operational ? "Ready for local chat." : "Configured locally. First reply pending."
      : (route?.reason || "No local text route for this specialist.").replaceAll("GANGZII", "GANZII");
  };
  sync();
  specialist?.addEventListener("change", sync);
  panel.addEventListener("chat-state", sync);
  void riishe("status", {}).then((result) => {
    if (!panel.isConnected) return;
    if (!result.provider_remote) routes = result.specialists ?? [{ id: "RIISHE", chat_available: !!result.available, operational: result.operational }];
    sync();
    if (indicator) indicator.textContent = result.provider_remote
      ? "This desktop journey requires a local model."
      : result.available
      ? result.operational ? "Local model verified by a successful generation." : "Local model configured. First reply pending."
      : result.reason ?? result.error ?? "Local AI is unavailable.";
    const setup = appRoot?.querySelector<HTMLElement>("#chat-model-setup");
    if (setup && result.model_setup && !result.available) {
      const info = result.model_setup;
      setup.hidden = false;
      setup.innerHTML = `<h3>Set up local RIISHE</h3><p>No model is downloaded automatically. An existing verified local installation can be reused.</p>
        <p>Install only the reviewed <strong>${escapeHtml(info.model_id)}</strong> model. Keep its original <code>${escapeHtml(info.model_file)}</code> and <code>model.bean-model.json</code> together in one of these folders:</p>
        <ul>${info.model_directories.map(path => `<li><code>${escapeHtml(path)}</code></li>`).join("")}</ul>
        <p>Install the approved inference runtime and required libraries at <code>${escapeHtml(info.runtime_file)}</code>, or use the existing verified Windows runtime build location. After installation, restart BEAN LYF to verify the model and runtime. A model is not considered operational until real local generation succeeds.</p>`;
    }
  }).catch((error: unknown) => { if (indicator) indicator.textContent = String(error); });
  const saved = appRoot?.querySelector<HTMLElement>("#chat-saved");
  let historyVersion = 0;
  const invalidateHistory = () => {
    ++historyVersion;
    saved?.replaceChildren();
  };
  appRoot?.querySelector<HTMLInputElement>("#chat-consent")?.addEventListener("change", (event) => {
    chatConsent = (event.target as HTMLInputElement).checked;
    invalidateHistory();
  });
  const newConversation = () => {
    conversationId = crypto.randomUUID();
    chatMessages = [];
    proposedDraft = null;
    renderChatMessages();
  };
  appRoot?.querySelector<HTMLElement>("#chat-new")?.addEventListener("click", () => {
    if (chatRunning) { toast("Stop this generation before starting another conversation."); return; }
    invalidateHistory();
    const previous = conversationId;
    newConversation();
    void riishe("context.clear", {conversation_id: previous}).catch(() => {});
  });
  async function openSaved(id: string): Promise<void> {
    if (chatRunning) return;
    if (!chatConsent) { toast("Enable local history consent first."); return; }
    const version = ++historyVersion;
    try {
      const result = await riishe("history.get", { conversation_id: id, history_consent: true });
      if (!panel?.isConnected || version !== historyVersion || chatRunning || !chatConsent) return;
      if (result.status !== "success") { toast(result.error ?? "History unavailable"); return; }
      conversationId = id;
      proposedDraft = null;
      chatMessages = (result.messages ?? []).filter((m) => m.role === "user" || m.role === "assistant");
      renderChatMessages();
      invalidateHistory();
    } catch (error) { toast(`History unavailable. ${String(error)}`); }
  }
  appRoot?.querySelector<HTMLElement>("#chat-history")?.addEventListener("click", () => void openSaved(conversationId));
  appRoot?.querySelector<HTMLElement>("#chat-list")?.addEventListener("click", async () => {
    if (!saved || chatRunning) return;
    if (!chatConsent) { toast("Enable local history consent first."); return; }
    invalidateHistory();
    const version = historyVersion;
    try {
      const result = await riishe("history.list", {history_consent: true});
      if (!saved.isConnected || version !== historyVersion || !chatConsent || chatRunning) return;
      if (result.status !== "success") { toast(result.error ?? "History unavailable"); return; }
      if (!result.conversations?.length) saved.textContent = "No saved conversations yet.";
      for (const entry of result.conversations ?? []) {
        const row = document.createElement("div");
        const open = document.createElement("button");
        open.className = "secondary-button";
        const date = entry.updated_unix ? new Date(entry.updated_unix * 1000).toLocaleString() : "Conversation";
        open.textContent = `${date} · ${entry.message_count} messages`;
        if (entry.latest_content) {
          const summary = document.createElement("small");
          summary.textContent = entry.latest_content;
          open.append(summary);
        }
        open.addEventListener("click", () => void openSaved(entry.conversation_id));
        const disclosure = document.createElement("details");
        const heading = document.createElement("summary");
        heading.textContent = "Delete…";
        const warning = document.createElement("p");
        warning.textContent = "Permanently delete all saved messages in this conversation?";
        const remove = document.createElement("button");
        remove.className = "secondary-button";
        remove.textContent = "Confirm deletion";
        remove.addEventListener("click", async () => {
          if (!disclosure.open || !row.isConnected || !chatConsent || chatRunning || remove.disabled) return;
          remove.disabled = open.disabled = true;
          try {
            const deleted = await riishe("history.delete", {
              conversation_id: entry.conversation_id, history_consent: true, confirmed: true,
            });
            if (deleted.status !== "success") { toast(deleted.error ?? "Could not delete conversation."); return; }
            if (conversationId === entry.conversation_id && !chatRunning) newConversation();
            invalidateHistory();
            toast("Saved conversation deleted.");
          } catch (error) { toast("Deletion failed. " + String(error)); }
          finally { remove.disabled = open.disabled = false; }
        });
        disclosure.append(heading, warning, remove);
        row.append(open, disclosure);
        saved.append(row);
      }
    } catch (error) { toast(`History unavailable. ${String(error)}`); }
  });
  stop.addEventListener("click", async () => {
    if (!chatRunning) return;
    stopRequested = true;
    sync();
    if (activeChatId) {
      try { await riishe("chat.cancel", { request_id: activeChatId }); }
      catch (error) { stopRequested = false; sync(); toast("Could not stop. " + String(error)); }
    }
  });
  panel.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (chatRunning || send.disabled || !specialist) return;
    const prompt = promptInput.value.trim();
    if (!prompt) return;
    if (new Blob([prompt]).size > 14000) { toast("Please shorten your message. The local limit is 14,000 UTF-8 bytes."); return; }
    const proposalMode = creationMode && prompt.startsWith("Please propose the companion identity based on our conversation.");
    if (creationMode) proposedDraft = null;
    invalidateHistory();
    chatRunning = true;
    stopRequested = false;
    sync();
    try {
      const started = await riishe("specialist.chat.start", { specialist_id: specialist.value, conversation_id: conversationId,
        prompt, history_consent: chatConsent, creation_mode: creationMode, proposal_mode: proposalMode });
      if (started.status !== "accepted" || !started.request_id) { toast(started.error ?? "Local model is unavailable"); return; }
      activeChatId = started.request_id;
      if (stopRequested) { await riishe("chat.cancel", {request_id: activeChatId}); return; }
      chatMessages.push({role: "user", content: prompt}, {role: "assistant", content: "", speaker: specialist.value === "GANGZII" ? "GANZII" : specialist.value});
      if (chatMessages.length > 32) chatMessages = chatMessages.slice(-32);
      if (promptInput) promptInput.value = "";
      renderChatMessages();
      for (let count = 0; count < 1800 && activeChatId; count++) {
        const result = await riishe("chat.poll", {request_id: activeChatId});
        for (const evt of result.events ?? []) if (evt.kind === "token") {
          chatMessages[chatMessages.length - 1].content += evt.text;
          renderChatMessages();
        }
        if (result.status !== "running" && !result.has_more) {
          if (result.status !== "completed") toast(result.error ?? `Generation ${result.status}`);
          else if (proposalMode) {
            const review = await riishe("creation.propose", {request_id: activeChatId});
            if (review.status === "review_required" && review.draft) {
              proposedDraft = review.draft;
              renderCreationReview();
            } else toast(review.error ?? "No valid identity proposal. Continue the conversation and try again.");
          }
          break;
        }
        await new Promise((resolve) => window.setTimeout(resolve, 250));
      }
    } catch (error) { toast(`RIISHE unavailable: ${String(error)}`); }
    finally {
      if (activeChatId) {
        try { await riishe("chat.close", {request_id: activeChatId}); } catch { /* worker may have exited */ }
        activeChatId = "";
      }
      chatRunning = false;
      stopRequested = false;
      appRoot?.querySelector("#chat-form")?.dispatchEvent(new Event("chat-state"));
    }
  });
}

function libraryPageMarkup(): string {
  return `<div class="page-intro"><div class="eyebrow">YOUR COLLECTION</div><h1>The <em>library.</em></h1><p class="lead">Companion identities and portable packages stay on this device.</p></div><div class="library-card"><div class="library-icon">▤</div><div><h2>Companion identity packages</h2><p>${companions.length} saved identity record(s). A package backup contains companion profiles and their appearance notes.</p></div><button class="secondary-button" data-action="backup">Create backup</button></div><div class="library-footnote">Review artwork and export approved portraits from My companions.</div>${knowledgeMarkup()}`;
}

function settingsPageMarkup(): string {
  return `<div class="page-intro"><div class="eyebrow">YOUR SPACE, YOUR RULES</div><h1>Settings & <em>privacy.</em></h1><p class="lead">Your companion identity database lives in your local application data folder.</p></div><div class="settings-grid"><article class="settings-card"><div class="card-kicker">LOCAL STORAGE</div><h2>On this device</h2><dl><dt>App version</dt><dd>${escapeHtml(localStatus?.appVersion ?? "—")}</dd><dt>Database</dt><dd>${escapeHtml(localStatus?.databaseFile ?? "—")}</dd><dt>Local data folder</dt><dd>${escapeHtml(localStatus?.dataDirectory ?? "—")}</dd><dt>Saved companions</dt><dd>${localStatus?.companionCount ?? companions.length}</dd></dl></article><article class="settings-card"><div class="card-kicker">PRIVACY</div><h2>Private by default</h2><p>Local AI requests stay on this device. Microphone capture starts only when you select Record. Desktop actions require one-time permission.</p><p>To turn off click-through, reopen your floating companion here.</p><button class="secondary-button" data-action="open-companion">Show companion</button><span class="status-line"><span class="privacy-dot"></span> Local application data</span></article><article class="settings-card"><div class="card-kicker">BACKUPS</div><h2>Keep a copy</h2><p>Export a portable JSON package of your companion identities.</p><button class="secondary-button" data-action="backup">Create companion backup</button><p>Save a consistent, integrity-checked snapshot of the local SQLite database, including companion, creator-profile and Pet Life records. Separate model and media files are not included.</p><button class="secondary-button" data-action="database-backup">Create local database snapshot</button></article></div>${hardwareMarkup()}${recoveryMarkup()}`;
}

function bindShellEvents(): void {
  appRoot?.querySelectorAll<HTMLButtonElement>("[data-pet-go]").forEach(button=>{
    button.onclick=()=>openPetManager(button.dataset.petGo as Destination);
  });
  const mobileMore = appRoot?.querySelector<HTMLDetailsElement>(".mobile-more");
  const mobileMoreSummary = mobileMore?.querySelector<HTMLElement>("summary");
  if (mobileMore && mobileMoreSummary) {
    const syncExpanded = () => mobileMoreSummary.setAttribute("aria-expanded", String(mobileMore.open));
    syncExpanded();
    mobileMore.addEventListener("toggle", syncExpanded);
    mobileMore.addEventListener("keydown", (event: KeyboardEvent) => {
      if (event.key !== "Escape" || !mobileMore.open) return;
      mobileMore.open = false;
      syncExpanded();
      mobileMoreSummary.focus();
      event.preventDefault();
      event.stopPropagation();
    });
  }

  appRoot?.querySelectorAll<HTMLElement>("[data-page]").forEach((element) => {
    element.addEventListener("click", () => {
      const page = element.dataset.page as Page | undefined;
      if (page) {
        if (element.closest(".mobile-more") && mobileMore && mobileMoreSummary) {
          mobileMore.open = false;
          mobileMoreSummary.setAttribute("aria-expanded", "false");
        }
        navigate(page);
      }
    });
  });
  appRoot?.querySelectorAll<HTMLElement>("[data-go]").forEach((element) => {
    element.addEventListener("click", () => navigate(element.dataset.go as Page));
  });
  appRoot?.querySelectorAll<HTMLElement>("[data-action='open-companion']").forEach((button) => button.addEventListener("click", openCompanion));
  appRoot?.querySelectorAll<HTMLButtonElement>("[data-activate]").forEach((button) => {
    button.addEventListener("click", async () => {
      const id = button.dataset.activate;
      if (!id) return;
      try {
        if (isDesktop) await invoke("set_active_companion", { id });
        else saveBrowserCompanions(companions.map((item) => ({ ...item, isActive: item.id === id })));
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
          assertBrowserCompanionStoreHealthy();
          const json = JSON.stringify({ format: "bean-lyf-companions", version: 1, companions }, null, 2);
          downloadJsonFile("bean-lyf-companions.json", json);
          toast("Companion backup downloaded.");
        }
      } catch (error) {
        toast(`Backup failed: ${String(error)}`);
      }
    });
  });
  appRoot?.querySelectorAll<HTMLButtonElement>("[data-action='database-backup']").forEach((button) => {
    button.addEventListener("click", async () => {
      if (!isDesktop) {
        toast("A local database snapshot is available in the installed BEAN LYF app.");
        return;
      }
      button.disabled = true;
      try {
        const path = await invoke<string>("create_local_database_backup");
        toast(`Verified database snapshot saved: ${path}`);
      } catch (error) {
        toast(`Database snapshot failed: ${String(error)}`);
      } finally {
        button.disabled = false;
      }
    });
  });

  bindCreateForm();
  bindChat();
  bindArtworkReview();
}

function bindArtworkReview(): void {
  void renderApprovedPortraits();
  appRoot?.querySelectorAll<HTMLButtonElement>("[data-review]").forEach((button) => {
    button.addEventListener("click", () => {
      reviewCompanionId = button.dataset.review ?? "";
      void showArtworkReview();
    });
  });
  if (currentPage === "companions") void showArtworkReview();
}

const approvedPortraitRequests = createLatestElementRequestGuard<HTMLElement>();

async function renderApprovedPortraits(): Promise<void> {
  if (!isDesktop) return;
  appRoot?.querySelectorAll<HTMLElement>("[data-portrait]").forEach((host) => {
    const companionId = host.dataset.portrait;
    if (!companionId) return;
    if (studioPet?.id===companionId && (studioPet.config.species || studioPet.image)) return;
    const requestToken = approvedPortraitRequests.begin(host);
    if(hasStudio && companionId!==studioPet?.id) {
      void readPet(companionId).then(pet=>{
        if(!host.isConnected || host.dataset.portrait!==pet.id ||
           !approvedPortraitRequests.isCurrent(host,requestToken)) return;
        if(pet.config.species || pet.image) {
          approvedPortraitRequests.begin(host);
          host.innerHTML=petArt(pet);
        }else if(builtInIds.has(pet.config.preset) && !host.querySelector(".approved-portrait")){
          host.innerHTML=builtInImage(pet.config.preset,pet.name);
        }
      }).catch(()=>{ /* Preserve the existing identity thumbnail. */ });
    }
    void invoke<ArtworkPreview | null>("portrait_preview", {companionId}).then((portrait) => {
      if (!approvedPortraitRequests.isCurrent(host, requestToken)
        || !portrait || !host.isConnected || host.dataset.portrait !== companionId) return;
      const img = document.createElement("img");
      img.className = "approved-portrait";
      img.alt = `Approved portrait of ${companions.find((c) => c.id === companionId)?.name ?? "companion"}`;
      img.src = portrait.dataUri;
      host.replaceChildren(img);
      const source = host.closest(".companion-presence")?.querySelector<HTMLElement>("[data-art-source]");
      if (source) source.textContent = "Approved portrait";
    }).catch(() => { /* Missing or invalid asset: retain starter avatar, never show unsafe bytes. */ });
  });
}

// Cheap local preflight after consent. The Rust adapter validates and decodes
// the whole PNG before passing any image to the local model.
function allowedReference(file: File): boolean {
  return file.size > 0 && file.size <= 4 * 1024 * 1024 && (!file.type || file.type === "image/png");
}

function readReferencePng(file: File, reader: FileReader): Promise<string> {
  return new Promise((resolve, reject) => {
    reader.onerror = () => reject(new Error("Could not read this file."));
    reader.onabort = () => reject(new Error("Reference read cancelled."));
    reader.onload = () => {
      const bytes = new Uint8Array(reader.result as ArrayBuffer);
      const png = [137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82];
      if (bytes.length < 33 || !png.every((value, i) => bytes[i] === value)) {
        reject(new Error("Choose a PNG file with a valid header."));
        return;
      }
      const header = new DataView(bytes.buffer);
      const width = header.getUint32(16);
      const height = header.getUint32(20);
      if (width < 64 || width > 1024 || height < 64 || height > 1024) {
        reject(new Error("Choose a PNG with 64–1024 pixels per side."));
        return;
      }
      if (bytes[24] !== 8 || ![2, 6].includes(bytes[25])) {
        reject(new Error("Choose a PNG with 8-bit RGB or RGBA colour."));
        return;
      }
      const parts: string[] = [];
      for (let i = 0; i < bytes.length; i += 8192) {
        parts.push(String.fromCharCode(...bytes.subarray(i, i + 8192)));
      }
      resolve(btoa(parts.join("")));
    };
    reader.readAsArrayBuffer(file);
  });
}

async function showArtworkReview(
  submission?: portraitReview.Submission,
  correction?: portraitReview.Brief & { rejectedPrompt: string },
): Promise<void> {
  const panel = appRoot?.querySelector<HTMLElement>("#artwork-review");
  if (!panel) return;
  const companion = companions.find((item) => item.id === reviewCompanionId);
  const token = ++reviewRequest;
  panel.replaceChildren();
  if (!companion) {
    panel.textContent = "Choose a companion to review its artwork. No artwork is generated by this screen.";
    return;
  }
  const title = document.createElement("h2");
  title.textContent = `Artwork for ${companion.name}`;
  panel.append(title);
  if (!isDesktop) { panel.append("Artwork review is available in the installed desktop app."); return; }
  const status = document.createElement("p");
  status.textContent = "Checking stored artwork…";
  panel.append(status);
  try {
    const state = await invoke<ArtworkState>("artwork_state", {companionId: companion.id});
    if (token !== reviewRequest || !panel.isConnected) return;
    status.textContent = state.pending.length
      ? "Choose a stored proposal to inspect. Your current portrait stays unchanged until you approve."
      : "No pending artwork for this companion. Your portrait will not change without an explicit approval.";
    if (state.currentAssetId) {
      const current = document.createElement("p");
      current.textContent = "An approved portrait is currently in use. It will remain until you explicitly approve a replacement.";
      panel.append(current);
      const exports = document.createElement("div");
      exports.className = "chat-actions";
      const feedback = document.createElement("p");
      feedback.setAttribute("role", "status");
      const stop = document.createElement("button");
      stop.type = "button";
      stop.className = "secondary-button";
      stop.textContent = "Stop export";
      stop.hidden = true;
      stop.addEventListener("click", async () => {
        stop.disabled = true;
        try {
          const requested = await invoke<boolean>("export_stop");
          if (requested && !stop.hidden) feedback.textContent = "Stopping export…";
        } catch (error) {
          feedback.textContent = "Could not stop export. " + String(error);
        } finally {
          stop.disabled = false;
        }
      });
      for (const [format, label] of [["mp4", "Portrait motion · MP4"], ["obj", "Relief mesh · OBJ"]]) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "secondary-button";
        button.dataset.export = format;
        button.textContent = label;
        button.addEventListener("click", async () => {
          const buttons = exports.querySelectorAll<HTMLButtonElement>("[data-export]");
          buttons.forEach((node) => node.disabled = true);
          stop.hidden = false;
          feedback.textContent = "Exporting your approved portrait…";
          try {
            const path = await invoke<string>("portrait_export", { companionId: companion.id, format });
            feedback.textContent = "Saved to " + path;
          } catch (error) {
            feedback.textContent = "Export failed. " + String(error);
          } finally {
            stop.hidden = true;
            buttons.forEach((node) => node.disabled = false);
          }
        });
        exports.append(button);
      }
      exports.append(stop);
      panel.append(exports, feedback);
    }
    const latest = submission?.companionId === companion.id ? submission : undefined;
    const draft = correction ?? latest?.brief;
    let previewRequest = 0;
    for (const item of state.pending) {
      const submitted = latest?.assetId === item.assetId ? latest : undefined;
      const select = document.createElement("button");
      select.type = "button"; select.className = "secondary-button";
      select.textContent = "Open pending artwork preview" + (submitted ? " · Latest request" : "");
      select.setAttribute("aria-label", `Open artwork proposal for ${companion.name}${submitted ? " · Latest request" : ""}`);
      select.addEventListener("click", async () => {
        const slot = panel.querySelector<HTMLElement>("#artwork-preview");
        if (!slot) return;
        const sequence = ++previewRequest;
        const current = () => token === reviewRequest && sequence === previewRequest && slot.isConnected;
        slot.replaceChildren(); slot.textContent = "Validating image…";
        try {
          const [preview, approved] = await Promise.all([
            invoke<ArtworkPreview>("artwork_preview", {companionId: companion.id, assetId: item.assetId}),
            state.currentAssetId ? invoke<ArtworkPreview | null>("portrait_preview", {companionId: companion.id}).catch(() => null) : undefined,
          ]);
          if (!current()) return;
          if (preview.assetId !== item.assetId || (approved && approved.assetId !== state.currentAssetId)) {
            throw Error("Artwork changed. Reopen this companion’s review.");
          }
          const { intent, sourceNotes } = await portraitReview.compare(
            preview, state.revision, approved === null ? null : approved?.dataUri, submitted,
          );
          if (!current()) return;
          slot.replaceChildren();
          const image = document.createElement("img");
          image.src = preview.dataUri; image.alt = `Stored artwork proposal for ${companion.name}`;
          image.className = "artwork-full-preview";
          const caption = document.createElement("p");
          const when = Number.isFinite(preview.generatedUnix) && preview.generatedUnix > 0
            ? new Date(preview.generatedUnix * 1000).toLocaleString() : "Date unavailable";
          caption.textContent = `For ${companion.name} · ${preview.width} × ${preview.height} · Recorded ${when}`;
          slot.append(image, caption);
          const review = document.createElement("section");
          review.className = "native-tool";
          const heading = document.createElement("h3");
          heading.textContent = "Review the proposal against your brief";
          review.append(heading);
          const line = (value: string) => {
            const p = document.createElement("p");
            p.textContent = value;
            review.append(p);
          };
          if (approved) {
            const original = document.createElement("details");
            const summary = document.createElement("summary");
            summary.textContent = "Show current approved portrait";
            const source = document.createElement("img");
            source.src = approved.dataUri; source.alt = `Current approved portrait of ${companion.name}`;
            source.className = "artwork-full-preview";
            original.append(summary, source);
            review.append(original);
          }
          line("Proposal · " + intent.candidateNotes);
          if (sourceNotes) line("Approved portrait → proposal · " + sourceNotes);
          if (intent.referenceNotes) line("One-time reference → proposal · " + intent.referenceNotes);
          if (!submitted) line("Any one-time reference measurements are unavailable after leaving the original review.");
          for (const requirement of intent.requirements) {
            line(`${requirement.state} · ${requirement.label} · ${requirement.expected}`);
          }
          line("Measurements cannot confirm identity. Approve only after checking the subject, proportions, colours, style and exclusions.");
          slot.append(review);
          const actions = document.createElement("div"); actions.className = "chat-actions";
          const approve = document.createElement("button"); approve.className = "primary-button";
          approve.type = "button"; approve.textContent = "Approve as portrait";
          const reject = document.createElement("button"); reject.className = "secondary-button";
          reject.type = "button"; reject.textContent = "Reject artwork";
          const decide = async (command: "approve_artwork" | "reject_artwork") => {
            if (!current()) return;
            approve.disabled = true; reject.disabled = true;
            try {
              await invoke(command, {companionId: companion.id, assetId: item.assetId, expectedRevision: state.revision});
              toast(command === "approve_artwork" ? "Portrait approved and saved." : "Artwork rejected; portrait unchanged.");
              if (command === "reject_artwork" && current()) {
                await showArtworkReview(submitted ? undefined : latest, {
                  appearance: appearanceInput.value, style: styleInput.value, rejectedPrompt: preview.prompt,
                });
                return;
              }
              await refreshData(); renderShell();
            } catch (error) {
              toast(`Artwork decision failed: ${String(error)}`);
              approve.disabled = false; reject.disabled = false;
            }
          };
          approve.addEventListener("click", () => void decide("approve_artwork"));
          reject.addEventListener("click", () => void decide("reject_artwork"));
          actions.append(approve, reject); slot.append(actions);
        } catch (error) { if (current()) slot.textContent = `Artwork cannot be previewed: ${String(error)}`; }
      });
      panel.append(select);
    }
    const slot = document.createElement("div"); slot.id = "artwork-preview";
    panel.append(slot);
    if (state.canRollback) {
      const restore = document.createElement("button"); restore.type = "button";
      restore.className = "secondary-button"; restore.textContent = "Restore previous portrait";
      restore.addEventListener("click", async () => {
        restore.disabled = true;
        try {
          await invoke("restore_previous_portrait", {companionId: companion.id, expectedRevision: state.revision});
          toast("Previous portrait restored."); await refreshData(); renderShell();
        } catch (error) { toast(`Could not restore portrait: ${String(error)}`); restore.disabled = false; }
      });
      panel.append(restore);
    }

    const generator = document.createElement("section");
    generator.className = "artwork-generation native-tool";
    const generatorTitle = document.createElement("h3");
    generatorTitle.textContent = "Create a new artwork proposal";
    const generatorHelp = document.createElement("p");
    generatorHelp.textContent = "Describe the appearance and style. LAXII redraws the entire image. The approved portrait is used for comparison only. Reattach a reference and give permission for each guided attempt.";
    const appearanceLabel = document.createElement("label");
    appearanceLabel.textContent = "Appearance direction";
    appearanceLabel.htmlFor = "artwork-appearance";
    const appearanceInput = document.createElement("textarea");
    appearanceInput.id = "artwork-appearance";
    appearanceInput.rows = 4;
    appearanceInput.maxLength = 1200;
    appearanceInput.value = draft?.appearance ?? companion.appearance;
    const styleLabel = document.createElement("label");
    styleLabel.textContent = "Art style";
    styleLabel.htmlFor = "artwork-style";
    const styleInput = document.createElement("input");
    styleInput.id = "artwork-style";
    styleInput.type = "text";
    styleInput.maxLength = 120;
    styleInput.value = draft?.style ?? "Preserve the supplied subject, colors, proportions and style";
    const reference = document.createElement("div");
    reference.innerHTML = `<label>Optional reference image
      <input id="artwork-reference" type="file" accept="image/png,.png" aria-describedby="reference-help">
    </label>
    <p id="reference-help">Choose a still 8-bit RGB or RGBA PNG, 64–1024 pixels per side, up to 4 MiB.
      The image guides this proposal locally. The proposal records a file hash. BEAN LYF does not upload or keep a copy of your reference.
      Sampled colours and layout stay in memory for this review only.</p>
    <label hidden><span><input id="reference-consent" type="checkbox" autocomplete="off">
      I have permission to use this image and authorize it for this generation only.</span></label>
    <button id="reference-clear" type="button" class="secondary-button" hidden>Remove reference</button>`;
    const fileInput = reference.querySelector<HTMLInputElement>("#artwork-reference")!;
    const consent = reference.querySelector<HTMLInputElement>("#reference-consent")!;
    const clear = reference.querySelector<HTMLButtonElement>("#reference-clear")!;
    const generate = document.createElement("button");
    generate.id = "artwork-generate";
    generate.type = "button";
    generate.className = "primary-button";
    generate.textContent = "Generate artwork proposal";
    const cancel = document.createElement("button");
    cancel.id = "artwork-cancel";
    cancel.type = "button";
    cancel.className = "secondary-button";
    cancel.textContent = "Cancel generation";
    cancel.hidden = true;
    const generationStatus = document.createElement("p");
    generationStatus.id = "artwork-generation-status";
    generationStatus.setAttribute("role", "status");
    const actions = document.createElement("div");
    actions.className = "chat-actions";
    actions.append(generate, cancel);
    generator.append(generatorTitle, generatorHelp, appearanceLabel, appearanceInput,
      styleLabel, styleInput, reference, actions, generationStatus);
    if (correction) {
      // Historical prompts combine appearance, style and name. Keep them intact alongside any ongoing edits.
      const priorBrief = document.createElement("p");
      priorBrief.textContent = "Rejected proposal’s recorded brief · " + correction.rejectedPrompt;
      generatorHelp.after(priorBrief);
    }
    panel.append(generator);

    let imageRequestId = "";
    let cancelRequested = false;
    let authorized: File | undefined;
    let reader: FileReader | undefined;
    const selected = () => fileInput.files?.[0];
    const refreshReference = () => {
      const file = selected();
      const invalid = file && !allowedReference(file);
      consent.checked = false;
      authorized = undefined;
      consent.closest("label")!.hidden = !file || !!invalid;
      clear.hidden = !file;
      generate.disabled = !!file;
      generationStatus.textContent = invalid ? "Choose a nonempty PNG up to 4 MiB." : "";
    };
    fileInput.addEventListener("change", refreshReference);
    clear.addEventListener("click", () => { fileInput.value = ""; refreshReference(); });
    consent.addEventListener("change", () => {
      authorized = consent.checked ? selected() : undefined;
      generate.disabled = !!selected() && !authorized;
    });
    cancel.addEventListener("click", () => {
      cancelRequested = true;
      cancel.disabled = true;
      generationStatus.textContent = "Stopping artwork generation…";
      if (reader?.readyState === FileReader.LOADING) reader.abort();
      if (imageRequestId) void invoke("riishe_request", {
        method: "image.cancel", params: { request_id: imageRequestId },
      }).catch(() => undefined);
    });
    generate.addEventListener("click", () => void (async () => {
      const file = selected();
      if (generate.disabled || (file && (!allowedReference(file) || !consent.checked || authorized !== file))) return;
      generate.disabled = fileInput.disabled = consent.disabled = clear.disabled = true;
      appearanceInput.disabled = styleInput.disabled = true;
      cancel.hidden = false;
      cancel.disabled = false;
      cancelRequested = false;
      let completed: portraitReview.Submission | undefined;
      try {
        const brief = { appearance: appearanceInput.value, style: styleInput.value };
        const intent = portraitReview.begin(brief, state.revision, !!file);
        const request = {
          companion_id: companion.id, name: companion.name, ...brief,
          width: 512, height: 512, steps: 20, seed: 42,
        };
        type Accepted = {status: string; request_id?: string; error?: string};
        let accepted: Accepted;
        let guide: portraitReview.Submission["guide"];
        if (file) {
          generationStatus.textContent = "Checking your reference locally…";
          reader = new FileReader();
          const pngBase64 = await readReferencePng(file, reader);
          reader = undefined;
          const stillAuthorized = () => !cancelRequested && token === reviewRequest && panel.isConnected
            && selected() === file && authorized === file && consent.checked;
          if (!stillAuthorized()) return;
          guide = await portraitReview.sample("data:image/png;base64," + pngBase64);
          if (!stillAuthorized()) return;
          accepted = await invoke<Accepted>("reference_generate", { request, pngBase64, consent: true });
        } else {
          accepted = await invoke<Accepted>("riishe_request", { method: "image.generate.start", params: request });
        }
        if (accepted.status !== "accepted" || !accepted.request_id) {
          throw new Error(accepted.error || "Local artwork creation is not configured.");
        }
        imageRequestId = accepted.request_id;
        generationStatus.textContent = "Creating artwork locally…";
        if (cancelRequested) {
          await invoke("riishe_request", { method: "image.cancel", params: { request_id: imageRequestId } });
        }
        const deadline = Date.now() + 310000;
        let assetId: string | undefined;
        while (Date.now() < deadline) {
          if (token !== reviewRequest || !panel.isConnected) {
            cancelRequested = true;
            await invoke("riishe_request", { method: "image.cancel", params: { request_id: imageRequestId } });
            break;
          }
          const poll = await invoke<{status: string; events?: Array<{kind: string; asset_id?: string}>; error?: string}>("riishe_request", {
            method: "image.poll", params: { request_id: imageRequestId },
          });
          if (poll.status === "failed") throw new Error(poll.error || "Artwork generation failed.");
          if (poll.status === "cancelled") {
            generationStatus.textContent = "Artwork generation was cancelled.";
            break;
          }
          if ((poll.events ?? []).some((event) => event.kind === "progress")) {
            generationStatus.textContent = "Creating artwork locally…";
          }
          // The native queue drains events on poll and can finish just after sending its result.
          assetId ??= poll.events?.find(event => event.kind === "result")?.asset_id;
          if (poll.status === "completed") {
            if (!assetId) throw Error("LAXII returned no artwork to review.");
            completed = { companionId: companion.id, assetId, brief, intent, guide };
            generationStatus.textContent = "Artwork proposal saved. Open its preview before approving.";
            break;
          }
          if (cancelRequested) break;
          await new Promise((resolve) => setTimeout(resolve, 250));
        }
        if (!completed && !cancelRequested && Date.now() >= deadline) {
          throw new Error("Artwork generation exceeded the desktop time limit.");
        }
      } catch (error) {
        generationStatus.textContent = `Could not create artwork: ${String(error)}`;
      } finally {
        if (imageRequestId) {
          try { await invoke("riishe_request", { method: "image.close", params: { request_id: imageRequestId } }); }
          catch { /* Local job may already have closed after a disconnect. */ }
        }
        imageRequestId = "";
        reader = undefined;
        authorized = undefined;
        consent.checked = false;
        fileInput.disabled = consent.disabled = clear.disabled = false;
        appearanceInput.disabled = styleInput.disabled = false;
        generate.disabled = !!selected();
        cancel.hidden = true;
        if (cancelRequested && !completed) generationStatus.textContent = "Artwork generation was cancelled.";
        if (completed && token === reviewRequest && panel.isConnected) await showArtworkReview(completed);
      }
    })());
  } catch (error) { status.textContent = `Artwork is unavailable: ${String(error)}`; }
}

function bindCreateForm(): void {
  appRoot?.querySelector<HTMLElement>("#create-with-riishe")?.addEventListener("click", () => {
    if (activeChatId) { toast("Stop the current generation first."); return; }
    creationMode = true; proposedDraft = null; conversationId = crypto.randomUUID(); chatMessages = [];
    navigate("riishe");
  });
  const form = appRoot?.querySelector<HTMLFormElement>("#create-form");
  if (!form) return;
  const nameInput = form.elements.namedItem("name") as HTMLInputElement;
  const personalityInput = form.elements.namedItem("personality") as HTMLInputElement;
  const personalityFeedback = appRoot?.querySelector<HTMLElement>("#personality-feedback");
  const updatePersonalityPreview = () => {
    if (!personalityFeedback) return;
    const profile = analyzePersonality(personalityInput.value);
    const trait = profile.primaryTrait === "balanced" ? "balanced" : profile.primaryTrait;
    personalityFeedback.textContent = `Detected style: ${trait}. Their idle moments, greetings and reactions will follow this personality.`;
  };
  personalityInput.addEventListener("input", updatePersonalityPreview);
  updatePersonalityPreview();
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
        saveBrowserCompanions([next, ...companions.map((item) => ({ ...item, isActive: false }))]);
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

function openPetManager(go:Destination) {
  if(!hasStudio || companionSurface)return;
  destination=go;
  navigate("pets");
}

function navigate(page: Page): void {
  currentPage = page;
  renderShell();
  if (page === "collection" || page === "companions") void loadFreeCollection();
  if (page === "pet-life" || page === "pet-home") void loadPetLife();
}

function renderShell(): void {
  if (!appRoot) return;
  closeWorkspace?.();
  unmountManager?.();
  unmountManager=undefined;
  appRoot.innerHTML = workspaceEnabled
    ? workspaceFrame(currentPage,beanLyfAppIcon,()=>pageMarkup(activeCompanion()))
    : shellMarkup();
  if(workspaceEnabled) closeWorkspace=mountWorkspace(appRoot,currentPage, id=>navigate(id as Page),refreshData,toast,companions);
  bindShellEvents();
  if(currentPage==="pets" && hasStudio) {
    unmountManager=mountManager(appRoot.querySelector<HTMLElement>("#pet-manager")!,destination,async()=>{
      await refreshData();
      appRoot?.querySelector(".bean-workspace")?.dispatchEvent(new Event("bean-library-change"));
    },toast);
    destination="manager";
  }
  if (currentPage === "collection" || currentPage === "companions") bindFreeCollection();
  if (currentPage === "desktop") { bindDesktop(appRoot, isDesktop); bindProjects(appRoot, isDesktop); }
  if (currentPage === "library") bindKnowledge(appRoot, isDesktop);
  if (currentPage === "settings") {
    bindHardware(appRoot, isDesktop);
    bindRecovery(appRoot, isDesktop);
  }
  if (currentPage === "pet-life") bindPetLife();
  if (currentPage === "pet-home") bindPetHome();
  if (currentPage === "creator-studio") {
    const page = appRoot.querySelector<HTMLElement>("#page-content");
    if (page) void bindCreatorStudio(page, toast, () => navigate("my-characters"));
  }
  if (currentPage === "my-characters") {
    const page = appRoot.querySelector<HTMLElement>("#page-content");
    if (page) void bindMyCharacters(page, toast, (profile) => {
      prepareCreatorEdit(profile);
      navigate("creator-studio");
    }, () => {
      prepareCreatorEdit(null);
      navigate("creator-studio");
    });
  }
  if (currentPage === "gallery") {
    const page = appRoot.querySelector<HTMLElement>("#page-content");
    if (page) void bindCreatorGallery(page, companions, isDesktop, invoke, toast);
  }
  const workflowRoot = appRoot.querySelector<HTMLElement>("#page-content");
  if (workflowRoot && ["creator-studio", "my-characters", "gallery", "pet-home"].includes(currentPage)) {
    mountWorkflowPanels(workflowRoot, currentPage, toast);
  }
}


function companionWindowMarkup(active: Companion | undefined): string {
  if (!active) return `<div class="companion-window empty-companion"><div class="companion-window-top"><span>BEAN LYF</span><button data-close aria-label="Close">×</button></div><div class="empty-symbol">✳</div><h2>Your companion is waiting.</h2><button class="companion-pill" data-open-main>Create a companion</button></div>`;
  return `<div class="companion-window" data-companion-id="${escapeHtml(active.id)}" data-name="${escapeHtml(active.name)}" data-personality="${escapeHtml(active.personality)}" data-resting="${active.resting ? "true" : "false"}" data-interaction-count="${active.interactionCount}" style="--creature-accent:${safeAccent(active.accent)}">
    <section class="companion-presence">
      <div class="companion-bubble" id="companion-bubble" aria-live="polite">I am happy to be here with you.</div>
      <button class="floating-creature-button" id="floating-creature" data-portrait="${escapeHtml(active.id)}" aria-label="Open chat with ${escapeHtml(active.name)}" aria-describedby="companion-bubble">${avatarMarkup(active.accent, "floating", active.id, active.name)}</button>
      <div class="agent-dock">
        <div class="agent-drag" data-tauri-drag-region title="Drag to move">
          <span data-tauri-drag-region>${escapeHtml(active.name)}</span>
          <small data-art-source data-tauri-drag-region>Starter art</small>
          <span data-task-label role="status" data-tauri-drag-region></span>
        </div>
        <progress data-task-progress aria-label="Task progress" hidden></progress>
        <div class="agent-actions" role="group" aria-label="Companion controls">
          <button type="button" data-chat aria-controls="imagination-cloud" aria-expanded="false">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 4h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-9l-6 4v-4a2 2 0 0 1-1-2V6a2 2 0 0 1 2-2Z"/><path d="M8 9h8M8 13h5"/></svg>Chat</button>
          <button type="button" data-voice aria-controls="voice-sheet" aria-expanded="false">
            <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="2" width="6" height="13" rx="3"/><path d="M5 10a7 7 0 0 0 14 0M12 17v5M9 22h6"/></svg>Voice</button>
          <button type="button" data-stop disabled>
            <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="5" width="14" height="14" rx="3" fill="currentColor"/></svg>Stop</button>
          <div class="window-controls">
          <details class="companion-menu">
            <summary aria-label="More pet actions" title="More">⋯</summary>
            <div class="companion-menu-items">
              <button class="companion-pill" type="button" data-pet>♡ Say hello</button>
              <label class="cue-preview" hidden><select data-expression aria-label="Preview an expression"></select></label>
              <button type="button" data-cloud-toggle aria-label="Open Imagination Cloud" aria-controls="imagination-cloud" aria-expanded="false">Open Imagination Cloud</button>
              <button type="button" data-open-section="desktop">Desktop actions</button>
              <button type="button" data-open-section="settings">Settings</button>
              <button type="button" data-through>Click through · restore in Settings</button>
              <button type="button" data-top-toggle aria-pressed="${localStatus?.companionAlwaysOnTop !== false}">Stay on top: ${localStatus?.companionAlwaysOnTop !== false ? "On" : "Off"}</button>
              <button type="button" data-open-main>Open BEAN LYF</button>
              <button type="button" data-close>Hide companion</button>
            </div>
          </details>
          </div>
        </div>
        <section class="voice-sheet" id="voice-sheet" hidden aria-label="GANZII voice">
          <header><strong>GANZII · Voice</strong><button type="button" data-voice-close aria-label="Close voice controls">×</button></header>
          <label>Language<select data-language>
            <option value="auto">Detect language</option><option value="en">English</option><option value="ta">தமிழ் · Tamil</option>
            <option value="hi">हिन्दी · Hindi</option><option value="ml">മലയാളം · Malayalam</option>
            <option value="te">తెలుగు · Telugu</option><option value="kn">ಕನ್ನಡ · Kannada</option>
          </select></label>
          <p data-voice-status role="status">Record up to 30 seconds on this device. Review the text before sending.</p>
          <div><button type="button" data-record>Record</button><button type="button" data-speak>Read last reply</button></div>
          <details data-hands-free>
            <summary>Hands-free conversation</summary>
            <p>RIISHE answers each recording aloud without review. The mic restarts after each reply. Local chat only, with no saved history or desktop actions.</p>
            <p>Ends after six replies, five minutes or ten seconds of silence. Use Stop or Escape at any time.</p>
            <button type="button" data-converse>Start hands-free</button>
          </details>
        </section>
      </div>
    </section>
    <section class="imagination-cloud" id="imagination-cloud" aria-label="Imagination Cloud personal assistant" hidden>
      <header class="imagination-cloud-header">
        <div class="imagination-cloud-title"><span class="cloud-sparkle">✧</span><div><strong>Imagination Cloud</strong><small>Local specialist · Personal assistant</small></div></div>
        <div class="imagination-cloud-controls">
          <button type="button" data-cloud-settings-toggle aria-label="Cloud settings" aria-expanded="false" title="Settings">⚙</button>
          <button type="button" data-cloud-history title="Saved conversations">◷</button>
          <button type="button" data-cloud-new title="New conversation">＋</button>
          <button type="button" data-cloud-close aria-label="Close Imagination Cloud" title="Close">×</button>
        </div>
      </header>
      <div class="cloud-settings" id="cloud-settings" hidden>
        <div class="cloud-settings-heading">Cloud preferences</div>
        <label><input type="checkbox" data-cloud-setting="openOnPetClick" checked> Open when I click my pet</label>
        <label><input type="checkbox" data-cloud-setting="historyConsent"> Save conversation history on this device</label>
        <label><input type="checkbox" data-cloud-setting="closeOnBlur" checked> Collapse when I click away</label>
        <label class="cloud-side-setting">Chat position <select data-cloud-setting="preferredSide"><option value="auto">Automatic</option><option value="left">Left of pet</option><option value="right">Right of pet</option></select></label>
        <small>Preferences stay on this device. Chat history is off until you enable it.</small>
      </div>
      <div class="cloud-history" id="cloud-history" hidden aria-label="Saved conversations"></div>
      <label class="cloud-specialist-label" for="cloud-specialist">Choose your assistant</label>
      <select id="cloud-specialist" aria-describedby="cloud-specialist-status"><option value="RIISHE">RIISHE · conversation and reasoning</option></select>
      <small class="cloud-specialist-status" id="cloud-specialist-status">Checking verified local specialist routes…</small>
      <p class="cloud-status" id="cloud-status" role="status">Preparing your private assistant…</p>
      <div class="cloud-messages" id="cloud-messages" aria-live="polite" aria-relevant="additions text"><div class="cloud-empty">A little cloud for big ideas. Choose an assistant and ask away.</div></div>
      <form class="cloud-compose" id="cloud-form">
        <label class="visually-hidden" for="cloud-prompt">Message your personal assistant</label>
        <textarea id="cloud-prompt" rows="2" maxlength="14000" required placeholder="Ask anything, imagine something, or tell me what you need…"></textarea>
        <div class="cloud-compose-footer"><small>Private local conversation</small><div><button class="cloud-stop" id="cloud-stop" type="button" disabled>Stop</button><button class="cloud-send" id="cloud-send" type="submit">Send <span>→</span></button></div></div>
      </form>
    </section>
  </div>`;
}

async function renderCompanionWindow(): Promise<void> {
  await refreshData();
  await loadFreeCollection();
  const active = activeCompanion();
  if (!appRoot) return;
  appRoot.innerHTML = companionWindowMarkup(active);
  void renderApprovedPortraits();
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
  appRoot.querySelectorAll<HTMLButtonElement>("[data-open-section]").forEach((button) => {
    button.addEventListener("click", () => {
      if (isDesktop) void invoke("open_main_window", { page: button.dataset.openSection });
    });
  });
  appRoot.querySelector<HTMLButtonElement>("[data-top-toggle]")?.addEventListener("click", async (event) => {
    const button = event.currentTarget as HTMLButtonElement;
    const enabled = button.getAttribute("aria-pressed") !== "true";
    if (!isDesktop) return;
    try {
      await invoke("set_companion_always_on_top", { enabled });
      button.setAttribute("aria-pressed", String(enabled));
      button.textContent = `Stay on top: ${enabled ? "On" : "Off"}`;
    } catch (error) { toast(`Couldn't save companion window setting: ${String(error)}`); }
  });
  if (active) {
    document.title = `${active.name} · BEAN LYF`;
    bindCompanionControls(appRoot.querySelector<HTMLElement>(".companion-window")!, isDesktop);
    if(studioPet?.id===active.id && !active.resting && typeof followDesktop==="function")
      followDesktop(appRoot.querySelector<HTMLElement>(".companion-window")!, active.id, studioPet.config, toast);
    if(hasStudio) void bindPetToolbar(appRoot.querySelector<HTMLElement>(".companion-window")!,toast).catch(error=>toast(String(error)));
  }
}

async function start(): Promise<void> {
  if(typeof installEffects==="function") installEffects(document.body);
  if(hasStudio) initPetDesktop();
  if (companionSurface) {
    await renderCompanionWindow();
    return;
  }

  // Paint a usable local shell before waiting for SQLite/native startup calls.
  // Slow or temporarily unavailable local storage must never leave Android on a
  // blank WebView surface while the app is otherwise alive.
  renderShell();

  try {
    await refreshData();
    await loadFreeCollection();
  } catch (error) {
    toast(`Local data could not be loaded: ${String(error)}`);
  }

  // A fast click during native startup must not discard the draft.
  if (!workspaceEnabled || currentPage==="home") renderShell();
}

window.addEventListener("bean-pet-portraits",event=>{
  const id=(event as CustomEvent<string>).detail;
  if(!hasStudio || companionSurface || !companions.some(item=>item.id===id)) return;
  reviewCompanionId=id;
  navigate("companions");
  appRoot?.querySelector("#artwork-review")?.scrollIntoView({block:"start"});
});
window.addEventListener("bean-pet-update",()=>{
  // Leave an open editor, chat or confirmation intact. Revision checks guard
  // these views if the floating window changes the same settings.
  if (currentPage==="pets" && appRoot?.querySelector(".pm-grid") && !document.querySelector("dialog[open]")) {
    openPetManager("manager");
  }
});
window.addEventListener("bean-open-pets",()=>openPetManager("manager"));
window.addEventListener("bean-edit-pet",()=>openPetManager("edit"));
window.addEventListener("bean-open-create",()=>navigate("create"));
window.addEventListener("bean-delete-pet",()=>openPetManager("delete"));
window.addEventListener("bean-open-desktop", () => { if (!companionSurface) navigate("desktop"); });
window.addEventListener("bean-open-riishe", () => { if (!companionSurface) navigate("riishe"); });
window.addEventListener("bean-open-settings", () => { if (!companionSurface) navigate("settings"); });
void start();
