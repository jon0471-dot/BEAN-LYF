import { invoke, isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  readCloudSettings, writeCloudSettings,
  type ImaginationCloudSettings, type CloudSettingsReadResult,
} from "./cloud-settings-storage";

type CloudSide = "left" | "right";
type CloudSettings = ImaginationCloudSettings;
type CloudMessage = { role: "user" | "assistant"; content: string };
type SpecialistStatus = {
  id: string;
  responsibility: string;
  modalities: string[];
  status: string;
  operational: boolean;
  route_available: boolean;
  chat_supported: boolean;
  chat_available: boolean;
  reason: string;
};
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
  specialists?: SpecialistStatus[];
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

const settingsLoad: CloudSettingsReadResult = readCloudSettings(localStorage, settingsKey, defaults);
let settings: CloudSettings = settingsLoad.settings;
let conversationId: string = crypto.randomUUID();
let messages: CloudMessage[] = [];
let activeRequestId = "";
let chatPending = false;
let stopPending = false;

function updateTask(surface: HTMLElement, state: string): void {
  surface.dispatchEvent(new CustomEvent("bean-chat-state", { detail: state }));
}

function specialistName(id: string): string {
  return id === "GANGZII" ? "GANZII" : id;
}
let selectedSpecialist = "RIISHE";
let specialistStatuses: SpecialistStatus[] = [];
let lastSide: CloudSide = "right";
let unlistenFocus: (() => void) | undefined;
const attached = new WeakSet<HTMLElement>();

function saveSettings(): boolean {
  if (!settingsLoad.healthy) {
    setStatus(settingsLoad.error ?? "Cloud settings are unreadable. Original preferences were preserved; changes are not saved.");
    return false;
  }
  try {
    writeCloudSettings(localStorage, settingsKey, settings, settingsLoad.preservedFields, settingsLoad.healthy);
    return true;
  } catch (error) {
    setStatus("Cloud preferences could not be saved: " + String(error));
    return false;
  }
}

async function resizeCompanion(expanded: boolean, sideHint?: CloudSide): Promise<CloudSide> {
  if (!desktop) return settings.preferredSide === "left" ? "left" : "right";
  return invoke<CloudSide>("set_companion_layout", { expanded, side: sideHint ?? settings.preferredSide });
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
    bubble.setAttribute("aria-label", entry.role === "user" ? "Your message" : "Assistant response");
    panel.append(bubble);
  }
  panel.scrollTop = panel.scrollHeight;
}

function setStatus(message: string): void {
  const status = root?.querySelector<HTMLElement>("#cloud-status");
  if (status) status.textContent = message.replaceAll("GANGZII", "GANZII");
}

async function request(method: string, params: Record<string, unknown> = {}): Promise<CloudReply> {
  if (!desktop) return { status: "unavailable", error: "The local assistant is available in the installed BEAN LYF desktop app." };
  return invoke<CloudReply>("riishe_request", { method, params });
}

function updateSelectedSpecialist(surface?: HTMLElement): void {
  const send = surface?.querySelector<HTMLButtonElement>("#cloud-send") ??
    root?.querySelector<HTMLButtonElement>("#cloud-send");
  const help = surface?.querySelector<HTMLElement>("#cloud-specialist-status") ??
    root?.querySelector<HTMLElement>("#cloud-specialist-status");
  const selected = specialistStatuses.find((item) => item.id === selectedSpecialist);
  if (!selected) {
    if (help) help.textContent = "No specialist route information is available.";
    if (send) send.disabled = true;
    setStatus("The local specialist gateway could not return its route list.");
    return;
  }
  if (help) {
    help.textContent = selected.chat_available
      ? selected.operational
        ? specialistName(selected.id) + " has a successful local inference proof."
        : specialistName(selected.id) + " has a configured local route; its first completed reply will establish operational proof."
      : selected.chat_supported
        ? selected.reason
        : specialistName(selected.id) + " handles " + selected.modalities.join("/") + " work, not text chat.";
  }
  if (send) send.disabled = !selected.chat_available || chatPending;
  if (!selected.chat_available) setStatus(selected.reason);
  else if (selected.operational) setStatus(specialistName(selected.id) + " is ready for local chat.");
  else setStatus(specialistName(selected.id) + " has a configured local route. A successful reply is required to prove it operational.");
}

