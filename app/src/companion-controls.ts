import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { dictate, speak } from "./voice";

type VoiceState = "Preparing" | "Listening" | "Transcribing" | "Speaking" | "Error" | "";

export function bindCompanionControls(surface: HTMLElement, desktop: boolean): void {
  const find = <T extends HTMLElement>(selector: string): T => surface.querySelector<T>(selector)!;
  const button = (selector: string) => find<HTMLButtonElement>(selector);
  const status = find("[data-task-label]");
  const progress = find<HTMLProgressElement>("[data-task-progress]");
  const menu = find<HTMLDetailsElement>(".companion-menu");
  const through = button("[data-through]");
  const chat = button("[data-chat]");
  const voice = button("[data-voice]");
  const stop = button("[data-stop]");
  const sheet = find("#voice-sheet");
  const language = find<HTMLSelectElement>("[data-language]");
  const record = button("[data-record]");
  const read = button("[data-speak]");
  const hint = find("[data-voice-status]");
  const prompt = find<HTMLTextAreaElement>("#cloud-prompt");
  let session: AbortController | undefined;
  let finish: (() => void) | undefined;
  let voiceState: VoiceState = "";
  let chatState = "";
  let clearChatState: number | undefined;
  let desktopBusy = false;
  let throughEnabled = false;

  function refresh(): void {
    const state = voiceState || (desktopBusy ? "Working" : chatState);
    const busy = !!session || desktopBusy || chatState === "Thinking";
    surface.dataset.task = state.toLowerCase() || "idle";
    status.textContent = throughEnabled ? "Click-through" : state || "Ready";
    progress.hidden = stop.disabled = !busy;
    if (voiceState !== "Listening") progress.removeAttribute("value");
    through.disabled = !desktop || busy;
    language.disabled = !!session;
    record.textContent = finish ? "Finish" : "Record";
    record.disabled = !desktop || (busy && !finish);
    read.disabled = !desktop || busy || !surface.querySelector(".cloud-message.assistant")?.textContent;
    chat.setAttribute("aria-expanded", String(surface.classList.contains("cloud-open")));
  }
  const closeVoice = () => {
    sheet.hidden = true;
    voice.setAttribute("aria-expanded", "false");
    voiceState = "";
    refresh();
  };
  const cancelVoice = () => {
    if (!session) return;
    session.abort();
    session = finish = undefined;
    voiceState = "";
    hint.textContent = "Stopped.";
    refresh();
    void invoke("voice_stop").catch((error) => { hint.textContent = "Could not stop the voice model. " + String(error); });
  };
  const stopAll = () => {
    cancelVoice();
    if (desktopBusy) void invoke("desktop_stop").catch((error) => { status.textContent = String(error); });
    if (chatState === "Thinking") button("#cloud-stop").click();
  };
  const runVoice = async (recording: boolean) => {
    if (session || !desktop) return;
    const request = new AbortController();
    session = request;
    voiceState = "Preparing";
    hint.textContent = recording ? "Waiting for microphone permission…" : "Preparing local speech…";
    refresh();
    try {
      if (recording) {
        const transcript = await dictate(language.value, request.signal, {
          ready: (done) => {
            voiceState = "Listening";
            hint.textContent = "Listening. Choose Finish to review, or Stop to discard.";
            finish = done;
            refresh();
          },
          progress: (fraction) => { progress.value = fraction; },
          processing: () => {
            voiceState = "Transcribing";
            hint.textContent = "Microphone off. Transcribing on this device…";
            finish = undefined;
            refresh();
          },
        });
        if (request.signal.aborted) return;
        const text = transcript.text.trim();
        const draft = [prompt.value, text].filter(Boolean).join(" ");
        if (new Blob([draft]).size > 14000) {
          hint.textContent = "Draft full. Copy your transcript here. " + text;
          return;
        }
        prompt.value = draft;
        hint.textContent = `Transcript ready (${transcript.language}). Review it before sending.`;
        if (!surface.classList.contains("cloud-open")) button("[data-cloud-toggle]").click();
        closeVoice();
        prompt.focus();
      } else {
        const lastReply = Array.from(surface.querySelectorAll(".cloud-message.assistant")).pop()?.textContent;
        if (!lastReply) throw new Error("There is no reply to read.");
        await speak(lastReply, language.value, request.signal, () => {
          voiceState = "Speaking";
          hint.textContent = "Speaking. Choose Stop to interrupt.";
          refresh();
        });
        if (!request.signal.aborted) hint.textContent = "Read aloud finished.";
      }
    } catch (error) {
      if (!request.signal.aborted) {
        voiceState = "Error";
        hint.textContent = String(error);
      }
    } finally {
      if (session === request) {
        session = finish = undefined;
        if (voiceState !== "Error") voiceState = "";
        refresh();
      }
    }
  };

  menu.addEventListener("click", (event) => {
    if ((event.target as HTMLElement).closest("button")) menu.open = false;
  });
  surface.addEventListener("pointerdown", (event) => {
    if (!menu.contains(event.target as Node)) menu.open = false;
  });
  chat.addEventListener("click", () => button("[data-cloud-toggle]").click());
  voice.addEventListener("click", () => {
    if (!sheet.hidden) { cancelVoice(); closeVoice(); return; }
    sheet.hidden = false;
    voice.setAttribute("aria-expanded", "true");
    if (!desktop) hint.textContent = "Voice controls require the installed desktop app.";
    refresh();
    language.focus();
  });
  button("[data-voice-close]").addEventListener("click", () => { cancelVoice(); closeVoice(); voice.focus(); });
  record.addEventListener("click", () => {
    if (finish) {
      const done = finish;
      finish = undefined;
      done();
    } else void runVoice(true);
  });
  read.addEventListener("click", () => void runVoice(false));
  stop.addEventListener("click", stopAll);
  button("[data-close]").addEventListener("click", stopAll);
  through.addEventListener("click", async () => {
    if (through.disabled) return;
    try {
      closeVoice();
      await invoke("set_companion_click_through", { enabled: true });
      throughEnabled = true;
      refresh();
    } catch (error) {
      find("#companion-bubble").textContent = "Click-through failed. " + String(error);
    }
  });
  surface.addEventListener("bean-chat-state", (event) => {
    window.clearTimeout(clearChatState);
    chatState = (event as CustomEvent<string>).detail;
    if (chatState === "Success" || chatState === "Error") {
      clearChatState = window.setTimeout(() => { chatState = ""; refresh(); }, 2200);
    }
    refresh();
  });
  if (desktop) {
    bindExpressions(surface);
    void listen<boolean>("desktop-progress", ({ payload }) => {
      desktopBusy = payload;
      refresh();
    }).then((unlisten) => window.addEventListener("beforeunload", unlisten, { once: true }))
      .catch(() => { status.textContent = "Task status offline"; });
  }
  window.addEventListener("beforeunload", cancelVoice);
  window.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || (sheet.hidden && !menu.open)) return;
    event.stopImmediatePropagation();
    if (menu.open) menu.open = false;
    else { cancelVoice(); closeVoice(); voice.focus(); }
  }, { capture: true });
  refresh();
}

