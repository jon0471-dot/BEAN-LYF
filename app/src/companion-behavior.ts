import "./companion-behavior.css";

type CompanionMood = "idle" | "happy" | "sleeping";

const app = document.querySelector<HTMLElement>("#app");
if (!app) throw new Error("BEAN LYF companion root is missing");

const initialized = new WeakSet<HTMLElement>();

function attachLivingBehaviour(): void {
  const surface = app?.querySelector<HTMLElement>(".companion-window");
  if (!surface || initialized.has(surface) || surface.classList.contains("empty-companion")) return;
  initialized.add(surface);

  const bubble = surface.querySelector<HTMLElement>("#companion-bubble");
  const creature = surface.querySelector<HTMLButtonElement>("#floating-creature");
  const petButton = surface.querySelector<HTMLButtonElement>("[data-pet]");
  const actions = surface.querySelector<HTMLElement>(".companion-window-actions");
  if (!bubble || !creature || !petButton || !actions) return;

  let mood: CompanionMood = "idle";
  let moodReset: number | undefined;
  const eyes = Array.from(creature.querySelectorAll<HTMLElement>(".creature-eye"));

  bubble.textContent = "Tap me for a little hello.";
  surface.dataset.mood = mood;

  const setBubble = (message: string): void => {
    bubble.textContent = message;
    bubble.classList.remove("bubble-pop");
    void bubble.offsetWidth;
    bubble.classList.add("bubble-pop");
  };

  const setMood = (next: CompanionMood): void => {
    mood = next;
    surface.dataset.mood = mood;
    const sleeping = mood === "sleeping";
    petButton.textContent = sleeping ? "♡ Wake up" : "♡ Say hello";
    petButton.setAttribute("aria-label", sleeping ? "Wake companion" : "Say hello to companion");
    const napButton = actions.querySelector<HTMLButtonElement>("[data-mood-toggle]");
    napButton?.setAttribute("aria-pressed", String(sleeping));
    if (napButton) napButton.textContent = sleeping ? "Wake" : "Nap";
  };

  const react = (): void => {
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
    window.clearTimeout(moodReset);
    moodReset = window.setTimeout(() => {
      if (mood === "happy") setMood("idle");
    }, 1500);
  };

  const napButton = document.createElement("button");
  napButton.type = "button";
  napButton.className = "companion-pill living-mood-toggle";
  napButton.dataset.moodToggle = "true";
  napButton.textContent = "Nap";
  napButton.setAttribute("aria-label", "Put companion to sleep");
  napButton.setAttribute("aria-pressed", "false");
  petButton.insertAdjacentElement("afterend", napButton);

  petButton.addEventListener("click", react);
  creature.addEventListener("click", react);
  napButton.addEventListener("click", () => {
    window.clearTimeout(moodReset);
    if (mood === "sleeping") {
      setMood("idle");
      setBubble("Rest time is over. I'm here!");
    } else {
      setMood("sleeping");
      setBubble("Taking a quiet little nap. Wake me when you need me.");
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