async function checkAssistant(surface?: HTMLElement): Promise<void> {
  try {
    const result = await request("specialists.list");
    if (result.status !== "success") {
      setStatus(result.error ?? "The local specialist gateway could not be queried.");
      const send = surface?.querySelector<HTMLButtonElement>("#cloud-send");
      if (send) send.disabled = true;
      return;
    }
    specialistStatuses = result.specialists ?? [];
    const select = surface?.querySelector<HTMLSelectElement>("#cloud-specialist") ??
      root?.querySelector<HTMLSelectElement>("#cloud-specialist");
    if (select) {
      select.replaceChildren();
      for (const specialist of specialistStatuses) {
        const option = document.createElement("option");
        option.value = specialist.id;
        const capability = specialist.modalities.join("/");
        const state = !specialist.chat_supported
          ? " · " + capability + " specialist"
          : specialist.chat_available
            ? specialist.operational ? " · operational" : " · configured"
            : " · not connected";
        option.textContent = specialistName(specialist.id) + " · " + specialist.responsibility + state;
        option.disabled = !specialist.chat_available;
        select.append(option);
      }
      const current = specialistStatuses.find((item) => item.id === selectedSpecialist);
      if (!current?.chat_available) {
        selectedSpecialist = specialistStatuses.find((item) => item.chat_available)?.id ?? "RIISHE";
      }
      select.value = selectedSpecialist;
    }
    updateSelectedSpecialist(surface);
  } catch (error) {
    setStatus("The local specialist gateway could not be reached: " + String(error));
    const send = surface?.querySelector<HTMLButtonElement>("#cloud-send");
    if (send) send.disabled = true;
  }
}

async function openCloud(surface: HTMLElement): Promise<void> {
  const panel = surface.querySelector<HTMLElement>("#imagination-cloud");
  const toggle = surface.querySelector<HTMLButtonElement>("[data-cloud-toggle]");
  if (!panel || surface.classList.contains("cloud-open")) return;
  try {
    lastSide = await resizeCompanion(true);
  } catch (error) {
    const bubble = surface.querySelector<HTMLElement>("#companion-bubble");
    if (bubble) bubble.textContent = "Could not expand chat. " + String(error);
    updateTask(surface, "Error");
    return;
  }
  surface.dataset.cloudSide = lastSide;
  panel.hidden = false;
  surface.classList.add("cloud-open");
  updateTask(surface, chatPending ? "Thinking" : "");
  toggle?.setAttribute("aria-expanded", "true");
  toggle?.setAttribute("aria-label", "Close Imagination Cloud");
  void checkAssistant(surface);
  root?.querySelector<HTMLTextAreaElement>("#cloud-prompt")?.focus();
}

async function closeCloud(surface: HTMLElement): Promise<void> {
  const panel = surface.querySelector<HTMLElement>("#imagination-cloud");
  const toggle = surface.querySelector<HTMLButtonElement>("[data-cloud-toggle]");
  if (!panel || !surface.classList.contains("cloud-open")) return;
  try {
    await resizeCompanion(false, lastSide);
  } catch (error) {
    setStatus("Could not collapse the companion window. " + String(error));
    return;
  }
  panel.hidden = true;
  surface.classList.remove("cloud-open");
  updateTask(surface, chatPending ? "Thinking" : "");
  const settingsPanel = surface.querySelector<HTMLElement>("#cloud-settings");
  const historyPanel = surface.querySelector<HTMLElement>("#cloud-history");
  if (settingsPanel) settingsPanel.hidden = true;
  if (historyPanel) historyPanel.hidden = true;
  surface.querySelector<HTMLButtonElement>("[data-cloud-settings-toggle]")?.setAttribute("aria-expanded", "false");
  toggle?.setAttribute("aria-expanded", "false");
  toggle?.setAttribute("aria-label", "Open Imagination Cloud");
  surface.querySelector<HTMLButtonElement>("[data-chat]")?.focus();
}