interface Cue {
  key: string;
  label: string;
  tilt: number;
  rise: number;
  duration: number;
  face: { eyes: number; mouth: number; frown: boolean } | null;
}

// Request the cue library for the currently mounted rig. Approved portraits
// arrive asynchronously and replace the initial avatar after local validation.
export function bindExpressions(surface: HTMLElement): void {
  const creature = surface.querySelector<HTMLElement>("#floating-creature")!;
  const selector = surface.querySelector<HTMLSelectElement>("[data-expression]")!;
  const panel = selector.closest("label")!;
  const menu = selector.closest("details")!;
  const cues = new Map<string, Cue>();
  let request = 0;
  let preview = "";
  let reset: number | undefined;

  const apply = () => {
    const { task, mood } = surface.dataset;
    const current = task === "transcribing" || task === "preparing" ? "thinking" : task;
    const key = current && current !== "idle" ? current : preview || mood;
    const cue = key && cues.get(key);
    selector.disabled = !!current && current !== "idle";
    if (!cue) {
      delete creature.dataset.cue;
      return;
    }
    creature.dataset.cue = cue.key;
    creature.style.setProperty("--cue-tilt", cue.tilt + "deg");
    creature.style.setProperty("--cue-rise", -cue.rise + "px");
    creature.style.setProperty("--cue-period", cue.duration + "ms");
    if (cue.face) {
      creature.style.setProperty("--cue-eye-height", cue.face.eyes / 10 + "%");
      creature.style.setProperty("--cue-mouth-height", cue.face.mouth * .06 + "%");
      creature.style.setProperty("--cue-mouth-rotate", cue.face.frown ? "180deg" : "0deg");
    }
  };
  const load = async () => {
    const id = ++request;
    const rig = creature.querySelector(".approved-portrait") ? "portrait"
      : creature.querySelector(".built-in-art") ? "illustration" : "avatar";
    panel.hidden = true;
    window.clearTimeout(reset);
    preview = "";
    cues.clear();
    delete creature.dataset.cue;
    try {
      const poses = await invoke<Cue[]>("expression_cues", { rig });
      if (request !== id || !creature.isConnected) return;
      selector.replaceChildren(new Option("Preview an expression", ""));
      for (const cue of poses) {
        cues.set(cue.key, cue);
        selector.add(new Option(cue.label, cue.key));
      }
      panel.hidden = !cues.size;
      apply();
    } catch {
      // A missing cue library leaves the existing mood and idle renderer intact.
    }
  };
  selector.addEventListener("change", () => {
    const cue = cues.get(selector.value);
    if (!cue || selector.disabled) return;
    selector.value = "";
    menu.open = false;
    menu.querySelector("summary")?.focus();
    window.clearTimeout(reset);
    preview = cue.key;
    apply();
    reset = window.setTimeout(() => { preview = ""; apply(); }, Math.max(cue.duration, 1400));
  });
  new MutationObserver(() => void load()).observe(creature, { childList: true });
  new MutationObserver(apply).observe(surface, { attributes: true, attributeFilter: ["data-task", "data-mood"] });
  void load();
}
