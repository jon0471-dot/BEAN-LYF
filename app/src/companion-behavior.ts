import { invoke, isTauri } from "@tauri-apps/api/core";
import "./companion-behavior.css";

type CompanionMood = "idle" | "happy" | "sleeping";

const app = document.querySelector<HTMLElement>("#app");
if (!app) throw new Error("BEAN LYF companion root is missing");
const isDesktop = isTauri();
const initialized = new WeakSet<HTMLElement>();

function updateBrowserCompanion(id: string, update: (item: Record<string, unknown>) => Record<string, unknown>): void {
  const raw = localStorage.getItem("bean-lyf-companions");
  const records = raw ? JSON.parse(raw) as Array<Record<string, unknown>> : [];
  if (!Array.isArray(records)) throw new Error("Companion preview data is invalid");
  const index = records.findIndex((item) => item.id === id);
  if (index < 0) throw new Error("Companion identity was not found");
  records[index] = update(records[index]);
  localStorage.setItem("bean-lyf-companions", JSON.stringify(records));
}

function attachLivingBehaviour(): void {
  const surface = app?.querySelector<HTMLElement>(".companion-window");
  if (!surface || initialized.has(surface) || surface.classList.contains("empty-companion")) return;
  initialized.add(surface);

  const bubble = surface.querySelector<HTMLElement>("#companion-bubble");
  const creature = surface.querySelector<HTMLButtonElement>("#floating-creature");
  const petButton = surface.querySelector<HTMLButtonElement>("[data-pet]");
  const actions = surface.querySelector<HTMLElement>(".companion-window-actions");
  const companionId = surface.dataset.companionId;
  if (!bubble || !creature || !petButton || !actions || !companionId) return;

  let mood: CompanionMood = surface.dataset.resting === "true" ? "sleeping" : "idle";
  let moodReset: number | undefined;
  const eyes = Array.from(creature.querySelectorAll<HTMLElement>(".creature-eye"));

  const setBubble = (message: string): void => {
    bubble.textContent = message;
    bubble.classList.remove("bubble-pop");
    void bubble.offsetWidth;
    bubble.classList.add("bubble-pop");
  };

  const setMood = (next: CompanionMood): void => {
    mood = next;
    surface.dataset.mood = mood;
    surface.dataset.resting = String(mood === "sleeping");
    const sleeping = mood === "sleeping";
    petButton.textContent = sleeping ? "♡ Wake up" : "♡ Say hello";
    petButton.setAttribute("aria-label", sleeping ? "Wake companion" : "Say hello to companion");
    const napButton = actions.querySelector<HTMLButtonElement>("[data-mood-toggle]");
    napButton?.setAttribute("aria-pressed", String(sleeping));
    if (napButton) {
      napButton.textContent = sleeping ? "Wake" : "Nap";
      napButton.setAttribute("aria-label", sleeping ? "Wake companion" : "Put companion to sleep");
    }
  };

  const persistResting = async (resting: boolean): Promise<void> => {
    if (isDesktop) {
      await invoke("set_companion_resting", { id: companionId, resting });
    } else {
      updateBrowserCompanion(companionId, (item) => ({ ...item, resting }));
    }
    surface.dataset.resting = String(resting);
  };

  const recordInteraction = async (): Promise<void> => {
    if (isDesktop) {
      await invoke("record_companion_interaction", { id: companionId });
    } else {
      updateBrowserCompanion(companionId, (item) => ({
        ...item,
        resting: false,
        interactionCount: (Number.isSafeInteger(item.interactionCount) && Number(item.interactionCount) >= 0 ? Number(item.interactionCount) : 0) + 1,
        lastInteractedAt: new Date().toISOString(),
      }));
    }
    const count = Number(surface.dataset.interactionCount ?? "0");
    surface.dataset.interactionCount = String(Number.isSafeInteger(count) && count >= 0 ? count + 1 : 1);
  };

  const react = async (): Promise<void> => {
    window.clearTimeout(moodReset);
    try {
      await recordInteraction();
      if (mood === "sleeping") {
        setMood("idle");
        setBubble("I'm awake. Hello again!");
        return;
      }
      setMood("happy");
      setBubble("A tiny bounce, just for you.");
      creature.classList.remove("bounce");
      void creature.offsetWidth;
      creature.classList.add("bounce");
      moodReset = window.setTimeout(() => {
        if (mood === "happy") setMood("idle");
      }, 1500);
    } catch {
      setBubble("I couldn't save that interaction. Please try again.");
    }
  };

  const napButton = document.createElement("button");
  napButton.type = "button";
  napButton.className = "companion-pill living-mood-toggle";
  napButton.dataset.moodToggle = "true";
  napButton.textContent = "Nap";
  napButton.setAttribute("aria-label", "Put companion to sleep");
  napButton.setAttribute("aria-pressed", "false");
  petButton.insertAdjacentElement("afterend", napButton);
  setMood(mood);
  setBubble(mood === "sleeping" ? "Taking a quiet little nap. Wake me when you need me." : "Tap me for a little hello.");

  petButton.addEventListener("click", () => { void react(); });
  creature.addEventListener("click", () => { void react(); });
  napButton.addEventListener("click", async () => {
    window.clearTimeout(moodReset);
    const resting = mood !== "sleeping";
    try {
      await persistResting(resting);
      setMood(resting ? "sleeping" : "idle");
      setBubble(resting ? "Taking a quiet little nap. Wake me when you need me." : "Rest time is over. I'm here!");
    } catch {
      setBubble("I couldn't save that change. Please try again.");
    }
  });

  surface.addEventListener("pointermove", (event: PointerEvent) => {
    if (mood === "sleeping" || eyes.length === 0) return;
    const bounds = creature.getBoundingClientRect();
    if (bounds.width <= 0 || bounds.height <= 0) return;
    const centerX = bounds.left + bounds.width / 2;
    const centerY = bounds.top + bounds.height / 2;
    const x = Math.max(-1, Math.min(1, (event.clientX - centerX) / (bounds.width / 2)));
    const y = Math.max(-1, Math.min(1, (event.clientY - centerY) / (bounds.height / 2)));
    const offsetX = Math.round(x * 2.2 * 10) / 10;
    const offsetY = Math.round(y * 1.6 * 10) / 10;
    for (const eye of eyes) eye.style.translate = `${offsetX}px ${offsetY}px`;
  });

  surface.addEventListener("pointerleave", () => {
    for (const eye of eyes) eye.style.translate = "0 0";
  });
}

const observer = new MutationObserver(attachLivingBehaviour);
observer.observe(app, { childList: true, subtree: true });
attachLivingBehaviour();
