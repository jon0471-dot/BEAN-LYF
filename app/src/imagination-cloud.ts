import { invoke, isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { LogicalPosition, LogicalSize } from "@tauri-apps/api/dpi";

type CloudSide = "left" | "right";
type CloudSettings = {
  openOnPetClick: boolean;
  historyConsent: boolean;
  closeOnBlur: boolean;
  preferredSide: "auto" | CloudSide;
};
type CloudMessage = { role: "user" | "assistant"; content: string };
type CloudReply = {
  status: string;
  error?: string;
  reason?: string;
  available?: boolean;
  operational?: boolean;
  provider_remote?: boolean;
  request_id?: string;
  events?: Array<{ kind: string; text: string }>;
  has_more?: boolean;
  conversations?: Array<{ conversation_id: string; message_count: number }>;
  messages?: Array<{ role: string; content: string }>;
};

const root = document.querySelector<HTMLElement>("#app");
const desktop = isTauri();
const settingsKey = "bean-lyf-imagination-cloud-settings";
const defaults: CloudSettings = {
  openOnPetClick: true,
  historyConsent: false,
  closeOnBlur: true,
  preferredSide: "auto",
};

function readSettings(): CloudSettings {
  try {
    const stored = JSON.parse(localStorage.getItem(settingsKey) ?? "{}") as Partial<CloudSettings>;
    return {
      openOnPetClick: typeof stored.openOnPetClick === "boolean" ? stored.openOnPetClick : defaults.openOnPetClick,
      historyConsent: typeof stored.historyConsent === "boolean" ? stored.historyConsent : defaults.historyConsent,
      closeOnBlur: typeof stored.closeOnBlur === "boolean" ? stored.closeOnBlur : defaults.closeOnBlur,
      preferredSide: stored.preferredSide === "left" || stored.preferredSide === "right" ? stored.preferredSide : "auto",
    };
  } catch {
    return { ...defaults };
  }
}

let settings = readSettings();
let conversationId = crypto.randomUUID();
let messages: CloudMessage[] = [];
let activeRequestId = "";
let lastSide: CloudSide = "right";
let unlistenFocus: (() => void) | undefined;
const attached = new WeakSet<HTMLElement>();

function saveSettings(): void {
  try { localStorage.setItem(settingsKey, JSON.stringify(settings)); } catch { /* storage can be disabled */ }
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), Math.max(min, max));
}

async function resizeCompanion(expanded: boolean, sideHint?: CloudSide): Promise<CloudSide> {
  if (!desktop) return settings.preferredSide === "left" ? "left" : "right";
  const windowHandle = getCurrentWindow();
  const values = await Promise.all([
    windowHandle.outerPosition(),
    windowHandle.outerSize(),
    windowHandle.scaleFactor(),
    windowHandle.currentMonitor(),
  ]);
  const position = values[0];
  const size = values[1];
  const scale = values[2];
  const monitor = values[3];
  const logicalWidth = expanded ? 740 : 340;
  const logicalHeight = expanded ? 560 : 390;
  const targetWidth = Math.round(logicalWidth * scale);
  const targetHeight = Math.round(logicalHeight * scale);
  const monitorLeft = monitor ? monitor.position.x : 0;
  const monitorTop = monitor ? monitor.position.y : 0;
  const monitorRight = monitor ? monitor.position.x + monitor.size.width : Math.max(position.x + targetWidth, targetWidth);
  const monitorBottom = monitor ? monitor.position.y + monitor.size.height : Math.max(position.y + targetHeight, targetHeight);
  let side: CloudSide = sideHint ?? lastSide;
  if (expanded) {
    if (settings.preferredSide === "left" || settings.preferredSide === "right") {
      side = settings.preferredSide;
    } else {
      const needed = Math.max(0, targetWidth - size.width);
      const leftRoom = position.x - monitorLeft;
      const rightRoom = monitorRight - (position.x + size.width);
      side = leftRoom >= needed + 16 ? "left" : rightRoom >= needed + 16 ? "right" : leftRoom >= rightRoom ? "left" : "right";
    }
  }
  const proposedX = side === "left" ? position.x + size.width - targetWidth : position.x;
  const proposedY = position.y;
  const x = clamp(proposedX, monitorLeft, monitorRight - targetWidth);
  const y = clamp(proposedY, monitorTop, monitorBottom - targetHeight);
  await windowHandle.setSize(new LogicalSize(logicalWidth, logicalHeight));
  await windowHandle.setPosition(new LogicalPosition(x / scale, y / scale));
  return side;
}

