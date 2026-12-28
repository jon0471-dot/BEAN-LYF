import "./studio-effects.css";

// Deterministic, bounded synthesis. The preview, exported WAV and click
// behaviour all use the same PCM samples and never execute generated code.
const sampleRate = 24000;
const defaultSeconds = 1.2;
const sounds = ["roar", "deep", "fire", "wings", "magic", "steps", "laugh", "breath", "landing"];
function samples(name: string, seconds?: string) {
  if (!sounds.includes(name)) throw new Error("Choose an available companion sound.");
  const duration = seconds === undefined ? defaultSeconds : Number(seconds);
  if ((seconds !== undefined && !/^(?:\d*\.)?\d+$/.test(seconds)) || duration < 0.2 || duration > 5)
    throw new Error("Sound duration must be between 0.2 and 5 seconds.");
  const pcm = new Int16Array(Math.round(sampleRate * duration));
  // Fit one-shot cues and their decay to the clip while keeping their pitch.
  const stretch = duration / defaultSeconds;
  let seed = 81,
    noise = 0,
    phase = 0;
  for (let i = 0; i < pcm.length; i++) {
    const t = i / sampleRate,
      u = i / pcm.length;
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const white = seed / 2147483648 - 1;
    noise = noise * 0.87 + white * 0.13;
    const envelope = Math.min(1, t * 28, (1 - u) * 6);
    let wave = 0;
    switch (name) {
      case "landing":
      case "steps": {
        const age = name === "landing" ? t : t % 0.36;
        const decay = name === "landing" ? age / stretch : age;
        wave = (noise + 0.55 * Math.sin(age * (name === "landing" ? 420 : 870))) * Math.exp(-decay * 13);
        break;
      }
      case "laugh":
        phase += 0.11 + 0.05 * Math.sin(28 * t);
        wave = Math.sin(phase) * Math.max(0, Math.sin(22 * t)) ** 2 * 0.58;
        break;
      case "breath":
        wave = noise * Math.sin(Math.PI * u) ** 2;
        break;
      case "magic": {
        for (const [j, f] of [523, 659, 784, 1047].entries()) {
          const age = t - j * 0.13 * stretch;
          if (age >= 0) wave += Math.sin(age * f * Math.PI * 2) * Math.exp((-age * 5) / stretch) * 0.36;
        }
        break;
      }
      case "wings":
        wave = (noise + 0.08 * white) * Math.sin(t * Math.PI * 2.5) ** 6;
        break;
      case "fire":
        wave = noise + white * (0.12 + 0.08 * Math.cos(43 * t)) + (white > 0.992 ? 0.35 : 0);
        break;
      default: {
        const hz = (name === "deep" ? 60 : 104) * (0.84 + 0.4 * Math.sin(4 * u) + 0.1 * Math.sin(36 * t));
        phase += (2 * Math.PI * hz) / sampleRate;
        wave =
          Math.tanh(Math.sin(phase) + 0.61 * Math.sin(2.03 * phase) + noise * 1.8) *
          (0.54 + 0.12 * Math.sin(t * 66));
      }
    }
    pcm[i] = Math.round(22000 * Math.max(-1, Math.min(1, wave)) * envelope);
  }
  return pcm;
}

export function makeSound(name: string, seconds?: string): Blob {
  const pcm = samples(name, seconds);
  const wav = new DataView(new ArrayBuffer(44 + pcm.byteLength));
  const tag = (offset: number, s: string) => [...s].forEach((c, i) => wav.setUint8(offset + i, c.charCodeAt(0)));
  tag(0, "RIFF");
  wav.setUint32(4, wav.byteLength - 8, true);
  tag(8, "WAVEfmt ");
  wav.setUint32(16, 16, true);
  wav.setUint16(20, 1, true);
  wav.setUint16(22, 1, true);
  wav.setUint32(24, sampleRate, true);
  wav.setUint32(28, sampleRate * 2, true);
  wav.setUint16(32, 2, true);
  wav.setUint16(34, 16, true);
  tag(36, "data");
  wav.setUint32(40, pcm.byteLength, true);
  pcm.forEach((v, i) => wav.setInt16(44 + 2 * i, v, true));
  return new Blob([wav.buffer], { type: "audio/wav" });
}

