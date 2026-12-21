import { invoke } from "@tauri-apps/api/core";
import captureUrl from "./voice-capture.js?url&no-inline";

const pcmRate = 16_000;
const maxSeconds = 30;
const maxBytes = pcmRate * 2 * maxSeconds;
interface Transcript { text: string; language: string }

function encode(bytes: Uint8Array): string {
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += 8192) {
    parts.push(String.fromCharCode(...bytes.subarray(i, i + 8192)));
  }
  return btoa(parts.join(""));
}

export interface VoiceUi {
  ready: (finish: () => void) => void;
  progress: (fraction: number) => void;
  processing: () => void;
  handsFree?: boolean;
  requestId?: string;
}

interface Activity { started: boolean; done: boolean }

// Browser audio promises don't take an AbortSignal. Stop must release the
// panel even when WebView2 leaves resume(), loading or permission pending.
function audioStep<T>(signal: AbortSignal, start: () => Promise<T>, discard?: (value: T) => void): Promise<T> {
  signal.throwIfAborted();
  const pending = start();
  return new Promise((resolve, reject) => {
    const stop = () => reject(signal.reason);
    signal.addEventListener("abort", stop, { once: true });
    pending.then((result) => {
      signal.removeEventListener("abort", stop);
      if (signal.aborted) discard?.(result);
      else resolve(result);
    }, (error) => {
      signal.removeEventListener("abort", stop);
      reject(error);
    });
  });
}

export async function dictate(language: string, signal: AbortSignal, ui: VoiceUi): Promise<Transcript> {
  signal.throwIfAborted();
  if (!navigator.mediaDevices?.getUserMedia || !window.AudioWorkletNode) {
    throw new Error("Audio recording needs microphone access in WebView2.");
  }
  const context = new AudioContext({ sampleRate: pcmRate });
  let stream: MediaStream | undefined;
  let node: AudioWorkletNode | undefined;
  let timer: number | undefined;
  const release = () => {
    window.clearTimeout(timer);
    stream?.getTracks().forEach((track) => track.stop());
    stream = undefined;
    node?.port.close();
    node?.disconnect();
    node = undefined;
    if (context.state !== "closed") void context.close();
  };
  signal.addEventListener("abort", release, { once: true });
  const pcm = new Uint8Array(maxBytes);
  let offset = 0;
  let activity: Activity | null = null;
  let released = false;
  try {
    await audioStep(signal, () => context.resume());
    await audioStep(signal, () => context.audioWorklet.addModule(captureUrl));
    stream = await audioStep(signal,
      () => navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1 }, video: false }),
      (late) => late.getTracks().forEach((track) => track.stop()),
    );
    signal.throwIfAborted();
    const track = stream.getAudioTracks()[0];
    if (!track || track.readyState === "ended") throw new Error("Microphone disconnected.");
    const source = context.createMediaStreamSource(stream);
    node = new AudioWorkletNode(context, "bean-mono-pcm", { channelCount: 1, channelCountMode: "explicit", numberOfOutputs: 0 });
    const capture = node;
    await new Promise<void>((resolve, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason), { once: true });
      track.addEventListener("ended", () => reject(new Error("Microphone disconnected.")), { once: true });
      capture.onprocessorerror = () => reject(new Error("Audio capture stopped unexpectedly."));
      let lastTick = -1;
      let sent = 0;
      let checking = false;
      // Exactly one 200 ms sample in flight. Keep microphone data in the
      // bounded capture buffer while the Rust detector processes each block.
      const checkActivity = async () => {
        if (checking) return;
        checking = true;
        try {
          while (!released && !signal.aborted && sent + 6400 <= offset) {
            activity = await invoke<Activity>("voice_activity", {
              pcmBase64: encode(pcm.subarray(sent, sent + 6400)), previous: activity,
            });
            sent += 6400;
            if (activity.done) {
              if (!activity.started) reject(new Error("No speech for 10 seconds. Conversation ended."));
              else { offset = sent; resolve(); }
              return;
            }
          }
        } catch (error) {
          reject(error);
        } finally {
          checking = false;
        }
      };
      capture.port.onmessage = ({ data }: MessageEvent<ArrayBuffer>) => {
        if (released || signal.aborted) return;
        const bytes = new Uint8Array(data, 0, Math.min(data.byteLength, maxBytes - offset));
        pcm.set(bytes, offset);
        offset += bytes.length;
        const tick = Math.floor(offset / (pcmRate * 2));
        if (tick !== lastTick) {
          ui.progress(offset / maxBytes);
          lastTick = tick;
        }
        if (ui.handsFree) {
          if (sent + 6400 <= offset) void checkActivity();
        } else if (offset === maxBytes) resolve();
      };
      timer = window.setTimeout(() => {
        if (ui.handsFree && !activity?.started) reject(new Error("No speech detected. Conversation ended."));
        else resolve();
      }, maxSeconds * 1000);
      source.connect(capture);
      ui.ready(resolve);
    });
  } finally {
    released = true;
    signal.removeEventListener("abort", release);
    release();
  }
  signal.throwIfAborted();
  if (offset < 3200) throw new Error("Recording was too short. Please try again.");
  ui.processing();
  return invoke<Transcript>("voice_transcribe", { pcmBase64: encode(pcm.subarray(0, offset)), language, requestId: ui.requestId });
}