function renderMessages(): void {
  const panel = root?.querySelector<HTMLElement>("#cloud-messages");
  if (!panel) return;
  panel.replaceChildren();
  if (!messages.length) {
    const empty = document.createElement("div");
    empty.className = "cloud-empty";
    empty.textContent = "A little cloud for big ideas. Ask RIISHE anything.";
    panel.append(empty);
    return;
  }
  for (const entry of messages) {
    const bubble = document.createElement("div");
    bubble.className = "cloud-message " + entry.role;
    bubble.textContent = entry.content || (entry.role === "assistant" ? "Thinking…" : "");
    bubble.setAttribute("aria-label", entry.role === "user" ? "Your message" : "RIISHE response");
    panel.append(bubble);
  }
  panel.scrollTop = panel.scrollHeight;
}

function setStatus(message: string): void {
  const status = root?.querySelector<HTMLElement>("#cloud-status");
  if (status) status.textContent = message;
}

async function request(method: string, params: Record<string, unknown> = {}): Promise<CloudReply> {
  if (!desktop) return { status: "unavailable", error: "The local assistant is available in the installed BEAN LYF desktop app." };
  return invoke<CloudReply>("riishe_request", { method, params });
}

async function checkAssistant(): Promise<void> {
  try {
    const result = await request("status");
    if (result.provider_remote) {
      setStatus("This assistant uses local inference on this device.");
    } else if (result.available && result.operational) {
      setStatus("I'm here. What would you like to work on?");
    } else if (result.available) {
      setStatus("RIISHE is configured; a successful local reply is still needed to verify it.");
    } else {
      setStatus(result.reason ?? result.error ?? "Local RIISHE setup is needed before replies can be generated.");
    }
  } catch (error) {
    setStatus("RIISHE could not be reached: " + String(error));
  }
}

async function openCloud(surface: HTMLElement): Promise<void> {
  const panel = surface.querySelector<HTMLElement>("#imagination-cloud");
  const toggle = surface.querySelector<HTMLButtonElement>("[data-cloud-toggle]");
  if (!panel || surface.classList.contains("cloud-open")) return;
  try {
    lastSide = await resizeCompanion(true);
  } catch (error) {
    setStatus("Could not expand the companion window: " + String(error));
    return;
  }
  surface.dataset.cloudSide = lastSide;
  panel.hidden = false;
  surface.classList.add("cloud-open");
  toggle?.setAttribute("aria-expanded", "true");
  toggle?.setAttribute("aria-label", "Close Imagination Cloud");
  void checkAssistant();
  root?.querySelector<HTMLTextAreaElement>("#cloud-prompt")?.focus();
}

async function closeCloud(surface: HTMLElement): Promise<void> {
  const panel = surface.querySelector<HTMLElement>("#imagination-cloud");
  const toggle = surface.querySelector<HTMLButtonElement>("[data-cloud-toggle]");
  if (!panel || !surface.classList.contains("cloud-open")) return;
  panel.hidden = true;
  surface.classList.remove("cloud-open");
  const settingsPanel = surface.querySelector<HTMLElement>("#cloud-settings");
  const historyPanel = surface.querySelector<HTMLElement>("#cloud-history");
  if (settingsPanel) settingsPanel.hidden = true;
  if (historyPanel) historyPanel.hidden = true;
  surface.querySelector<HTMLButtonElement>("[data-cloud-settings-toggle]")?.setAttribute("aria-expanded", "false");
  toggle?.setAttribute("aria-expanded", "false");
  toggle?.setAttribute("aria-label", "Open Imagination Cloud");
  try {
    await resizeCompanion(false, lastSide);
  } catch (error) {
    setStatus("Could not collapse the companion window: " + String(error));
  }
}

