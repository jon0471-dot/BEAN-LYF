import { invoke } from "@tauri-apps/api/core";
import captureUrl from "./voice-capture.js?url&no-inline";

const pcmRate = 16_000;
const maxSeconds = 30;
const maxBytes = pcmRate * 2 * maxSeconds;
const levelBytes = pcmRate * 2 * 80 / 1000;
interface Transcript { text: string; language: string; gestureSuggestion?: string }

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
  /** Peak amplitude in [0, 1] for each 80 ms of captured mono PCM. */
  level?: (peak: number) => void;
  /** Run local activity detection without starting a recognition job. */
  meterOnly?: boolean;
  /** Provisional local recognition for display only, never dispatched as a command. */
  partial?: (text:string)=>void;
  /** Optional, review-only gesture candidate for a final manual pet recording. */
  gestureHints?: boolean;
  handsFree?: boolean;
  requestId?: string;
}

interface Activity { started: boolean; done: boolean }

// Web Audio and native IPC promises don't take an AbortSignal. Stop releases
// the panel immediately, even if permission or a model response arrives late.
function audioStep<T>(signal: AbortSignal, start: () => Promise<T>, discard?: (value: T) => void): Promise<T> {
  signal.throwIfAborted();
  const pending = start();
  return new Promise((resolve, reject) => {
    const stop = () => reject(signal.reason);
    if (signal.aborted) stop();
    else signal.addEventListener("abort", stop, { once: true });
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

// A device can stop delivering frames without an ended event. Count frames,
// including silence, on capture and use the rendering clock on playback.
function watchAudio(position: () => number, stalled: () => void): () => void {
  let last = position();
  const timer = window.setInterval(() => {
    const now = position();
    if (now === last) stalled();
    last = now;
  }, 3000);
  return () => window.clearInterval(timer);
}

function peakLevel(samples: DataView): number {
  let peak = 0;
  for (let i = 0; i < samples.byteLength; i += 2) {
    const sample = samples.getInt16(i, true);
    peak = Math.max(peak, sample < 0 ? -sample / 32768 : sample / 32767);
  }
  return peak;
}

export async function dictate(language: string, signal: AbortSignal, ui: VoiceUi): Promise<Transcript> {
  let preview: Promise<void>|undefined;
  let threshold=pcmRate*2*4;
  signal.throwIfAborted();
  if (!navigator.mediaDevices?.getUserMedia || !window.AudioWorkletNode) {
    throw new Error("Audio recording needs microphone access in WebView2.");
  }
  const context = new AudioContext({ sampleRate: pcmRate });
  let stream: MediaStream | undefined;
  let node: AudioWorkletNode | undefined;
  let timer: number | undefined;
  let detach: (() => void) | undefined;
  const release = () => {
    detach?.();
    detach = undefined;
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
  const detectActivity = ui.handsFree || ui.meterOnly;
  let offset = 0;
  let activity: Activity | null = null;
  let released = false;
  try {
    // Hardware can use another rate. The browser must resample the worklet
    // frames to match the Rust PCM16 contract before we request a microphone.
    if (context.sampleRate && context.sampleRate !== pcmRate) {
      throw new Error("This audio device could not provide 16 kHz audio. Try a different input.");
    }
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
    await audioStep(signal, () => new Promise<void>((resolve, reject) => {
      const disconnected = () => reject(new Error("Microphone disconnected."));
      const muted = () => reject(new Error("Microphone muted. Unmute it and try again."));
      const onMute = () => { if (offset) muted(); };
      const finish = () => {
        if (track.readyState === "ended") disconnected();
        else if (track.muted) muted();
        else resolve();
      };
      const unwatch = watchAudio(() => offset, () => {
        if (track.muted) muted();
        else reject(new Error("No audio is arriving. Check the microphone and try again."));
      });
      detach = () => {
        unwatch();
        track.removeEventListener?.("ended", disconnected);
        track.removeEventListener?.("mute", onMute);
        capture.port.onmessage = null;
        capture.onprocessorerror = null;
      };
      track.addEventListener("ended", disconnected, { once: true });
      track.addEventListener("mute", onMute);
      capture.onprocessorerror = () => reject(new Error("Audio capture stopped unexpectedly."));
      let lastTick = -1;
      let metered = 0;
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
            if (released || signal.aborted) return;
            sent += 6400;
            if(ui.partial && !ui.meterOnly && !preview && !activity.done && activity.started && sent>=threshold){
              threshold=sent+pcmRate*2*4;
              // At most one local Whisper job. Recording and VAD continue independently.
              preview=invoke<Transcript>("voice_transcribe",{
                pcmBase64:encode(pcm.subarray(0,sent)),language,requestId:ui.requestId,
              }).then(result=>{
                if(!released && !signal.aborted && result.text)ui.partial?.(result.text);
              }).catch(()=>{}).finally(()=>{preview=undefined;});
            }
            if (activity.done) {
              if (!activity.started) reject(new Error("No speech for 10 seconds. Conversation ended."));
              else { offset = sent; finish(); }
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
        // A stream can start muted during device setup. Once recording has
        // begun, a mute must never look like a pause that sends partial speech.
        if (track.muted) return onMute();
        const bytes = new Uint8Array(data, 0, Math.min(data.byteLength, maxBytes - offset));
        pcm.set(bytes, offset);
        offset += bytes.length;
        if (ui.level) {
          while (metered + levelBytes <= offset) {
            ui.level(peakLevel(new DataView(pcm.buffer, metered, levelBytes)));
            if (signal.aborted) return;
            metered += levelBytes;
          }
        }
        const tick = Math.floor(offset / (pcmRate * 2));
        if (tick !== lastTick) {
          ui.progress(offset / maxBytes);
          lastTick = tick;
        }
        if (detectActivity) {
          if (sent + 6400 <= offset) void checkActivity();
        } else if (offset === maxBytes) finish();
      };
      timer = window.setTimeout(() => {
        if (detectActivity && !activity?.started) reject(new Error("No speech detected. Conversation ended."));
        else finish();
      }, maxSeconds * 1000);
      source.connect(capture);
      ui.ready(finish);
    }));
  } finally {
    released = true;
    signal.removeEventListener("abort", release);
    release();
  }
  signal.throwIfAborted();
  if (offset < 3200) throw new Error("Recording was too short. Please try again.");
  if (ui.meterOnly) {
    if (!pcm.subarray(0, offset).some(Boolean)) throw new Error("Only silence was recorded. Check your microphone.");
    return { text: "", language };
  }
  ui.processing();
  if(preview)await audioStep(signal,()=>preview!);
  signal.throwIfAborted();
  return audioStep(signal, () => invoke<Transcript>("voice_transcribe", {
    pcmBase64: encode(pcm.subarray(0, offset)), language, requestId: ui.requestId,
    ...(ui.gestureHints ? { gestureHints: true } : {}),
  }));
}

interface Viseme {
  ms: number;
  shape: "open" | "closed" | "round" | "wide" | "narrow";
}

// Follow the audio clock so a suspended webview or missed frames cannot
// accumulate drift. Portraits and illustrations have no articulated mouth.
function animateSpeech(context: AudioContext, start: number, cues: Viseme[]): (() => void) | undefined {
  const mouth = document.querySelector<HTMLElement>('.pet-art[data-state="speaking"]:has(.pet-art-mouth)')?.parentElement
    ?? document.querySelector<HTMLElement>('canvas[data-state="speaking"], [data-runtime="3d"][data-pose="talk"]')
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
  let unwatch: (() => void) | undefined;
  let finish: (() => void) | undefined;
  const release = () => {
    unwatch?.();
    unwatch = undefined;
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
    const result = await audioStep(signal, () =>
      invoke<{ wav_base64: string; visemes?: Viseme[] }>("voice_synthesize", { text, language, ...options }));
    signal.throwIfAborted();
    const binary = atob(result.wav_base64);
    const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
    const source = context.createBufferSource();
    const decoded = await audioStep(signal, () => context.decodeAudioData(bytes.buffer));
    signal.throwIfAborted();
    source.buffer = decoded;
    source.connect(context.destination);
    await new Promise<void>((resolve, reject) => {
      source.onended = finish = () => resolve();
      const start = context.currentTime;
      const end = start + decoded.duration;
      unwatch = watchAudio(() => Math.min(context.currentTime, end), () =>
        reject(new Error("Playback stalled. Check the audio output and try again.")));
      source.start(start);
      playing();
      if (!signal.aborted) stopAnimation = animateSpeech(context, start, result.visemes ?? []);
    });
  } finally {
    signal.removeEventListener("abort", release);
    release();
  }
}
