import "./studio-effects.css";

// Deterministic, bounded synthesis. The preview, exported WAV and click
// behaviour all use the same PCM samples and never execute generated code.
const sampleRate = 24000;
const sounds = ["roar", "deep", "fire", "wings", "magic", "steps", "laugh", "breath", "landing"];
function samples(name: string) {
  if (!sounds.includes(name)) throw new Error("Choose an available companion sound.");
  const pcm = new Int16Array(sampleRate * 1.2);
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
        wave = (noise + 0.55 * Math.sin(age * (name === "landing" ? 420 : 870))) * Math.exp(-age * 13);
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
          const age = t - j * 0.13;
          if (age >= 0) wave += Math.sin(age * f * Math.PI * 2) * Math.exp(-age * 5) * 0.36;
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

export function makeSound(name: string): Blob {
  const pcm = samples(name);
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

let active: (() => void) | undefined;
export function stopSound() {
  active?.();
}

export async function playSound(name: string) {
  stopSound();
  if (!name || name === "none") return;
  const pcm = samples(name);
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
      timer = window.setTimeout(() => reject(new Error("Sound playback stalled.")), 4000);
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
export function triggerEffect(container: HTMLElement) {
  const body = bodyIn(container);
  if (!body || body.closest(".studio-paused")) return;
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
  if (name && sounds.includes(name)) void playSound(name).catch(() => {});
}

export function installEffects(root: HTMLElement) {
  const click = (e: MouseEvent) => {
    const container =
      e.target instanceof Element && e.target.closest<HTMLElement>("#floating-creature, [data-studio-trigger]");
    if (container && !e.defaultPrevented) triggerEffect(container);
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
  return () => {
    root.removeEventListener("click", click);
    root.removeEventListener("pointermove", move);
    document.removeEventListener("visibilitychange", hide);
    stopSound();
  };
}