function bindSettings(surface: HTMLElement): void {
  const panel = surface.querySelector<HTMLElement>("#cloud-settings");
  const button = surface.querySelector<HTMLButtonElement>("[data-cloud-settings-toggle]");
  button?.addEventListener("click", () => {
    if (!panel) return;
    panel.hidden = !panel.hidden;
    button.setAttribute("aria-expanded", String(!panel.hidden));
  });
  surface.querySelectorAll<HTMLInputElement | HTMLSelectElement>("[data-cloud-setting]").forEach((control) => {
    const key = control.dataset.cloudSetting as keyof CloudSettings | undefined;
    if (!key) return;
    const initial = settings[key];
    if (control instanceof HTMLInputElement) control.checked = Boolean(initial);
    else control.value = String(initial);
    control.addEventListener("change", () => {
      if (key === "preferredSide") {
        settings.preferredSide = (control as HTMLSelectElement).value as CloudSettings["preferredSide"];
        saveSettings();
        if (surface.classList.contains("cloud-open")) {
          void resizeCompanion(true).then((side) => {
            lastSide = side;
            surface.dataset.cloudSide = side;
          });
        }
        return;
      }
      (settings as unknown as Record<string, boolean>)[key] = (control as HTMLInputElement).checked;
      saveSettings();
    });
  });
}

async function showSavedConversations(surface: HTMLElement): Promise<void> {
  const panel = surface.querySelector<HTMLElement>("#cloud-history");
  if (!panel) return;
  if (!settings.historyConsent) {
    setStatus("Enable conversation history in Cloud settings before opening saved conversations.");
    return;
  }
  panel.replaceChildren();
  const loading = document.createElement("p");
  loading.textContent = "Loading saved conversations…";
  panel.append(loading);
  panel.hidden = false;
  try {
    const result = await request("history.list", { history_consent: true });
    panel.replaceChildren();
    if (result.status !== "success") {
      setStatus(result.error ?? "Saved conversations are unavailable.");
      return;
    }
    const entries = result.conversations ?? [];
    if (!entries.length) {
      const empty = document.createElement("p");
      empty.textContent = "No saved conversations yet.";
      panel.append(empty);
      return;
    }
    for (const entry of entries) {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = "Conversation · " + entry.message_count + " messages";
      button.addEventListener("click", async () => {
        if (activeRequestId) {
          setStatus("Stop the current reply before changing conversations.");
          return;
        }
        try {
          const history = await request("history.get", {
            conversation_id: entry.conversation_id,
            history_consent: true,
          });
          if (history.status !== "success") {
            setStatus(history.error ?? "Conversation could not be loaded.");
            return;
          }
          conversationId = entry.conversation_id;
          messages = (history.messages ?? [])
            .filter((item) => item.role === "user" || item.role === "assistant")
            .map((item) => ({ role: item.role as CloudMessage["role"], content: item.content }));
          renderMessages();
          panel.hidden = true;
          setStatus("Saved conversation opened.");
        } catch (error) {
          setStatus("Saved conversation could not be opened: " + String(error));
        }
      });
      panel.append(button);
    }
  } catch (error) {
    panel.replaceChildren();
    setStatus("Saved conversations unavailable: " + String(error));
  }
}

