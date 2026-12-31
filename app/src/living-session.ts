import { invoke } from "@tauri-apps/api/core";
import { mountLiving, readModel, type Scene } from "./living-runtime";
import {
  afterWake,
  missingMove,
  oneShots,
  parseMoves,
  runtimeKind,
  spritePose,
  stateAction,
  travel,
} from "./living-commands";
import { abilityRequest, changeAbility, describeAbility, triggerSteps } from "./living-abilities";
import { composedSteps, decodeMotion, designMotion, designRequest, motionName } from "./motion-score";
import { isPerchRequest, startPerch } from "./living-perch";
import { playSound, stopSound } from "./studio-effects";
import { agentCommand, controlAgent, resetAgentContext } from "./agent-bridge";
import type { PetProfile } from "./pet-types";

type SavePet = (draft: PetProfile) => Promise<PetProfile>;
export type LiveCommand = (text: string, signal: AbortSignal, save?: SavePet) => Promise<string | null>;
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
  let perch: AbortController | undefined;
  let generation = 0;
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
    if (closed) return;
    host.dataset.activity = value || "idle";
    mood = stateAction[value] || value || "idle";
    if (!paused && !work) void draw(mood === "idle" ? pose : mood);
  }
  function endTravel() {
    perch?.abort();
    perch = undefined;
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
    generation++;
    host.dataset.activity = "interrupted";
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
  async function unavailable(plan: string[], saving = false) {
    const format = kind(),
      c = pet.config;
    if (format === "missing" || format === "reference")
      return "No animated runtime for this artwork. Choose an approved rig, sprite sheet or vector design in Studio.";
    if (c.staticRig === "yes")
      return "This companion was approved without movement. Enable motion in Studio first.";
    if (plan.some(decodeMotion) && format === "sheet")
      return "New joint motion requires a vector or 3D rig. Add an animated sprite sequence in Studio for this design.";
    if (!saving && !desktop && plan.some((a) => travel.has(a)))
      return "Open this pet’s floating chat to move it on the desktop.";
    if (plan.includes("glow") && !c.modelKey && c.tail !== "Fox" && c.tail !== "Devil" && c.studioDragon !== "yes")
      return "There is no tail on this character.";
    if (
      format === "sheet" &&
      plan.some((a) => {
        const frame = Number(c["frame_" + spritePose(a)]);
        return (
          !["idle", "follow", "return", "away"].includes(a) &&
          !(Number.isInteger(frame) && frame > 0 && frame <= Number(c.frames))
        );
      })
    )
      return "The sprite sheet has no frame mapping for this action.";
    if (format === "3d" && c.modelKey) {
      const current = pet;
      const source = model || (await readModel(current));
      const { supported3D, supportsScore } = await import("./live-3d");
      if (current !== pet) return "Pet changed. Please try again.";
      model = source;
      const supported = supported3D(source);
      const missing = plan.find((a) => {
        const motion = decodeMotion(a);
        return motion ? !supportsScore(source, motion) : !supported.includes(a);
      });
      if (missing && decodeMotion(missing))
        return "The imported rig needs a matching head or arm joint for this movement.";
      if (missing) return "This model has no verified " + missing + " clip.";
    }
  }
  async function perform(plan: string[], signal: AbortSignal, automatic = false, behind = false) {
    const ticket = generation;
    const issue = await unavailable(plan);
    signal.throwIfAborted();
    if (issue) return issue;
    if (closed || !host.isConnected || ticket !== generation) return "Interrupted.";
    if (paused) return "Paused. Resume before starting another gesture.";
    const c = pet.config;
    if (
      desktop &&
      plan.some((a) => ["follow", "return", "away"].includes(a)) &&
      !confirm("Use the pointer position for this movement? Only this pet moves. Positions are not recorded.")
    )
      return "Pointer movement was not enabled.";
    stop();
    host.dataset.activity = "executing";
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
        const custom = !!decodeMotion(action);
        if (desktop) desktop.dataset.runtimeControl = custom ? "custom" : action;
        pose = action;
        report("Performing " + motionName(action) + " · " + (i + 1) + "/" + plan.length);
        const checked = await draw(action);
        control.signal.throwIfAborted();
        if (travel.has(action)) await move(action);
        if (behind) {
          control.signal.throwIfAborted();
          const restore = () => void invoke("pet_desktop_behind", { stop: true }).catch(() => {});
          control.signal.addEventListener("abort", restore, { once: true });
          try {
            await invoke("pet_desktop_behind", { stop: false });
            control.signal.throwIfAborted();
            endTravel();
            pose = "stop";
            proof.push("Restored the pet after a three-second flight behind other windows");
          } finally {
            control.signal.removeEventListener("abort", restore);
          }
        }
        if (action === "roar") await playSound(c.sound === "deep" ? "deep" : "roar", c.soundSeconds);
        control.signal.throwIfAborted();
        if (host.dataset.proven !== action) throw Error("The requested action did not render.");
        proof.push(checked);
        host.dataset.lastAction = custom ? "custom" : action;
        host.dataset.actionSequence = String(++iteration);
        if (!custom && (automatic || i < plan.length - 1 || oneShots.has(action)))
          await wait(oneShots.has(action) ? 1600 : 1200, control.signal);
        if (custom || oneShots.has(action)) pose = "stop";
      }
      control.signal.throwIfAborted();
      if (!automatic) last = behind ? [] : plan.slice();
      else pose = "idle";
      const detail = proof.join(" → ");
      report(detail);
      return (travel.has(pose) ? "Movement started. " : "Rendered. ") + detail;
    } catch (error) {
      if (work === control) stop();
      if (signal.aborted) throw error;
      return "Interrupted. " + String(error);
    } finally {
      signal.removeEventListener("abort", abort);
      if (work === control) {
        work = undefined;
        host.dataset.activity = travel.has(pose) ? pose : "idle";
        if (automatic || behind) void draw(pose);
      }
    }
  }
  const command: LiveCommand = async (text, signal, save) => {
    signal.throwIfAborted();
    if (closed || !host.isConnected) return "Companion closed.";
    const input = afterWake(text, pet.name) || text.trim();
    if (isPerchRequest(input)) {
      resetAgentContext(false);
      if (!desktop) return "Use this pet’s floating chat to stay beside a window.";
      stop();
      const run = (perch = new AbortController());
      desktop.dataset.runtimeControl = "perch";
      const abort = () => run.abort();
      signal.addEventListener("abort", abort, { once: true });
      try {
        report("Choose a window after granting permission.");
        return await startPerch(
          pet.id,
          run.signal,
          () => paused,
          (message) => {
            if (perch === run) {
              stop();
              report(message);
            }
          },
        );
      } finally {
        signal.removeEventListener("abort", abort);
      }
    }
    if (
      /^(?:(?:please|now|let it|make it|make my (?:dragon|pet|companion))\s+)*fly behind (?:the |my )?(?:active |current |other )?windows?[.?!]?$/i.test(
        input,
      )
    ) {
      resetAgentContext(false);
      if (!desktop) return "Use the floating chat to fly behind other windows.";
      return perform(["fly"], signal, false, true);
    }
    let plan = parseMoves(text, pet.name) ?? composedSteps(input, pet.name, parseMoves);
    // A gesture consumes any previous desktop follow-up without stopping a
    // running task that may be about to receive a pause or resume request.
    if (plan) resetAgentContext(false);
    if (plan && ["stop", "pause", "resume"].includes(plan[0])) {
      const action = plan[0] as "stop" | "pause" | "resume";
      const controlling = controlAgent(action);
      const result = action === "stop" ? stop() : pause(action === "pause");
      return controlling ? "Desktop control request sent." : result;
    }
    let ticket = ++generation;
    const current = () => !closed && host.isConnected && generation === ticket && !signal.aborted;
    const raw = pet.config.abilities;
    const design = !plan ? designRequest(input) : undefined;
    let proposed: string[] | null = null;
    if (design) {
      resetAgentContext(false);
      if (kind() !== "3d" && kind() !== "2d") return "Create a vector or 3D rig before designing new movements.";
      proposed = composedSteps(design.brief, "", parseMoves);
      if (!proposed) {
        state("planning");
        report("Designing a motion with local RIISHE…");
        try {
          const result = await designMotion(design.brief, signal);
          if (result) proposed = [result];
        } catch {
          signal.throwIfAborted();
        } finally {
          if (current()) state("idle");
        }
        if (!current()) return "Interrupted.";
      }
      if (!proposed || !proposed.every(decodeMotion))
        return "I couldn’t build that movement. This rig can slide, lift, lean, nod or raise a paw. Try “sway while nodding twice” or supply a matching clip in Studio.";
      if (!design.name) return perform(proposed, signal);
    }
    if (
      !plan &&
      (design ||
        raw !== undefined ||
        /^(?:please )?(?:teach|learn|list|show|what are|forget|call|remember|save)\b|\b(?:whenever|when|every time)\b/i.test(
          input,
        ))
    ) {
      const request =
        design?.name && proposed ? changeAbility(raw, design.name, proposed) : abilityRequest(input, raw, last);
      if (request) resetAgentContext(false);
      if (request?.kind === "reply") return request.message;
      if (request?.kind === "play") return perform(request.steps, signal, request.automatic);
      if (request?.kind === "change") {
        if (!save) return "Open this pet’s chat to change saved abilities.";
        const { before, after, encoded } = request;
        const original = pet;
        const issue = after && (await unavailable(after.steps, true));
        if (issue) return issue;
        signal.throwIfAborted();
        if (!current() || original !== pet) return "Interrupted. Please try again.";
        const preview = after?.steps.filter(decodeMotion);
        if (preview?.length) {
          const rendered = await perform(preview, signal, true);
          if (!rendered.startsWith("Rendered.")) return rendered;
          // A preview intentionally stops the old pose. Persist only if this
          // is still the profile that was previewed and the user approves.
          ticket = generation;
          if (!current() || pet !== original) return "Interrupted. Please try again.";
        }
        const change = after
          ? (before ? "Replace " + describeAbility(before) + " with " : "Save ") + describeAbility(after)
          : "Forget " + describeAbility(before!);
        if (!confirm(change + " for " + pet.name + " on this device?")) return "No abilities changed.";
        signal.throwIfAborted();
        const config = { ...original.config };
        if (encoded) config.abilities = encoded;
        else delete config.abilities;
        const updated = await save({ ...original, config });
        if (
          updated.id !== original.id ||
          updated.revision !== original.revision + 1 ||
          updated.config.abilities !== encoded ||
          updated.revision < pet.revision
        )
          throw Error("I couldn’t verify the saved ability. Reopen the pet to check it.");
        if (!closed) pet = updated;
        signal.throwIfAborted();
        return after
          ? "Saved " + describeAbility(after) + " for " + pet.name + "."
          : "Forgot “" + before!.name + "” for " + pet.name + ".";
      }
    }
    if (!plan) {
      let activity = "";
      const onSuccess = raw && triggerSteps(raw, "on success");
      const result = await agentCommand(input, signal, pet.id, (value: string) => {
        if (!current()) return;
        activity = value;
        if (value === "success" && onSuccess) host.dataset.activity = value;
        else state(value);
      });
      signal.throwIfAborted();
      if (result !== null) {
        if (current() && !paused && !work) {
          const reaction = activity === "success" && onSuccess;
          if (reaction) {
            const outcome = await perform(reaction, signal, true);
            if (!outcome.startsWith("Rendered.")) return result + " Reaction: " + outcome;
          } else if (activity === "success" || activity === "error") {
            await wait(850, signal);
          }
        }
        return result;
      }
      return missingMove(input)
        ? "I can’t verify that action with the current controls. Try a supported gesture or add the required asset in Studio."
        : null;
    }
    if (plan[0] === "repeat") plan = last.slice();
    if (!plan.length) return "There is no previous action for this companion.";
    return perform(plan, signal);
  };
  let launched = false;
  async function launch() {
    if (launched || !desktop || closed || paused || work || !pet.config.abilities || pet.hidden) return;
    launched = true;
    const greeting = triggerSteps(pet.config.abilities, "on launch");
    if (!greeting) return;
    const outcome = await perform(greeting, new AbortController().signal, true);
    if (!closed && !outcome.startsWith("Rendered.") && !outcome.startsWith("Interrupted")) report(outcome);
  }
  state("idle");
  return {
    launch,
    command,
    state,
    stop,
    pause,
    dispose,
    update(value: PetProfile) {
      if (value.id !== pet.id) throw Error("Pet identity changed.");
      if (closed || value.revision < pet.revision) return;
      generation++;
      if (pet.config.modelKey !== value.config.modelKey) model = undefined;
      pet = value;
      if (!work) state(mood);
    },
    cancel: () => {
      generation++;
      if (work) stop();
    },
    isPaused: () => paused,
    reset: () => {
      last = [];
      resetAgentContext();
    },
  };
}
