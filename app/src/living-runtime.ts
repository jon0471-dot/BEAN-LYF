import { invoke } from "@tauri-apps/api/core";
import type { PetProfile } from "./pet-types";
import { petArt, frameCount } from "./pet-art";
import { face, runtimeKind, stateAction, clips, spritePose } from "./living-commands";
import { mount2D } from "./live-2d";
import { decodeMotion, motionName, poseTrack, type PoseTrack } from "./motion-score";
import "./living-runtime.css";

export interface Scene {
  ready: Promise<string>;
  dispose(): void;
}
export async function readModel(pet: PetProfile) {
  if (!pet.config.modelKey) throw Error("Select a rigged glTF or GLB first.");
  return invoke<string>("studio_model", { id: pet.id, key: pet.config.modelKey });
}
export function spriteEvidence(pixels: Uint8ClampedArray, width: number, height: number, count: number) {
  if (
    !Number.isInteger(count) ||
    count < 2 ||
    count > 32 ||
    !width ||
    !height ||
    width % count ||
    pixels.length !== width * height * 4
  )
    throw Error("Choose 2–32 equal horizontal frames.");
  const stride = width / count;
  let changes = false;
  for (let f = 0; f < count; f++) {
    let visible = false,
      transparent = false;
    for (let y = 0; y < height; y++)
      for (let x = 0; x < stride; x++) {
        const n = (y * width + x + stride * f) * 4;
        const a = pixels[n + 3];
        visible ||= a > 32;
        transparent ||= a === 0;
        if (f && !changes) {
          const p = n - 4 * stride;
          changes =
            a !== pixels[p + 3] ||
            (a > 0 &&
              (pixels[n] !== pixels[p] || pixels[n + 1] !== pixels[p + 1] || pixels[n + 2] !== pixels[p + 2]));
        }
      }
    if (!visible || !transparent) throw Error("Every sprite frame needs a visible subject and transparent pixels.");
  }
  if (!changes) throw Error("Identical frames are a reference, not an animation.");
  return stride;
}
export async function inspectSprites(uri: string, count: number) {
  if (!uri.startsWith("data:image/png;base64,")) throw Error("Use a transparent PNG or WebP sheet.");
  const image = new Image();
  image.src = uri;
  await image.decode();
  const width = image.naturalWidth,
    height = image.naturalHeight;
  if (!width || !height || width > 2048 || height > 2048)
    throw Error("Sprite dimensions must fit within 2048 × 2048.");
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(image, 0, 0);
  const stride = spriteEvidence(ctx.getImageData(0, 0, width, height).data, width, height, count);
  return { image, stride, height };
}