// Verify the actual exported bytes against the requested procedural preset.
export async function verifySound(blob: Blob, name: string, seconds?: string): Promise<string> {
  const expected = samples(name, seconds);
  if (blob.size !== 44 + expected.byteLength) throw new Error("WAV length does not match the requested duration.");
  const wav = new DataView(await blob.arrayBuffer());
  const tag = (offset: number, length: number) =>
    String.fromCharCode(...new Uint8Array(wav.buffer, offset, length));
  if (
    tag(0, 4) !== "RIFF" ||
    wav.getUint32(4, true) !== wav.byteLength - 8 ||
    tag(8, 8) !== "WAVEfmt " ||
    wav.getUint32(16, true) !== 16 ||
    wav.getUint16(20, true) !== 1 ||
    wav.getUint16(22, true) !== 1 ||
    wav.getUint32(24, true) !== sampleRate ||
    wav.getUint32(28, true) !== sampleRate * 2 ||
    wav.getUint16(32, true) !== 2 ||
    wav.getUint16(34, true) !== 16 ||
    tag(36, 4) !== "data" ||
    wav.getUint32(40, true) !== wav.byteLength - 44
  )
    throw new Error("Invalid mono 24 kHz PCM WAV header.");
  const frames = wav.getUint32(40, true) / 2;
  let silent = true,
    matches = true;
  for (let i = 0; i < frames; i++) {
    const value = wav.getInt16(44 + i * 2, true);
    if (value !== 0) silent = false;
    if (value !== expected[i]) matches = false;
  }
  if (silent) throw new Error("The generated WAV is silent.");
  if (!matches) throw new Error(`WAV samples do not match the requested ${name} effect.`);
  const measured = frames / wav.getUint32(24, true);
  return `Verified ${name} effect, ${Number(measured.toFixed(6))} seconds, mono 24 kHz PCM.`;
}

let active: (() => void) | undefined;
let stopTrack: (() => void) | undefined;
export function stopSound() {
  active?.();
  stopTrack?.();
}

export async function playSound(name: string, seconds?: string) {
  active?.();
  if (!name || name === "none") return;
  const pcm = samples(name, seconds);
  const context = new AudioContext();
  let done: (() => void) | undefined;
  let timer: number | undefined;
  try {
    const output = context.createBufferSource();
    const buffer = context.createBuffer(1, pcm.length, sampleRate);
    const channel = buffer.getChannelData(0);
    pcm.forEach((value, i) => {
      channel[i] = value / 32768;
    });
    output.buffer = buffer;
    output.connect(context.destination);
    await new Promise<void>((resolve, reject) => {
      const timeout = 2800 + (1000 * pcm.length) / sampleRate;
      timer = window.setTimeout(() => reject(new Error("Sound playback stalled.")), timeout);
      done = () => {
        if (active === done) active = undefined;
        resolve();
      };
      active = done;
      output.onended = done;
      context
        .resume()
        .then(() => {
          if (done === active) output.start();
        })
        .catch(reject);
    });
  } finally {
    window.clearTimeout(timer);
    if (context.state !== "closed") void context.close();
    if (active === done) active = undefined;
  }
}

const surfaces = ":is(#floating-creature, [data-studio-trigger])";