function bindChat(surface: HTMLElement): void {
  const form = surface.querySelector<HTMLFormElement>("#cloud-form");
  const prompt = surface.querySelector<HTMLTextAreaElement>("#cloud-prompt");
  const send = surface.querySelector<HTMLButtonElement>("#cloud-send");
  const stop = surface.querySelector<HTMLButtonElement>("#cloud-stop");
  if (!form || !prompt || !send || !stop) return;

  stop.addEventListener("click", async () => {
    if (!activeRequestId) return;
    try { await request("chat.cancel", { request_id: activeRequestId }); } catch { /* worker may already have stopped */ }
  });

  surface.querySelector<HTMLButtonElement>("[data-cloud-history]")?.addEventListener("click", () => {
    void showSavedConversations(surface);
  });

  surface.querySelector<HTMLButtonElement>("[data-cloud-new]")?.addEventListener("click", async () => {
    if (activeRequestId) {
      setStatus("Finish or stop the current reply before starting a new conversation.");
      return;
    }
    const previous = conversationId;
    messages = [];
    conversationId = crypto.randomUUID();
    renderMessages();
    try { await request("context.clear", { conversation_id: previous }); } catch { /* in-memory context is disposable */ }
    setStatus("A fresh conversation is ready.");
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (activeRequestId) return;
    const message = prompt.value.trim();
    if (!message || message.length > 60000) return;
    send.disabled = true;
    prompt.disabled = true;
    try {
      const started = await request("chat.start", {
        conversation_id: conversationId,
        prompt: message,
        history_consent: settings.historyConsent,
      });
      if (started.status !== "accepted" || !started.request_id) {
        setStatus(started.error ?? "RIISHE could not start this reply.");
        return;
      }
      const requestId = started.request_id;
      activeRequestId = requestId;
      messages.push({ role: "user", content: message }, { role: "assistant", content: "" });
      if (messages.length > 32) messages = messages.slice(-32);
      prompt.value = "";
      renderMessages();
      stop.disabled = false;
      for (let count = 0; count < 1800 && activeRequestId === requestId; count += 1) {
        const result = await request("chat.poll", { request_id: requestId });
        if (activeRequestId !== requestId) break;
        for (const event of result.events ?? []) {
          if (event.kind === "token" && messages.length) {
            messages[messages.length - 1].content += event.text;
            renderMessages();
          }
        }
        if (result.status !== "running" && !result.has_more) {
          if (result.status === "completed") setStatus("Reply complete.");
          else setStatus(result.error ?? "RIISHE could not complete that reply.");
          break;
        }
        await new Promise((resolve) => window.setTimeout(resolve, 250));
      }
    } catch (error) {
      setStatus("Assistant request failed: " + String(error));
    } finally {
      if (activeRequestId) {
        const finishedId = activeRequestId;
        activeRequestId = "";
        try { await request("chat.close", { request_id: finishedId }); } catch { /* worker may have exited */ }
      }
      send.disabled = false;
      prompt.disabled = false;
      stop.disabled = true;
      prompt.focus();
    }
  });
}

function attachCloud(): void {
  const surface = root?.querySelector<HTMLElement>(".companion-window");
  if (!surface || attached.has(surface) || surface.classList.contains("empty-companion")) return;
  const panel = surface.querySelector<HTMLElement>("#imagination-cloud");
  const creature = surface.querySelector<HTMLButtonElement>("#floating-creature");
  const toggle = surface.querySelector<HTMLButtonElement>("[data-cloud-toggle]");
  const close = surface.querySelector<HTMLButtonElement>("[data-cloud-close]");
  if (!panel || !creature || !toggle || !close) return;
  attached.add(surface);
  bindSettings(surface);
  bindChat(surface);
  creature.addEventListener("click", () => {
    if (settings.openOnPetClick) void openCloud(surface);
  });
  toggle.addEventListener("click", () => {
    if (surface.classList.contains("cloud-open")) void closeCloud(surface);
    else void openCloud(surface);
  });
  close.addEventListener("click", () => void closeCloud(surface));
  window.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && surface.classList.contains("cloud-open")) void closeCloud(surface);
  });
  if (desktop) {
    void getCurrentWindow().onFocusChanged(({ payload }) => {
      if (!payload && settings.closeOnBlur && surface.classList.contains("cloud-open")) void closeCloud(surface);
    }).then((unlisten) => { unlistenFocus = unlisten; }).catch(() => { /* optional focus events */ });
  }
  void checkAssistant();
}

const observer = new MutationObserver(attachCloud);
if (root) observer.observe(root, { childList: true, subtree: true });
attachCloud();

window.addEventListener("beforeunload", () => {
  unlistenFocus?.();
});
