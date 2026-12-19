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
}

export async function dictate(language: string, signal: AbortSignal, ui: VoiceUi): Promise<Transcript> {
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
  try {
    await context.resume();
    await context.audioWorklet.addModule(captureUrl);
    signal.throwIfAborted();
    stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1 }, video: false });
    signal.throwIfAborted();
    const source = context.createMediaStreamSource(stream);
    node = new AudioWorkletNode(context, "bean-mono-pcm", { channelCount: 1, channelCountMode: "explicit", numberOfOutputs: 0 });
    const capture = node;
    const track = stream.getAudioTracks()[0];
    await new Promise<void>((resolve, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason), { once: true });
      track.addEventListener("ended", () => reject(new Error("Microphone disconnected.")), { once: true });
      capture.onprocessorerror = () => reject(new Error("Audio capture stopped unexpectedly."));
      let lastTick = -1;
      capture.port.onmessage = ({ data }: MessageEvent<ArrayBuffer>) => {
        const bytes = new Uint8Array(data, 0, Math.min(data.byteLength, maxBytes - offset));
        pcm.set(bytes, offset);
        offset += bytes.length;
        const tick = Math.floor(offset / (pcmRate * 2));
        if (tick !== lastTick) {
          ui.progress(offset / maxBytes);
          lastTick = tick;
        }
        if (offset === maxBytes) resolve();
      };
      timer = window.setTimeout(resolve, maxSeconds * 1000);
      source.connect(capture);
      ui.ready(resolve);
    });
  } finally {
    signal.removeEventListener("abort", release);
    release();
  }
  signal.throwIfAborted();
  ui.processing();
  return invoke<Transcript>("voice_transcribe", { pcmBase64: encode(pcm.subarray(0, offset)), language });
}

export async function speak(text: string, language: string, signal: AbortSignal, playing: () => void): Promise<void> {
  const context = new AudioContext();
  const release = () => { if (context.state !== "closed") void context.close(); };
  signal.addEventListener("abort", release, { once: true });
  try {
    await context.resume();
    signal.throwIfAborted();
    const result = await invoke<{ wav_base64: string }>("voice_synthesize", { text, language });
    signal.throwIfAborted();
    const binary = atob(result.wav_base64);
    const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
    const source = context.createBufferSource();
    source.buffer = await context.decodeAudioData(bytes.buffer);
    signal.throwIfAborted();
    source.connect(context.destination);
    await new Promise<void>((resolve) => {
      source.onended = () => resolve();
      signal.addEventListener("abort", () => resolve(), { once: true });
      source.start();
      playing();
    });
  } finally {
    signal.removeEventListener("abort", release);
    release();
  }
}
