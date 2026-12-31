import { invoke, Channel } from "@tauri-apps/api/core";
import type { PetProfile } from "./pet-types";
import { dictate, speak } from "./voice";
import { actionsDialog } from "./companion-actions";
import "./pet-chat.css";

interface Turn { id?: number; question: string; answer: string }
interface Route {
  id: string;
  reason: string;
  chat_available: boolean;
  route_available: boolean;
}
interface Status { specialists: Route[]; speech_available: boolean }
interface Action { controller: AbortController; id: string }

const greetings: Record<string, string> = {
  en: "Hello! How are you today?",
  hi: "नमस्ते! आज आप कैसे हैं?",
  ta: "வணக்கம்! இன்று நீங்கள் எப்படி இருக்கிறீர்கள்?",
  te: "నమస్కారం! ఈ రోజు మీరు ఎలా ఉన్నారు?",
  kn: "ನಮಸ್ಕಾರ! ಇಂದು ನೀವು ಹೇಗಿದ್ದೀರಿ?",
  ml: "നമസ്കാരം! ഇന്ന് നിങ്ങൾക്ക് സുഖമാണോ?",
};

const panelMarkup = `
<section class="bean-pet-chat" aria-label="Pet chat">
  <header>
    <div><strong></strong><small></small></div>
    <button type="button" data-mode aria-pressed="false">Voice</button>
    <button type="button" data-options aria-expanded="false" aria-label="Chat and voice settings" title="Chat and voice settings">
      <svg width="17" height="17" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true">
        <path d="M2 6h4m4 0h8M2 14h8m4 0h4"/><circle cx="8" cy="6" r="2.3"/><circle cx="12" cy="14" r="2.3"/>
      </svg>
    </button>
    <button type="button" data-close-chat aria-label="Close chat">×</button>
  </header>
  <div class="pet-transcript" role="log" aria-label="Conversation" tabindex="0">
    <button type="button" data-earlier hidden>Earlier messages</button>
    <div data-turns></div>
  </div>
  <form class="pet-preferences" hidden>
    <label>Assistant<select name="engine">
      <option value="RIISHE">RIISHE · Chat</option>
      <option value="GIFTZ">GIFTZ · Code</option>
    </select></label>
    <label>Language<select name="language">
      <option value="auto">Automatic</option><option value="en">English</option>
      <option value="hi">हिन्दी</option><option value="ta">தமிழ்</option>
      <option value="te">తెలుగు</option><option value="kn">ಕನ್ನಡ</option><option value="ml">മലയാളം</option>
    </select></label>
    <label>Memory<select name="memory">
      <option value="session">Until closed</option><option value="off">Each turn alone</option>
      <option value="local">Save on device</option>
    </select></label>
    <p>Saving stores completed turns for this pet. Changing memory modes ends this session. Saved turns stay on this device until cleared.</p>
    <label>Voice<select name="voice">
      <option value="default">Standard</option><option value="f3">Bright · F3</option>
      <option value="m3">Deep · M3</option>
    </select></label>
    <label>After Talk<select name="voiceSend">
      <option value="smart">Review except English</option>
      <option value="review">Always review</option>
      <option value="send">Send immediately</option>
    </select></label>
    <label>Speed<input type="range" name="rate" min="100" max="280" step="5" value="175"><output></output></label>
    <label>Pitch<input type="range" name="pitch" min="10" max="90" value="50"><output></output></label>
    <div class="pc-check" role="group" aria-label="Test voice settings">
      <div class="pc-check-controls">
        <button type="button" data-test-mic>Test mic</button>
        <button type="button" data-test-voice>Preview voice</button>
        <button type="button" data-test-stop hidden>Stop</button>
      </div>
      <meter data-level min="0" max="1" value="0" aria-label="Mic level" hidden></meter>
      <small data-test-help></small>
      <div data-test-result role="status" hidden></div>
      <button type="button" data-test-clear hidden>Clear result</button>
    </div>
    <div class="pet-chat-actions"><button type="button" data-erase>Clear chat…</button>
      <button type="submit" class="pc-primary">Save settings</button></div>
    <div data-confirm-clear hidden>
      <p>Delete this pet’s saved and current messages? This cannot be undone.</p>
      <div class="pet-chat-actions"><button data-cancel-clear type="button">Cancel</button>
        <button data-clear-chat type="button">Clear permanently</button></div>
    </div>
  </form>
  <footer>
    <label class="pc-wake" hidden><input type="checkbox" data-wake> Listen for my pet’s name in this chat</label>
    <button type="button" data-discard-voice hidden>Discard</button>
    <button type="button" data-gesture-hint hidden></button>
    <select data-voice-correction hidden aria-label="Replace transcript with a pet command">
      <option value="">Correct a gesture…</option>
    </select>
    <div data-chat-note role="status" aria-live="polite"></div>
    <form class="pet-composer">
      <button type="button" data-abilities hidden title="Companion abilities" aria-label="Companion abilities" aria-haspopup="dialog">
        <svg width="16" height="16" viewBox="0 0 20 20" stroke="currentColor" fill="none" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="M8 3Q8 11 1 11Q8 11 8 18Q8 11 15 11Q8 11 8 3ZM16 1v6m-3-3h6"/></svg>
      </button>
      <textarea rows="1" maxlength="2000" aria-label="Message" placeholder="Write a message…" required></textarea>
      <button data-mic type="button" hidden>Talk</button>
      <button data-send type="submit" class="pc-primary">Send</button>
      <button data-stop-chat type="button" hidden>Stop</button>
    </form>
  </footer>
</section>`;