function bindSettings(surface: HTMLElement): void {
  const panel = surface.querySelector<HTMLElement>("#cloud-settings");
  const button = surface.querySelector<HTMLButtonElement>("[data-cloud-settings-toggle]");
  if (!settingsLoad.healthy) {
    setStatus(settingsLoad.error ?? "Cloud preferences could not be read. The original preference record is preserved.");
  }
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
      const previous = settings[key];
      if (key === "preferredSide") {
        settings = { ...settings, preferredSide: (control as HTMLSelectElement).value as CloudSettings["preferredSide"] };
      } else {
        settings = { ...settings, [key]: (control as HTMLInputElement).checked };
      }
      if (!saveSettings()) {
        settings = { ...settings, [key]: previous };
        if (control instanceof HTMLInputElement) control.checked = Boolean(previous);
        else control.value = String(previous);
        return;
      }
      if (key === "historyConsent" && !settings.historyConsent) {
        const saved = surface.querySelector<HTMLElement>("#cloud-history");
        if (saved) { saved.replaceChildren(); saved.hidden = true; }
      }
      if (key === "preferredSide" && surface.classList.contains("cloud-open")) {
        void resizeCompanion(true).then((side) => {
          lastSide = side;
          surface.dataset.cloudSide = side;
        }).catch((error) => setStatus("Could not move chat. " + String(error)));
      }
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
    if (!settings.historyConsent || panel.hidden) return;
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
        if (!settings.historyConsent) return;
        if (chatPending) {
          setStatus("Stop the current reply before changing conversations.");
          return;
        }
        try {
          const history = await request("history.get", {
            conversation_id: entry.conversation_id,
            history_consent: true,
          });
          if (chatPending || !settings.historyConsent) return;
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
  const specialistSelect = surface.querySelector<HTMLSelectElement>("#cloud-specialist");
  specialistSelect?.addEventListener("change", () => {
    selectedSpecialist = specialistSelect.value;
    updateSelectedSpecialist(surface);
  });
  const form = surface.querySelector<HTMLFormElement>("#cloud-form");
  const prompt = surface.querySelector<HTMLTextAreaElement>("#cloud-prompt");
  const send = surface.querySelector<HTMLButtonElement>("#cloud-send");
  const stop = surface.querySelector<HTMLButtonElement>("#cloud-stop");
  if (!form || !prompt || !send || !stop) return;

  stop.addEventListener("click", async () => {
    if (!chatPending || stopPending) return;
    stopPending = true;
    setStatus("Stopping…");
    if (!activeRequestId) return;
    try { await request("chat.cancel", { request_id: activeRequestId }); }
    catch (error) { stopPending = false; setStatus("Could not stop. " + String(error)); }
  });

  surface.querySelector<HTMLButtonElement>("[data-cloud-history]")?.addEventListener("click", () => {
    void showSavedConversations(surface);
  });

  surface.querySelector<HTMLButtonElement>("[data-cloud-new]")?.addEventListener("click", async () => {
    if (chatPending) {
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
    if (chatPending) return;
    const message = prompt.value.trim();
    if (!message) return;
    if (new Blob([message]).size > 14000) {
      setStatus("Please shorten your message. The local limit is 14,000 UTF-8 bytes.");
      return;
    }
    const selected = specialistStatuses.find((item) => item.id === selectedSpecialist);
    if (!selected?.chat_available) {
      updateSelectedSpecialist(surface);
      return;
    }
    chatPending = true;
    stopPending = false;
    let failed = true;
    let completed = false;
    const consent = surface.querySelector<HTMLInputElement>('[data-cloud-setting="historyConsent"]');
    if (consent) consent.disabled = true;
    send.disabled = true;
    stop.disabled = false;
    prompt.disabled = true;
    if (specialistSelect) specialistSelect.disabled = true;
    updateTask(surface, "Thinking");
    try {
      const started = await request("specialist.chat.start", {
        specialist_id: selectedSpecialist,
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
      if (stopPending) {
        await request("chat.cancel", { request_id: requestId });
        failed = false;
        setStatus("Stopped.");
        return;
      }
      messages.push({ role: "user", content: message }, { role: "assistant", content: "" });
      if (messages.length > 32) messages = messages.slice(-32);
      prompt.value = "";
      renderMessages();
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
          failed = result.status !== "completed" && !stopPending && result.status !== "cancelled";
          if (result.status === "completed") {
            completed = true;
            selected.operational = true;
            updateSelectedSpecialist(surface);
            setStatus("Reply complete.");
          }
          else if (!failed) {
            if (messages.at(-1)?.content === "") { messages.pop(); renderMessages(); }
            setStatus("Stopped.");
          } else setStatus(result.error ?? "This reply could not be completed.");
          break;
        }
        if (count === 1799) {
          await request("chat.cancel", { request_id: requestId });
          setStatus("Reply timed out and was cancelled.");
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
      chatPending = false;
      stopPending = false;
      if (specialistSelect) specialistSelect.disabled = false;
      if (failed && messages.at(-1)?.role === "assistant" && !messages.at(-1)?.content) {
        messages.pop();
        renderMessages();
      }
      if (consent) consent.disabled = false;
      updateTask(surface, failed ? "Error" : completed ? "Success" : "");
      send.disabled = !specialistStatuses.find((item) => item.id === selectedSpecialist)?.chat_available;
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
    if (settings.openOnPetClick) {
      const chat = surface.querySelector<HTMLButtonElement>('[data-pet-panel="chat"]');
      if (chat && !surface.classList.contains("cloud-open")) chat.click();
      else void openCloud(surface);
    }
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
  void checkAssistant(surface);
}

const observer = new MutationObserver(attachCloud);
if (root) observer.observe(root, { childList: true, subtree: true });
attachCloud();

window.addEventListener("beforeunload", () => {
  unlistenFocus?.();
});