interface Viseme {
  ms: number;
  shape: "open" | "closed" | "round" | "wide" | "narrow";
}

// Follow the audio clock so a suspended webview or missed frames cannot
// accumulate drift. Portraits and illustrations have no articulated mouth.
function animateSpeech(context: AudioContext, start: number, cues: Viseme[]): (() => void) | undefined {
  const mouth = document.querySelector<HTMLElement>('.pet-art[data-state="speaking"]:has(.pet-art-mouth)')?.parentElement
    ?? document.querySelector<HTMLElement>("#floating-creature .creature-avatar .creature-mouth");
  if (!mouth || !cues.length || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
  let frame: number | undefined;
  let next = 0;
  function update() {
    if (!mouth?.isConnected) return;
    const elapsed = 1000 * (context.currentTime - start);
    while (next < cues.length && cues[next].ms <= elapsed) next++;
    const shape = next ? cues[next - 1].shape : "closed";
    if (mouth.dataset.viseme !== shape) mouth.dataset.viseme = shape;
    if (next < cues.length) frame = window.requestAnimationFrame(update);
  }
  update();
  return () => {
    if (frame !== undefined) window.cancelAnimationFrame(frame);
    delete mouth.dataset.viseme;
  };
}

export interface SpeechOptions {
  requestId: string;
  voice: { variant: string; rate: number; pitch: number };
}

export async function speak(text: string, language: string, signal: AbortSignal, playing: () => void, options?: SpeechOptions): Promise<void> {
  signal.throwIfAborted();
  const context = new AudioContext();
  let stopAnimation: (() => void) | undefined;
  let finish: (() => void) | undefined;
  const release = () => {
    stopAnimation?.();
    stopAnimation = undefined;
    finish?.();
    finish = undefined;
    if (context.state !== "closed") void context.close();
  };
  signal.addEventListener("abort", release, { once: true });
  try {
    await audioStep(signal, () => context.resume());
    signal.throwIfAborted();
    const result = await invoke<{ wav_base64: string; visemes?: Viseme[] }>("voice_synthesize", { text, language, ...options });
    signal.throwIfAborted();
    const binary = atob(result.wav_base64);
    const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
    const source = context.createBufferSource();
    source.buffer = await audioStep(signal, () => context.decodeAudioData(bytes.buffer));
    signal.throwIfAborted();
    source.connect(context.destination);
    await new Promise<void>((resolve) => {
      source.onended = finish = () => resolve();
      const start = context.currentTime;
      source.start(start);
      playing();
      stopAnimation = animateSpeech(context, start, result.visemes ?? []);
    });
  } finally {
    signal.removeEventListener("abort", release);
    release();
  }
}