export function mountLiving(host: HTMLElement, pet: PetProfile, gesture = "idle", model?: string): Scene {
  let ended = false,
    release = () => {};
  const c = pet.config;
  const kind = runtimeKind(c, !!pet.image);
  const score = decodeMotion(gesture);
  const requested = score ? "custom" : stateAction[gesture] || gesture;
  const action = requested === "idle" && c.motion && clips.includes(c.motion) ? c.motion : requested;
  host.dataset.runtime = kind;
  host.dataset.pose = action;
  delete host.dataset.proven;
  const check = () => {
    if (ended || !host.isConnected) throw new DOMException("Scene closed", "AbortError");
  };
  async function draw() {
    let complete = false,
      changed = 0,
      fault = "";
    let track: PoseTrack | undefined;
    if (score) {
      if (kind === "sheet" || c.staticRig === "yes") throw Error("This action needs an articulated character.");
      if (matchMedia("(prefers-reduced-motion: reduce)").matches)
        throw Error("Custom gesture paused by reduced motion.");
      const sample = poseTrack(score);
      track = (ms) => {
        const key = sample(ms);
        if (key.some((x) => Math.abs(x) > 0.5)) changed++;
        complete = ms >= score.period * score.count;
        return key;
      };
    }
    if (kind === "missing") throw Error("No 3D rig is attached. Add a rigged model or select 2D.");
    if (kind === "reference")
      throw Error("Reference only. Choose a transparent sprite sheet, approved vector design or rigged model.");
    if (kind === "3d") {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 540;
      canvas.setAttribute("aria-label", "3D companion · Alt + drag to rotate, Alt + scroll to zoom");
      host.replaceChildren(canvas);
      const renderer = await import("./live-3d");
      const uri = c.modelKey ? model || (await readModel(pet)) : undefined;
      check();
      if (
        uri &&
        (score
          ? !renderer.supportsScore(uri, score)
          : !renderer.supported3D(uri).includes(action) && action !== "idle")
      )
        throw Error("The imported character has no verified " + action + " animation.");
      release = renderer.mount3D(
        canvas,
        uri ? { ...pet, config: { ...c, model3d: uri } } : pet,
        action,
        (msg) => {
          fault = msg;
          if (!ended) {
            delete host.dataset.proven;
            host.textContent = msg;
          }
        },
        track,
      );
      const limit = performance.now() + 15000;
      while (canvas.dataset.rendered !== "yes") {
        check();
        if (fault || performance.now() > limit) throw Error(fault || "3D rendering timed out.");
        await new Promise((resolve) => setTimeout(resolve, 30));
      }
    } else if (kind === "sheet") {
      host.replaceChildren();
      const count = frameCount(c);
      const { image, stride, height } = await inspectSprites(pet.image!, count);
      check();
      const canvas = document.createElement("canvas");
      canvas.width = stride;
      canvas.height = height;
      host.replaceChildren(canvas);
      const context = canvas.getContext("2d")!;
      const chosen = Number(c["frame_" + spritePose(action)]);
      let frame = 0;
      const paint = () => {
        if (!host.isConnected || ended) return;
        const fixed = Number.isInteger(chosen) && chosen > 0 && chosen <= count;
        if (fixed) frame = chosen - 1;
        context.clearRect(0, 0, stride, height);
        context.drawImage(image, frame * stride, 0, stride, height, 0, 0, stride, height);
        canvas.dataset.frame = String(frame);
        frame = (frame + 1) % count;
      };
      paint();
      const timer = setInterval(
        () => {
          if (!host.isConnected) clearInterval(timer);
          else if (
            !document.hidden &&
            !host.closest(".studio-paused,.low-resource") &&
            !matchMedia("(prefers-reduced-motion: reduce)").matches
          )
            paint();
        },
        1000 / Math.min(24, Math.max(1, Number(c.fps) || 8)),
      );
      release = () => clearInterval(timer);
    } else {
      const visual = face[action] || (action === "stop" || score ? "idle" : action);
      const config = { ...c, background: "None" };
      if (requested !== "idle") {
        Object.assign(config, {
          motion: ["walk", "run", "dance", "fly", "jump", "sleep"].includes(action) ? action : "idle",
          animation: "Still",
          follow: "no",
        });
      }
      host.innerHTML = petArt({ ...pet, config, image: null }, visual);
      if (!host.querySelector("svg")) throw Error("No vector skeleton was found.");
      if (score?.frames.some((f) => f[4]) && !host.querySelector(".pet-arm,.fox-paw"))
        throw Error("This character has no articulated paw.");
      if (c.staticRig !== "yes" && action !== "stop") release = mount2D(host, pet, action, track);
    }
    if (score) {
      let remaining = score.period * score.count * 3 + 2500;
      while (!complete && !fault && remaining > 0) {
        check();
        await new Promise((resolve) => setTimeout(resolve, 40));
        if (!host.closest(".studio-paused")) remaining -= 40;
      }
      if (fault || !complete || changed < 2) throw Error(fault || "I couldn't verify the custom movement.");
    }
    check();
    if (!host.querySelector("svg,canvas")) throw Error("No runtime frame was produced.");
    host.dataset.proven = score ? gesture : action;
    return kind + " · " + (score ? motionName(gesture) : action);
  }
  const ready = draw().catch((e) => {
    if (!ended) {
      release();
      host.textContent = e instanceof Error ? e.message : String(e);
    }
    throw e;
  });
  // Owners can await the same promise when checking a command or approval.
  void ready.catch(() => {});
  return {
    ready,
    dispose() {
      ended = true;
      release();
    },
  };
}