function animateBeats(audio: HTMLAudioElement, context: AudioContext, analyser: AnalyserNode) {
  analyser.fftSize = 1024;
  analyser.smoothingTimeConstant = 0.2;
  analyser.maxDecibels = -10;
  let reset = 0;
  const dancers = new Set<HTMLElement>();
  function clearStep() {
    window.clearTimeout(reset);
    for (const body of dancers) delete body.dataset.step;
    dancers.clear();
  }
  // Detect rising bass transients against the track's recent level. Skip DC.
  const bins = new Uint8Array(Math.max(2, Math.ceil((220 * analyser.fftSize) / context.sampleRate)));
  let average = 0,
    lastBeat = -Infinity,
    high = false,
    left = false;
  function listen(now: number) {
    frame = window.requestAnimationFrame(listen);
    if (audio.paused || audio.ended || context.state !== "running") {
      clearStep();
      return;
    }
    analyser.getByteFrequencyData(bins);
    let energy = 0;
    for (let i = 1; i < bins.length; i++) energy += (bins[i] / 255) ** 3;
    energy /= bins.length - 1;
    const above = energy > Math.max(0.03, average * 1.25);
    average += (energy - average) * 0.1;
    const onset = above && !high;
    high = above;
    if (!onset || now - lastBeat < 270) return;
    lastBeat = now;
    left = !left;
    clearStep();
    for (const body of document.querySelectorAll<HTMLElement>(
      `${surfaces} .studio-body[data-dance-on-beat=true]`,
    )) {
      if (body.closest('.studio-paused, .low-resource, [data-state="sleeping"]') || body.dataset.move === "sleep")
        continue;
      body.dataset.step = left ? "left" : "right";
      dancers.add(body);
    }
    reset = window.setTimeout(clearStep, 250);
  }
  let frame = window.requestAnimationFrame(listen);
  return () => {
    window.cancelAnimationFrame(frame);
    clearStep();
  };
}

// Stream only the chosen local file. Neither the file nor its URL goes into the project.
export async function playTrack(file: File): Promise<void> {
  const audioFile =
    file.type.startsWith("audio/") || (!file.type && /\.(mp3|ogg|wav|m4a|flac|aac)$/i.test(file.name));
  if (!file.size || !audioFile) throw new Error("Choose a local audio file.");
  stopTrack?.();
  const audio = new Audio();
  const context = new AudioContext();
  let url: string | undefined, startup: number | undefined;
  let finish: (() => void) | undefined, cleanup: (() => void) | undefined;
  try {
    url = URL.createObjectURL(file);
    audio.src = url;
    const analyser = context.createAnalyser();
    context.createMediaElementSource(audio).connect(analyser);
    analyser.connect(context.destination);
    await new Promise<void>((resolve, reject) => {
      finish = stopTrack = resolve;
      audio.onended = () => resolve();
      audio.onerror = () => reject(new Error("This audio file could not be played."));
      startup = window.setTimeout(() => reject(new Error("Music playback stalled.")), 10000);
      Promise.all([context.resume(), audio.play()])
        .then(() => {
          window.clearTimeout(startup);
          if (stopTrack === finish) cleanup = animateBeats(audio, context, analyser);
        })
        .catch(reject);
    });
  } finally {
    if (stopTrack === finish) stopTrack = undefined;
    window.clearTimeout(startup);
    cleanup?.();
    audio.onended = audio.onerror = null;
    audio.pause();
    audio.removeAttribute("src");
    audio.load();
    if (url) URL.revokeObjectURL(url);
    if (context.state !== "closed") void context.close();
  }
}

const bursts = new Map([
  [
    "fire",
    '<path fill="#fa612a" d="M110 114Q135 121 136 147L143 134Q156 167 184 161L177 154Q212 160 201 194Q180 210 142 183L151 183Q115 158 110 114Z"/><path fill="#ffdf76" d="M110 115Q130 164 157 163L150 156Q162 171 194 181Q168 201 124 151Z"/>',
  ],
  [
    "lightning",
    '<path fill="#fffbd0" stroke="#efb935" stroke-width="3" d="M110 113L138 162L149 147L195 206L153 177L144 191Z"/>',
  ],
  [
    "magic",
    '<g stroke="#ffe7a8" fill="none" stroke-width="4"><circle cx="110" cy="110" r="102"/><path d="M110 8L170 192L12 78H208L50 192Z"/></g>',
  ],
  [
    "water",
    '<g fill="#75cbf4"><path d="M110 115Q145 130 151 159T208 179Q148 205 138 161Z"/><circle cx="180" cy="165" r="7"/><circle cx="133" cy="180" r="5"/></g>',
  ],
]);

