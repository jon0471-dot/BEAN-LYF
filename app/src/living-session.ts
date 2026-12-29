import { invoke } from "@tauri-apps/api/core";
import { mountLiving, readModel, type Scene } from "./living-runtime";
import { missingMove, oneShots, parseMoves, runtimeKind, stateAction, travel } from "./living-commands";
import { playSound, stopSound } from "./studio-effects";
import { agentCommand, controlAgent, resetAgentContext } from "./agent-bridge";
import { afterWake } from "./living-commands";
import type { PetProfile } from "./pet-types";

export type LiveCommand = (text: string, signal: AbortSignal) => Promise<string | null>;
export function livingSession(
  host: HTMLElement,
  initial: PetProfile,
  report: (msg: string) => void,
  desktop?: HTMLElement,
) {
  let pet = initial,
    scene: Scene | undefined,
    pose = "idle",
    mood = "idle",
    last: string[] = [];
  let paused = false,
    closed = false,
    model: string | undefined;
  let moving = 0,
    iteration = 0;
  let timer: number | undefined;
  let work: AbortController | undefined;
  const kind = () => runtimeKind(pet.config, !!pet.image);
  function draw(action: string) {
    scene?.dispose();
    const next = (scene = mountLiving(host, pet, action, model));
    void next.ready.catch((e) => {
      if (scene === next && !closed) report(String(e));
    });
    return next.ready;
  }
  function state(value: string) {
    mood = stateAction[value] || value || "idle";
    if (!closed && !paused && !work) void draw(mood === "idle" ? pose : mood);
  }
  function endTravel() {
    moving++;
    clearTimeout(timer);
  }
  function pause(value: boolean) {
    paused = value;
    host.classList.toggle("studio-paused", value);
    for (const a of host.getAnimations?.({ subtree: true }) || []) {
      if (value && a.playState === "running") a.pause();
      else if (!value && a.playState === "paused") a.play();
    }
    if (value) stopSound();
    return value ? "Paused." : "Resumed.";
  }
  function stop() {
    work?.abort();
    work = undefined;
    endTravel();
    stopSound();
    if (desktop) desktop.dataset.runtimeControl = "stopped";
    pause(false);
    pose = "stop";
    if (!closed) void draw(pose);
    return "Stopped.";
  }
  function dispose() {
    closed = true;
    stop();
    scene?.dispose();
    resetAgentContext();
  }
  async function move(action: string) {
    const id = ++moving;
    let phase = 0;
    const once = /^(?:away|bottom|top)/.test(action);
    async function step() {
      if (id !== moving || closed || !host.isConnected) return;
      if (!paused && !document.hidden && !host.matches(":active") && !desktop?.querySelector("details[open]")) {
        await invoke("pet_desktop_step", { id: pet.id, motion: action, phase });
        phase++;
        if (once || (action === "return" && phase >= 90)) return;
      }
      if (id === moving)
        timer = window.setTimeout(
          () =>
            void step().catch((e) => {
              if (id === moving) {
                stop();
                report("Movement interrupted. " + String(e));
              }
            }),
          document.hidden || document.documentElement.classList.contains("low-resource") ? 360 : 65,
        );
    }
    await step();
  }
  async function wait(ms: number, signal: AbortSignal) {
    let remaining = ms;
    while (remaining > 0) {
      signal.throwIfAborted();
      if (closed || !host.isConnected) throw Error("The companion was closed.");
      await new Promise((resolve) => setTimeout(resolve, 50));
      if (!paused) remaining -= 50;
    }
  }
  const command: LiveCommand = async (text, signal) => {
    signal.throwIfAborted();
    let plan = parseMoves(text, pet.name);
    if (!plan) {
      const result = await agentCommand(afterWake(text, pet.name) || text, signal, pet.id);
      if (result !== null) return result;
      return missingMove(text)
        ? "I can’t verify that action with the current controls. Try a supported gesture or add the required asset in Studio."
        : null;
    }
    if (["stop", "pause", "resume"].includes(plan[0]) && controlAgent(plan[0] as "pause" | "resume" | "stop"))
      return "Desktop control request sent.";
    if (plan[0] === "stop") return stop();
    if (plan[0] === "pause") return pause(true);
    if (plan[0] === "resume") return pause(false);
    if (plan[0] === "repeat") plan = last.slice();
    if (!plan.length) return "There is no previous action for this companion.";
    const format = kind(),
      c = pet.config;
    if (format === "missing" || format === "reference")
      return "No animated runtime for this artwork. Choose an approved rig, sprite sheet or vector design in Studio.";
    if (c.staticRig === "yes")
      return "This companion was approved without movement. Enable motion in Studio first.";
    if (!desktop && plan.some((a) => travel.has(a)))
      return "Open this pet’s floating chat to move it on the desktop.";
    if (plan.includes("glow") && !c.modelKey && c.tail !== "Fox" && c.tail !== "Devil" && c.studioDragon !== "yes")
      return "There is no tail on this character.";
    if (
      format === "sheet" &&
      plan.some(
        (a) =>
          !["idle", "follow", "return", "away"].includes(a) &&
          !c["frame_" + (Object.keys(stateAction).find((k) => stateAction[k] === a) || a)],
      )
    )
      return "The sprite sheet has no frame mapping for this action.";
    if (format === "3d" && c.modelKey) {
      model ??= await readModel(pet);
      const { supported3D } = await import("./live-3d");
      const supported = supported3D(model);
      const missing = plan.find((a) => !supported.includes(a));
      if (missing) return "This model has no verified " + missing + " clip.";
    }
    signal.throwIfAborted();
    if (closed) return "Companion closed.";
    if (
      desktop &&
      plan.some((a) => ["follow", "return", "away"].includes(a)) &&
      !confirm("Use the pointer position for this movement? Only this pet moves. Positions are not recorded.")
    )
      return "Pointer movement was not enabled.";
    stop();
    const control = (work = new AbortController());
    const abort = () => {
      if (work === control) stop();
    };
    signal.addEventListener("abort", abort, { once: true });
    const proof: string[] = [];
    try {
      for (const [i, action] of plan.entries()) {
        control.signal.throwIfAborted();
        endTravel();
        if (desktop) desktop.dataset.runtimeControl = action;
        pose = action;
        report("Performing " + action + " · " + (i + 1) + "/" + plan.length);
        const checked = await draw(action);
        control.signal.throwIfAborted();
        if (travel.has(action)) await move(action);
        if (action === "roar") await playSound(c.sound === "deep" ? "deep" : "roar", c.soundSeconds);
        control.signal.throwIfAborted();
        if (host.dataset.proven !== action) throw Error("The requested action did not render.");
        proof.push(checked);
        host.dataset.lastAction = action;
        host.dataset.actionSequence = String(++iteration);
        if (i < plan.length - 1 || oneShots.has(action))
          await wait(oneShots.has(action) ? 1600 : 1200, control.signal);
        if (oneShots.has(action)) pose = "stop";
      }
      control.signal.throwIfAborted();
      last = plan.slice();
      const detail = proof.join(" → ");
      report(detail);
      return (travel.has(pose) ? "Movement started. " : "Rendered. ") + detail;
    } catch (error) {
      if (work === control) stop();
      if (signal.aborted) throw error;
      return "Interrupted. " + String(error);
    } finally {
      signal.removeEventListener("abort", abort);
      if (work === control) work = undefined;
    }
  };
  state("idle");
  return {
    command,
    state,
    stop,
    pause,
    dispose,
    update(value: PetProfile) {
      if (value.id !== pet.id) throw Error("Pet identity changed.");
      if (pet.config.modelKey !== value.config.modelKey) model = undefined;
      pet = value;
      if (!work) state(mood);
    },
    cancel: () => {
      if (work) stop();
    },
    isPaused: () => paused,
    reset: () => {
      last = [];
      resetAgentContext();
    },
  };
}