function preferences(pet: PetProfile) {
  const c = pet.config;
  return {
    engine: c.engine || "RIISHE", language: c.language || "auto", memory: c.memory || "session",
    voice: c.voice || "default", rate: c.rate || "175", pitch: c.pitch || "50",
    voiceSend: c.voiceSend === "send" || c.voiceSend === "review" ? c.voiceSend : "smart",
  };
}

// The caller owns window changes. It must dispose the current chat before
// replacing the pet, so microphone capture and playback cannot outlive the UI.
export function mountPetChat(
  host: HTMLElement, pet: PetProfile, voice: boolean, setState: (state: string) => void,
  save: (updated: PetProfile) => Promise<PetProfile>, close: () => void,
  live?: {command:(text:string,signal:AbortSignal, save?:(draft:PetProfile)=>Promise<PetProfile>)=>Promise<string|null>;reset:()=>void;cancel:()=>void},
): () => void {
  host.innerHTML = panelMarkup;
  const panel = host.querySelector<HTMLElement>(".bean-pet-chat")!;
  const get = <T extends HTMLElement = HTMLElement>(selector: string) => panel.querySelector<T>(selector)!;
  const button = (name: string) => get<HTMLButtonElement>("[data-" + name + "]");
  const mode = button("mode"), options = button("options"), stop = button("stop-chat");
  const mic = button("mic"), send = button("send"), earlier = button("earlier");
  const discard = button("discard-voice");
  const suggest = button("gesture-hint");
  let hint: { text: string; meaning: string; raw: string; used: boolean } | undefined;
  const correction = get<HTMLSelectElement>("[data-voice-correction]");
  const gestures = [
    ["Come here", "இங்கே வா", "यहाँ आओ", "inga vaa"],
    ["Wave", "கை அசை", "हाथ हिलाओ", "wave pannu"],
    ["Jump", "குதி", "कूदो", "jump pannu"],
    ["Fly", "பற", "उड़ो"],
    ["Dance", "நடனம் ஆடு", "नाचो", "dance pannu"],
    ["Sleep", "தூங்கு", "सो जाओ", "thoongu"],
    ["Stop", "நிறுத்து", "रुको", "niruthu"],
    ["Wake up", "எழுந்திரு", "जागो", "ezhundhiru"],
  ];
  const normalized = (text: string) => text.normalize().toLowerCase().trim().replace(/[.!?।]+$/u, "");
  // A correction is a draft, never permission to perform a guessed action.
  suggest.onclick = () => {
    if (!hint || suggest.hidden) return;
    hint.used = !hint.used;
    input.value = hint.used ? hint.text : hint.raw;
    refresh();
    input.focus();
  };
  correction.onchange = () => {
    if (!correction.value || correction.hidden) return;
    hint = undefined;
    input.value = correction.value;
    correction.value = "";
    refresh();
    input.focus();
  };
  const testMic = button("test-mic"), preview = button("test-voice"), stopTest = button("test-stop");
  const level = get<HTMLMeterElement>("[data-level]");
  const sample = get("[data-test-result]"), clearSample = button("test-clear");
  const testHelp = get("[data-test-help]");
  const form = get<HTMLFormElement>(".pet-preferences");
  const composer = get<HTMLFormElement>(".pet-composer");
  const abilities=button("abilities");
  abilities.onclick=()=>{
    if(!live || ended || action || input.value.trim())return;
    actionsDialog(panel,pet.config.abilities,value=>{
      if(ended || action || input.value.trim())return;
      input.value=value;
      refresh();
      input.focus();
    });
  };
  const input = get<HTMLTextAreaElement>("textarea");
  const transcript = get(".pet-transcript"), turns = get("[data-turns]"), note = get("[data-chat-note]");
  const confirm = get("[data-confirm-clear]");
  const controls = Array.from(form.querySelectorAll<HTMLInputElement | HTMLSelectElement>("select, input"));
  let settings = preferences(pet);
  let status: Status | undefined;
  let action: Action | undefined;
  let ended = false, loading = true;
  let finish: (() => void) | undefined;
  let checking: "mic" | "voice" | undefined;
  let reviewing = false;
  let session: Turn[] = [];
  let before: number | null = null;
  const identity = () => ({ companionId: pet.id, revision: pet.revision });
  const routes = (id: string) => status?.specialists?.find((r) => r.id === id);
  const error = (reason: unknown) => {
    if (!ended) note.textContent = reason instanceof Error ? reason.message : String(reason);
  };
  const wake=panel.querySelector<HTMLInputElement>("[data-wake]")!;
  const scroll = () => { transcript.scrollTop = transcript.scrollHeight; };
  function refresh() {
    if (ended) return;
    const busy = loading || !!action;
    const engine = routes(settings.engine);
    const whisper = routes("GANGZII");
    mode.disabled = options.disabled = earlier.disabled = busy;
    mode.setAttribute("aria-pressed", String(voice));
    mode.title = voice ? "Turn off spoken replies" : "Turn on voice mode";
    options.setAttribute("aria-expanded", String(!form.hidden));
    mic.hidden = !voice || (!!action && !finish);
    const hasDraft = !!input.value.trim();
    abilities.hidden=!live || busy || hasDraft || reviewing;
    wake.parentElement!.hidden=!voice || !live || !whisper?.route_available || !form.hidden;
    wake.disabled=busy&&!wake.checked;
    mic.disabled = !finish && (busy || hasDraft || (!live&&!engine?.chat_available) || !whisper?.route_available);
    mic.title = hasDraft ? "Send or clear the draft before recording" : "";
    mic.textContent = finish ? "Finish" : "Talk";
    discard.hidden = !reviewing || busy || !form.hidden;
    correction.hidden = !live || discard.hidden;
    if (!reviewing) hint = undefined;
    suggest.hidden = correction.hidden || !hint;
    suggest.textContent = !hint || suggest.hidden ? "" : hint.used
      ? hint.raw ? "Restore transcript" : "Undo suggestion"
      : "Use “" + hint.text + "”" + (normalized(hint.text) === normalized(hint.meaning) ? "" : " · " + hint.meaning);
    input.rows = reviewing ? 3 : 1;
    input.disabled = busy;
    input.hidden = !!action;
    stop.hidden = !action;
    send.hidden = !!action;
    send.disabled = busy || (!live&&!engine?.chat_available) || input.value.length > input.maxLength;
    panel.querySelectorAll<HTMLButtonElement>(".pet-preferences button, [data-read]").forEach((b) => { b.disabled = busy; });
    controls.forEach((c) => { c.disabled = busy; });
    testMic.hidden = !!checking && !finish;
    testMic.textContent = finish && checking === "mic" ? "Finish" : "Test mic";
    testMic.disabled = busy && !(finish && checking === "mic");
    preview.hidden = !!checking;
    preview.disabled = busy || !status?.speech_available;
    stopTest.hidden = !checking;
    stopTest.disabled = !checking || !!action?.controller.signal.aborted;
    level.hidden = !(checking === "mic" && finish);
    testHelp.textContent = (whisper?.route_available
      ? "Say a short phrase and pause. Test text stays out of chat."
      : "Mic level only. Install Whisper for transcription.")
      + (status?.speech_available ? "" : " Install eSpeak NG for playback.");
    get("header strong").textContent = pet.name;
    const privacy = settings.memory === "local" ? "Saved here" : settings.memory === "off" ? "Memory off" : "Session";
    get("header small").textContent = settings.engine + " · " + privacy;
    if (busy) return;
    note.textContent = !form.hidden ? "Try the settings here before saving them for this pet."
      : input.value.length > input.maxLength ? "Shorten this message to 2,000 characters before sending."
      : reviewing ? hasDraft ? "Review the text, then press Send." : "No clear transcript. Choose a gesture or type your own."
      : !engine?.chat_available ? live ? "Local actions are ready. Try “wave” or “jump”." : engine?.reason || "Local chat is unavailable."
      : voice && !whisper?.route_available ? whisper?.reason || "Whisper is unavailable. Type to chat."
      : voice && !status?.speech_available ? "Install eSpeak NG for spoken replies."
      : voice && hasDraft ? "Send or clear this message before recording."
      : voice ? "Tap Talk for one turn. A pause ends recording."
      : settings.memory === "local" ? "Chat saved on this device." : "New messages stay here until closed.";
  }

  function showSample(text = "") {
    sample.textContent = text;
    sample.hidden = clearSample.hidden = !text;
    level.value = 0;
  }
  clearSample.onclick = () => showSample();
  function showOptions(open: boolean) {
    showSample();
    if (open) {
      for (const field of controls) {
        field.value = settings[field.name as keyof typeof settings];
        if (field instanceof HTMLInputElement) {
          const output = field.nextElementSibling as HTMLOutputElement;
          const update = () => { output.value = field.value; };
          field.oninput = update;
          update();
        }
      }
      form.querySelectorAll<HTMLOptionElement>("[name=engine] option").forEach((item) => {
        item.disabled = !routes(item.value)?.chat_available;
        item.title = routes(item.value)?.reason || "";
      });
    }
    confirm.hidden = true;
    form.hidden = !open;
    transcript.hidden = composer.hidden = open;
    refresh();
    if (!open) { scroll(); input.focus(); }
  }

  function cancel() {
    wake.checked=false;
    live?.cancel();
    if (!action || action.controller.signal.aborted) return;
    const requestId = action.id;
    action.controller.abort();
    if (!checking) void invoke("pet_chat_stop", { companionId: pet.id, requestId }).catch(() => {});
    void invoke("voice_stop", { requestId }).catch(() => {});
    if (!ended) note.textContent = "Stopping…";
  }
  function dispose() {
    if (ended) return;
    ended = true;
    document.removeEventListener("visibilitychange", onVisibility);
    window.removeEventListener("pagehide", dispose);
    peer?.close();
    live?.reset();
    cancel();
    showSample();
    setState("idle");
    panel.remove();
    session = [];
  }
  function exit() { dispose(); close(); }
  function onVisibility() {
    if (!document.hidden) return;
    showSample();
    if (voice || finish || checking) cancel();
  }
  document.addEventListener("visibilitychange", onVisibility);
  window.addEventListener("pagehide", dispose);

  // Both Tauri webviews may have the same pet open. Only invalidate the
  // other panel after a successful clear. No message text leaves this view.
  const peer = typeof BroadcastChannel === "function" ? new BroadcastChannel("bean-pet-chat:" + pet.id) : undefined;
  if (peer) peer.onmessage = ({ data }) => {
    if (ended || data !== "cleared") return;
    if (action || loading) { exit(); return; }
    resetConversation();
    note.textContent = "Chat cleared in another window.";
  };
  button("close-chat").onclick = exit;
  panel.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      event.stopPropagation();
      if (action) cancel();
      else if (!confirm.hidden) confirm.hidden = true;
      else if (!form.hidden) showOptions(false);
      else exit();
    }
  });
  stop.onclick = stopTest.onclick = cancel;
  mode.onclick = () => { wake.checked=false; voice = !voice; refresh(); };
  options.onclick = () => showOptions(form.hidden);
  input.oninput = () => {
    hint = undefined;
    if (!input.value.trim()) reviewing = false;
    refresh();
  };
  discard.onclick = () => {
    reviewing = false;
    input.value = "";
    refresh();
    input.focus();
  };

  async function run(worker: (current: Action) => Promise<void>, test?: "mic" | "voice") {
    if (ended || action || loading) return;
    const current = { controller: new AbortController(), id: crypto.randomUUID() };
    action = current;
    checking = test;
    if (checking) showSample();
    refresh();
    let problem: unknown;
    try {
      await worker(current);
    } catch (e) {
      problem = e;
    } finally {
      action = undefined;
      wake.checked=false;
      finish = undefined;
      checking = undefined;
      if (!ended) {
        setState("idle");
        refresh();
        if (current.controller.signal.aborted) note.textContent = "Stopped.";
        else if (problem) error(problem);
        if (test) (test === "mic" ? testMic : preview).focus();
        else input.focus();
      }
    }
  }
  async function read(text: string, current: Action, voiceSettings = settings) {
    if (!status?.speech_available) return;
    const signal = current.controller.signal;
    const chars = Array.from(text);
    for (let offset = 0; offset < chars.length; offset += 1800) {
      signal.throwIfAborted();
      const chunk = chars.slice(offset, offset + 1800).join("").trim();
      if (!chunk) continue;
      note.textContent = "Preparing speech…";
      setState("thinking");
      await speak(chunk, voiceSettings.language, signal, () => {
        if (!signal.aborted) { setState("speaking"); note.textContent = "Speaking…"; }
      }, {
        requestId: current.id,
        voice: { variant: voiceSettings.voice, rate: Number(voiceSettings.rate), pitch: Number(voiceSettings.pitch) },
      });
    }
  }

  function draftConfig() {
    const config = { ...pet.config };
    for (const field of controls) config[field.name] = field.value;
    return config;
  }
  preview.onclick = () => void run(async (current) => {
    const draft = preferences({ ...pet, config: draftConfig() });
    await read(greetings[draft.language] ?? greetings.en, current, draft);
    current.controller.signal.throwIfAborted();
    showSample("Preview finished.");
  }, "voice");

  function message(text: string, user = false) {
    const article = document.createElement("article");
    article.className = user ? "pc-user" : "pc-reply";
    const body = document.createElement("div");
    body.textContent = text;
    article.append(body);
    return { article, body };
  }
  function response(text: string) {
    const { article, body } = message(text);
    const copy = document.createElement("button");
    copy.type = "button";
    copy.textContent = "Copy";
    copy.onclick = async () => {
      try { await navigator.clipboard.writeText(text); copy.textContent = "Copied"; }
      catch {
        window.getSelection()?.selectAllChildren(body);
        error("Press Ctrl+C to copy the selected reply.");
      }
    };
    article.append(copy);
    if (status?.speech_available) {
      const aloud = document.createElement("button");
      aloud.type = "button";
      aloud.textContent = "Read";
      aloud.dataset.read = "";
      aloud.onclick = () => void run((current) => read(text, current));
      article.append(aloud);
    }
    return article;
  }
  function greeting() {
    if (pet.config.greeting) turns.append(response(pet.config.greeting));
    else {
      const intro = document.createElement("p");
      intro.textContent = "Start a conversation with " + pet.name + ".";
      turns.append(intro);
    }
  }

  async function loadPage() {
    const page = settings.memory === "local" ? await invoke<Turn[]>("pet_chat_history", { ...identity(), before }) : [];
    if (ended) return;
    const height = transcript.scrollHeight;
    const fragment = document.createDocumentFragment();
    for (const turn of page) {
      fragment.append(message(turn.question, true).article, response(turn.answer));
    }
    turns.prepend(fragment);
    if (before === null) {
      if (!page.length) greeting();
      scroll();
    } else transcript.scrollTop += transcript.scrollHeight - height;
    before = page[0]?.id ?? before;
    earlier.hidden = page.length < 24;
  }
  async function transact(work: () => Promise<void>) {
    if (ended || loading || action) return;
    loading = true;
    refresh();
    try {
      await work();
      loading = false;
      refresh();
    } catch (reason) {
      loading = false;
      refresh();
      error(reason);
    }
  }
  earlier.onclick = () => void transact(loadPage);
  form.onsubmit = (event) => {
    event.preventDefault();
    if (!confirm.hidden) return;
    void transact(async () => {
      const updated = await save({ ...pet, config: draftConfig() });
      if (ended) return;
      if (updated.id !== pet.id) throw new Error("Reopen this pet to change settings.");
      pet = updated;
      const previous = settings.memory;
      settings = preferences(pet);
      showOptions(false);
      if (previous !== settings.memory) {
        before = null;
        earlier.hidden = true;
        session = [];
        turns.replaceChildren();
        await loadPage();
      }
    });
  };
  button("erase").onclick = () => {
    confirm.hidden = false;
    button("cancel-clear").focus();
  };
  button("cancel-clear").onclick = () => { confirm.hidden = true; };
  function resetConversation() {
    live?.reset();
    session = [];
    reviewing = false;
    input.value = "";
    before = null;
    earlier.hidden = true;
    turns.replaceChildren();
    greeting();
    showOptions(false);
  }
  button("clear-chat").onclick = () => void transact(async () => {
    await invoke("pet_chat_clear", { ...identity(), confirmed: true });
    if (ended) return;
    peer?.postMessage("cleared");
    resetConversation();
  });

  async function reply(question: string, current: Action) {
    const { signal } = current.controller;
    signal.throwIfAborted();
    setState("thinking");
    note.textContent = "Thinking…";
    const user = message(question, true).article;
    const pending = message("");
    turns.append(user, pending.article);
    scroll();
    let complete = false;
    try {
      const tokens = new Channel<string>((text) => {
        if (!complete && !signal.aborted && action === current) {
          const pinned = transcript.scrollHeight - transcript.scrollTop - transcript.clientHeight < 40;
          pending.body.append(document.createTextNode(text));
          if (pinned) scroll();
        }
      });
      const local=live ? await live.command(question,signal,async draft=>{
        if (draft.id!==pet.id || draft.revision!==pet.revision) throw Error("Reopen this pet before changing its abilities.");
        const updated=await save(draft);
        if(updated.id!==pet.id) throw Error("Pet identity changed.");
        pet=updated;
        return updated;
      }) : null;
      signal.throwIfAborted();
      const answer = local ?? (live&&!routes(settings.engine)?.chat_available ? "Conversation is unavailable. I can still perform local pet actions." : await invoke<string>("pet_chat_turn", {
        tokens, input: { ...identity(), requestId: current.id, question, spoken: voice, recent: session },
      }));
      signal.throwIfAborted();
      complete = true;
      if (!local && settings.memory === "session") session = [...session, { question, answer }].slice(-4);
      pending.article.replaceWith(response(answer));
      if (input.value.trim() === question) {
        input.value = "";
        reviewing = false;
      }
      scroll();
      if (voice) await read(answer, current);
    } finally {
      if (!complete) {
        user.remove();
        pending.article.remove();
        if (!ended && !input.value) input.value = question;
      }
    }
  }
  composer.onsubmit = (event) => {
    event.preventDefault();
    const question = input.value.trim();
    if (question && !send.disabled) void run((current) => reply(question, current));
  };
  input.onkeydown = (event) => {
    if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      if (!send.disabled) composer.requestSubmit();
    }
  };
  function record(test: boolean) {
    if (finish) { finish(); return; }
    void run(async (current) => {
      if (!test) hint = undefined;
      note.textContent = "Waiting for microphone permission…";
      const signal = current.controller.signal;
      const meterOnly = test && !routes("GANGZII")?.route_available;
      const languageChoice = test ? draftConfig().language : settings.language;
      do {
      let partial="";
      const gestureHints = !!live && !test && !wake.checked;
      const transcript = await dictate(languageChoice, signal, {
        gestureHints,
        partial:live&&!test ? fragment=>{partial=fragment.slice(-120);} : undefined,
        handsFree: true,
        meterOnly,
        level: test ? (peak) => {
          if (action === current && !signal.aborted) level.value = Math.sqrt(peak);
        } : undefined,
        requestId: current.id,
        ready: (done) => {
          if (signal.aborted) return;
          finish = done;
          refresh();
          setState("listening");
          note.textContent = wake.checked ? "Microphone on · Say “Hey "+pet.name+"” and a command." : "Listening…";
        },
        progress: (fraction) => {
          if (!signal.aborted) note.textContent = (wake.checked ? "Mic on · Hey "+pet.name+" · ":"Listening · ") + (partial||Math.ceil(fraction * 30) + " / 30 s");
        },
        processing: () => {
          if (signal.aborted) return;
          finish = undefined;
          refresh();
          setState("thinking");
          note.textContent = "Recognizing speech…";
        },
      });
      signal.throwIfAborted();
      if (test) {
        showSample(meterOnly ? "Audio captured. Transcription is off." : transcript.text);
        return;
      }
      if(wake.checked){
        const {afterWake}=await import("./living-commands");
        signal.throwIfAborted();
        const spoken=afterWake(transcript.text,pet.name);
        if(!spoken)continue;
        transcript.text=spoken;
      }
      // Language selection wins over an incorrect English detection. Mixed
      // scripts and unknown detection also deserve a chance to correct text.
      const language = settings.language === "auto" ? transcript.language : settings.language;
      const otherScript = /(?=\p{L})[^\p{Script=Latin}\u0900-\u0d7f]/u.test(transcript.text);
      const codeSwitched = /\b(?:pannu|ippo|kudhi|thoongu|aadu|inga|vaa|karo|aao|ruko)\b/i.test(transcript.text);
      const english = language === "en" && !codeSwitched && !/[\u0900-\u0d7f]/u.test(transcript.text);
      const candidate = gestureHints ? transcript.gestureSuggestion : undefined;
      const conflict = !!candidate && normalized(candidate) !== normalized(transcript.text);
      if (conflict) {
        const row = gestures.find(phrases => phrases.some(phrase => normalized(phrase) === candidate));
        if (row) hint = { text: candidate, meaning: row[0], raw: transcript.text, used: false };
      }
      if (conflict || !transcript.text.trim() || otherScript || settings.voiceSend === "review" || (settings.voiceSend === "smart" && !english)
          || transcript.text.length > input.maxLength) {
        reviewing = true;
        input.value = transcript.text;
        correction.length = 1;
        const index = language === "ta" ? 1 : language === "hi" ? 2 : 0;
        for (const phrases of gestures) {
          const value = phrases[index];
          correction.add(new Option(index ? value + " · " + phrases[0] : value, value));
        }
        wake.checked=false;
        return;
      }
      await reply(transcript.text, current);
      }while(wake.checked && voice && !signal.aborted && !document.hidden && !ended);
    }, test ? "mic" : undefined);
  }
  mic.onclick = () => record(false);
  wake.onchange=()=>{
    if(!wake.checked){cancel();return;}
    if(document.hidden || !voice || input.value.trim() || action || loading ||
       !window.confirm("Use the microphone in this visible chat to listen for Hey "+pet.name+"? Each phrase is transcribed locally. Stop or leave this chat to end listening.")){
      wake.checked=false;return;
    }
    record(false);
  };
  testMic.onclick = () => record(true);

  refresh();
  note.textContent = "Checking local models…";
  void (async () => {
    try {
      // Saved history is in SQLite and remains accessible when model
      // discovery fails. Leave generation disabled until a route is ready.
      status = await invoke<Status>("riishe_request", { method: "status", params: {} }).catch(() => undefined);
      if (ended) return;
      await loadPage();
      loading = false;
      refresh();
      if (!ended && !voice) input.focus();
    } catch (reason) {
      loading = false;
      refresh();
      error(reason);
    }
  })();
  return dispose;
}