function bodyIn(container: HTMLElement) {
  return container.matches(".studio-body") ? container : container.querySelector<HTMLElement>(".studio-body");
}

export function isHeadClick(event: MouseEvent, container: HTMLElement) {
  const body = bodyIn(container);
  if (event.defaultPrevented || body?.dataset.trigger !== "head" || !(event.target instanceof Element))
    return false;
  // Native dragging captures pointers on the button. Re-test the painted SVG under the pointer.
  const hit = event.target === container ? document.elementFromPoint?.(event.clientX, event.clientY) : event.target;
  const head = hit?.closest(".wyrm-head, .pet-head");
  return !!head && body.contains(head);
}

const clips = new WeakMap<HTMLElement, Animation>();
export function triggerEffect(container: HTMLElement) {
  const body = bodyIn(container);
  if (!body || body.closest(".studio-paused")) return;
  const clip = body.dataset.clip;
  if ((clip === "dance" || clip === "jump") && body.animate) {
    clips.get(body)?.cancel();
    const speed = Math.max(0.3, Math.min(3, parseFloat(body.style.getPropertyValue("--beat")) || 1));
    const frames =
      clip === "jump"
        ? ["none", "scale(1.1,.88) translateY(4%)", "translateY(-18%) rotate(4deg)", "scale(1.05,.94)", "none"]
        : ["none", "rotate(-12deg) translateY(-5%)", "none", "rotate(12deg) translateY(-5%)", "none"];
    clips.set(
      body,
      body.animate(
        frames.map((transform) => ({ transform })),
        {
          duration: speed * 800,
          iterations: clip === "dance" ? 3 : 1,
          easing: "ease-in-out",
        },
      ),
    );
  }
  const shape = bursts.get(body.dataset.attack ?? "");
  if (shape) {
    body.querySelector(".studio-burst")?.remove();
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 220 220");
    svg.classList.add("studio-burst");
    svg.innerHTML = shape;
    body.append(svg);
    window.setTimeout(() => svg.remove(), 1200);
  }
  const name = body.dataset.sfx;
  if (name && sounds.includes(name)) void playSound(name, body.dataset.sfxSeconds).catch(() => {});
}

export function installEffects(root: HTMLElement) {
  const click = (e: MouseEvent) => {
    const container = e.target instanceof Element && e.target.closest<HTMLElement>(surfaces);
    if (!container || e.defaultPrevented) return;
    if (bodyIn(container)?.dataset.trigger === "head" && !isHeadClick(e, container)) return;
    triggerEffect(container);
  };
  const move = (e: PointerEvent) => {
    root
      .querySelectorAll<HTMLElement>(
        "#floating-creature .studio-body[data-follow=true], [data-studio-trigger] .studio-body[data-follow=true]",
      )
      .forEach((body) => {
        if (body.closest(".studio-paused")) return;
        const box = body.closest(".pet-art")!.getBoundingClientRect();
        const reach = box.width * 0.08;
        const limit = (x: number) => Math.max(-reach, Math.min(reach, x));
        body.style.translate =
          limit(e.clientX - box.left - box.width / 2) + "px " + limit(e.clientY - box.top - box.height / 2) + "px";
      });
  };
  const hide = () => {
    if (document.hidden) stopSound();
  };
  root.addEventListener("click", click);
  root.addEventListener("pointermove", move);
  document.addEventListener("visibilitychange", hide);
  window.addEventListener("pagehide", stopSound);
  return () => {
    root.removeEventListener("click", click);
    root.removeEventListener("pointermove", move);
    document.removeEventListener("visibilitychange", hide);
    window.removeEventListener("pagehide", stopSound);
    stopSound();
  };
}
