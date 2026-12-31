import type { PetProfile } from "./pet-types";
import type { PoseTrack } from "./motion-score";
import "./live-2d.css";

const tau = Math.PI * 2;
const unit = (n: number) => Math.max(0, Math.min(1, n));
const smooth = (n: number) => unit(n) ** 2 * (3 - 2 * unit(n));
const pulse = (progress: number, center: number, width: number) => smooth(1 - Math.abs(progress - center) / width);
const round = (n: number) => Math.round(n * 1000) / 1000;
const group = () => document.createElementNS("http://www.w3.org/2000/svg", "g");

function joint(target: Element, name: string, cx = 0, cy = 0) {
  // Preserve authored rotations, mirrored limbs and any viseme transforms inside the joint.
  const bone = group();
  bone.dataset.joint = name;
  target.before(bone);
  bone.append(target);
  let previous = "";
  return (angle = 0, x = 0, y = 0, sx = 1, sy = 1) => {
    const value = `translate(${round(cx + x)} ${round(cy + y)}) rotate(${round(angle)}) scale(${round(sx)} ${round(sy)}) translate(${-cx} ${-cy})`;
    if (previous !== value) bone.setAttribute("transform", previous = value);
  };
}

// The flame and shock waves share the head's transform so their origin stays at the mouth.
function effects(action: string, head: Element, mouth: Element | null, dragon: boolean) {
  const flame = action === "fire" || action === "bluefire";
  const roar = action === "roar";
  if (!flame && !roar && action !== "celebrate" && action !== "react") return;
  const layer = group();
  layer.dataset.particles = action;
  layer.setAttribute("stroke", "none");
  const blue = action === "bluefire";
  const colors = blue ? ["#217dff", "#61eeff", "#eeffff"] : ["#fa5723", "#ffaf24", "#fff2a5"];
  if ((flame || roar) && mouth) {
    mouth.parentElement!.append(layer);
    layer.setAttribute("transform", dragon ? "translate(110 116)" : "translate(0 27)");
  } else {
    head.append(layer);
    if (dragon) layer.setAttribute("transform", "translate(110 87)");
  }
  const plume = group();
  if (flame) {
    plume.innerHTML = `<path fill="${colors[0]}" d="M0 0Q28 2 37 18L37 9Q57 28 79 16L73 27L98 22Q88 48 64 50L74 57Q32 57 0 0Z"/>
      <path fill="${colors[1]}" d="M0 0Q35 17 47 33L46 24Q58 36 80 32Q58 57 27 28Z"/>
      <path fill="${colors[2]}" d="M0 0Q29 15 39 32Q14 22 0 0Z"/>`;
    layer.append(plume);
  }
  const motes = Array.from({ length: roar ? 3 : 14 }, (_, i) => {
    const shape = document.createElementNS("http://www.w3.org/2000/svg", "path");
    shape.setAttribute("d", roar ? "M-38 -12Q-50 0 -38 12M38 -12Q50 0 38 12"
      : "M0 -7Q1 -1 5 0Q1 1 0 7Q-1 1 -5 0Q-1 -1 0 -7");
    shape.setAttribute("fill", roar ? "none" : (flame ? colors : ["#ffce66", "#93f3ff", "#ff89bf"])[i % 3]);
    if (roar) {
      shape.setAttribute("stroke", "#ffe4a0");
      shape.setAttribute("stroke-width", "3");
      shape.setAttribute("stroke-linecap", "round");
    }
    layer.append(shape);
    return shape;
  });
  return (u: number, amount: number) => {
    layer.setAttribute("opacity", String(round(amount)));
    if (!amount) return;
    if (flame) plume.setAttribute("transform", `rotate(${4 * Math.sin(u * 36)}) scale(${amount} ${amount * (1 + 0.13 * Math.cos(u * 51))})`);
    motes.forEach((shape, i) => {
      const t = (u * (roar ? 2 : 3) + i / motes.length) % 1;
      const angle = i * 2.4;
      const x = flame ? 90 * t : (75 + 24 * t) * Math.cos(angle);
      const y = flame ? 34 * t + 25 * Math.sin(angle) * t : 68 * Math.sin(angle) - 28 * t;
      shape.setAttribute("opacity", String(round(Math.sin(t * Math.PI))));
      shape.setAttribute("transform", roar ? `scale(${0.65 + t * 1.45})`
        : `translate(${round(x)} ${round(y)}) rotate(${round(t * 150)}) scale(${flame ? 0.6 : 1})`);
    });
  };
}

const mounted = new WeakMap<HTMLElement, () => void>();

function openPortal(svg: SVGSVGElement, center: number) {
  const layer = group();
  layer.dataset.particles = "portal";
  layer.setAttribute("fill", "none");
  layer.innerHTML = '<circle r="89" fill="#271450" fill-opacity=".8" stroke="#8452ff" stroke-width="9"/>' +
    '<circle r="88" stroke="#b0ffff" stroke-width="3"/>' +
    '<circle r="81" stroke="#6c91ff" stroke-width="5" stroke-dasharray="42 9 4 8"/>';
  const orbit = group();
  orbit.innerHTML = '<circle r="97" stroke="#df91ff" stroke-width="2" stroke-dasharray="26 12"/>';
  for (let i = 0; i < 8; i++) {
    const star = document.createElementNS(svg.namespaceURI, "path");
    star.setAttribute("d", "M-6 -96Q0 -96 0 -106Q0 -96 6 -96Q0 -96 0 -86Q0 -96 -6 -96");
    star.setAttribute("fill", "#dcffff");
    star.setAttribute("transform", "rotate(" + 45 * i + ")");
    orbit.append(star);
  }
  layer.append(orbit);
  svg.prepend(layer);
  return {
    draw(u: number, size: number) {
      layer.setAttribute("opacity", String(round(size)));
      layer.setAttribute("transform", "translate(" + center + " " + center + ") scale(" +
        round(size * center / 110) + ") rotate(" + round(u * 210) + ")");
      orbit.setAttribute("transform", "rotate(" + round(-u * 480) + ")");
    },
    dispose: () => layer.remove(),
  };
}

export function mount2D(host: HTMLElement, pet: PetProfile, action: string, track?: PoseTrack): () => void {
  mounted.get(host)?.();
  const art = host.matches(".pet-art") ? host : host.querySelector<HTMLElement>(".pet-art");
  const svg = art?.querySelector<SVGSVGElement>(".studio-body > svg:not(.studio-burst)");
  const skull = svg?.querySelector(".pet-head, .wyrm-head");
  if (!art || !svg || !skull) return () => {};
  const dragon = skull.classList.contains("wyrm-head");
  const fox = svg.dataset.subject === "Fox";
  const pose = art.dataset.state;
  const sleep = action === "sleep" || pose === "sleeping";
  const talk = action === "talk" || pose === "speaking";
  const listen = action === "listen" || (pose === "listening" && action !== "curious");
  const think = action === "think" || pose === "thinking";
  const sad = action === "sad" || pose === "sad";
  const happy = action === "happy" || (action === "idle" && pose === "happy");
  const fly = action === "fly";
  const run = ["run", "away", "return"].includes(action);
  const walk = run || action === "walk" || action === "follow";
  const flip = action === "backflip";
  const dance = action === "dance";
  const joyful = action === "celebrate";
  const angry = action === "angry";
  const fire = action === "fire" || action === "bluefire" || action === "roar";
  const motion = art.dataset.motion;
  const still = motion === "Still" && action === "idle" && pose === "idle";
  const resting = action === "idle" || sleep;
  const ledge = svg.querySelector(".studio-ledge");
  const leaving = !!track || fly || walk || flip || action === "jump" || action === "land" || action === "portal";
  const perched = !!ledge && !leaving;
  const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)");
  const seed = Array.from(pet.id || pet.name || "").reduce((v, char) => (v * 31 + char.charCodeAt(0)) % 997, 0) / 997;
  const gentle = /gentle|calm|shy|quiet/i.test(pet.personality);
  const speed = Math.max(0.3, Math.min(3, Number(pet.config.speed) || 1));
  const pace = speed * (gentle ? 0.84 : 1) * (0.92 + 0.16 * seed);

  art.setAttribute("data-live-2d", action);
  if (ledge && leaving) ledge.setAttribute("visibility", "hidden");
  const body = group();
  body.append(...svg.childNodes);
  svg.append(body);
  const portal = action === "portal" ? openPortal(svg, dragon ? 110 : 130) : undefined;
  const root = joint(body, "root", dragon ? 110 : 130, flip || portal || track ? (dragon ? 110 : 130) : (dragon ? 200 : 236));
  const head = joint(skull, "head", dragon ? 110 : 0, dragon ? 125 : 39);
  const brush = svg.querySelector(".pet-tail:not(:empty), .wyrm-tail");
  const tail = brush && joint(brush, "tail", dragon ? 125 : 23, dragon ? 174 : 110);
  const mouth = skull.querySelector(".pet-art-mouth");
  const particles = effects(action, skull, mouth, dragon);
  const jaw = mouth && joint(mouth, "mouth", dragon ? 110 : 0, dragon ? 116 : 27);
  const eyes = Array.from(skull.querySelectorAll(".pet-eye, .wyrm-eye"), (eye, i) => {
    if (angry) {
      const brow = document.createElementNS("http://www.w3.org/2000/svg", "path");
      brow.setAttribute("data-brow", "");
      brow.setAttribute("d", dragon && !i ? "M-13 -19L12 -9" : "M-12 -9L13 -19");
      brow.setAttribute("stroke", "#291937");
      brow.setAttribute("stroke-width", "4");
      brow.setAttribute("stroke-linecap", "round");
      eye.after(brow);
    }
    return joint(eye, "eye");
  });
  const wings = Array.from(svg.querySelectorAll(".wyrm-wing, .pet-wing"), wing =>
    joint(wing, "wing", dragon ? 85 : 28, dragon ? 137 : 97));
  const ears = Array.from(svg.querySelectorAll(".fox-ear"), ear => joint(ear, "ear", 45, -30));
  // The dragon is drawn left-to-right. Other species mirror their right-side geometry.
  const arms = Array.from(svg.querySelectorAll(".pet-arm, .fox-paw"), (arm, i) =>
    joint(arm, "arm", fox ? 20 : dragon ? (i ? 148 : 72) : pose === "excited" ? 36 : 53,
      fox ? 82 : dragon ? 134 : 55));
  const feet = Array.from(svg.querySelectorAll(".pet-foot"), (foot, i) =>
    joint(foot, "foot", dragon ? (i ? 140 : 80) : 22, dragon ? 185 : 117));

  let pointerX = 0, pointerY = 0;
  const point = (event: PointerEvent) => {
    const rect = art.getBoundingClientRect();
    if (!rect.width) return;
    pointerX = unit((event.clientX - rect.left) / rect.width) * 2 - 1;
    pointerY = unit((event.clientY - rect.top) / rect.width) * 2 - 1;
  };

  function draw(ms: number) {
    const [slide,liftBy,roll,nod,paw] = track?.(ms) ?? [0,0,0,0,0];
    // One-shot timing follows the command clock. Idle and locomotion use the pet's own tempo.
    const u = unit(ms / 1600);
    const t = ms * pace / 1000;
    const phase = t * tau;
    const breath = Math.sin(phase / (sleep ? 5.2 : 3.4) + seed * tau);
    const sway = Math.sin(phase / 2.7 + seed * tau);
    const active = smooth(u / 0.18) * smooth((1 - u) / 0.18);
    const wake = action === "wake" ? 1 - smooth(u / 0.45) : 0;
    const stretchArms = action === "wake" ? 0.6 * pulse(u, 0.5, 0.3) : 0;
    const drowsy = sleep ? 1 : wake;
    const step = walk ? Math.sin(phase * (run ? 2.15 : 1.1)) : 0;
    const groove = dance ? Math.sin(phase * 1.12) : 0;
    const bounce = joyful ? active * Math.abs(Math.sin(u * tau * 1.5))
      : happy ? Math.abs(Math.sin(phase)) : motion === "Bounce" && resting ? (1 - sway) * 0.35 : 0;
    const jump = action === "jump" || flip;
    const air = unit((u - 0.16) / 0.58);
    const lift = jump ? 4 * air * (1 - air) : 0;
    const land = action === "land";
    const squash = jump ? pulse(u, 0.12, 0.1) + pulse(u, 0.79, 0.1) : land ? pulse(u, 0.38, 0.16) : 0;
    const surprise = action === "react" ? pulse(u, 0.24, 0.21) : 0;
    const speech = talk ? Math.sin(phase * 1.8) : 0;
    const wave = action === "wave" ? active : 0;

    const lean = (motion === "Sway" ? sway * 2.5 : 0) + 3 * step + 8 * groove - 3 * wave;
    const y = -lift * (flip ? 21 : 32) - 9 * bounce - 7 * surprise - (fly ? 13 + 7 * sway : 0)
      - Math.abs(step) * (run ? 6 : 3) - (land ? 23 * (1 - smooth(u / 0.32)) : 0)
      - (resting && !sleep && motion === "Float" ? 2 * (1 + breath) : 0);
    const tuck = portal ? 0.25 * pulse(u, 0.5, 0.46) : flip ? 0.19 * lift : 0;
    portal?.draw(u, active);
    const stretch = 0.01 * breath - 0.1 * squash - 0.07 * drowsy;
    if (!perched) root(lean + roll - (flip ? 360 * smooth(air) : 0), 5 * step + 8 * groove + slide, y-liftBy,
      1 - tuck - stretch * 0.35, 1 - tuck + stretch);

    const tilt = listen ? 9 + 2 * sway : think ? -11 : sad ? 7 : action === "curious" ? 13 : 0;
    head(tilt + nod*0.6 + 9 * drowsy + 2 * sway - 5 * groove - 4 * surprise - 3 * speech + 3 * pointerX,
      3 * pointerX + (angry ? 1.2 * Math.sin(phase * 5) : 0),
      nod * 0.33 + 10 * drowsy + (sad ? 6 : 0) - 1.6 * breath + 2 * speech - 3 * bounce - (fire ? 4 * active : 0));
    const blink = action === "blink" ? pulse(u, 0.2, 0.09) : pulse(t % (3.4 + seed * 1.7), 2.25, 0.13);
    const lids = sleep && pose === "sleeping" && !dragon ? 1
      : Math.max(0.06, 1 - Math.max(blink, drowsy)) * (angry ? 0.65 : sad ? 0.82 : 1 + 0.18 * surprise);
    const glance = 3 * pointerX + (think ? 3 : listen ? 0 : 1.6 * sway);
    eyes.forEach((eye, i) => eye(0, !dragon && i ? -glance : glance,
      2 * pointerY + (think ? -4 : sad ? 3 : listen ? -2 : 0), 1, lids));
    const speaking = talk && !art?.closest("[data-viseme]");
    const opening = speaking ? 0.72 + 0.45 * Math.sin(phase * 3.8) :
      fire ? 1 + active * (0.45 + 0.12 * Math.sin(phase * 6)) : 1 + 0.32 * surprise;
    jaw?.(0, 0, 0, fire ? 1 + 0.22 * active : 1, opening);

    const flutter = Math.sin(phase * (fly ? 2.65 : 0.55));
    for (const wing of wings) wing((dragon ? 1 : -1) * (fly ? 11 + 19 * flutter : 3 * sway),
      0, 0, 1, fly ? 0.81 + 0.21 * flutter : 1 + 0.04 * flutter);
    const wag = Math.sin(phase * (happy || joyful ? 1.6 : 0.5) + seed * tau);
    tail?.(wag * (sleep ? 1.5 : fox ? 5 : 10) - 4 * step + (sad ? 9 : 0));
    ears.forEach((ear, i) => ear(3 * breath + (i ? 4 : -4) * sway + 14 * drowsy - 5 * surprise));
    arms.forEach((arm, i) => {
      const right = dragon ? i === 1 : i === 0;
      const direction = right ? 1 : -1;
      const mirror = dragon ? direction : 1;
      const hello = right ? wave : 0;
      const raise = (joyful ? active : 0) + 0.4 * lift + 0.48 * surprise + stretchArms;
      const swing = direction * (22 * step + 23 * groove) - (dance ? 42 : 0) + (talk ? 8 * speech - 12 : 0);
      const reach = hello * ((dragon || fox ? 105 : 129) + 19 * Math.sin(u * tau * 3.5)) + raise * (pose === "excited" ? 44 : 83);
      arm(mirror * (swing - reach - (right ? paw : 0) + 2 * breath), mirror * hello * (fox ? 7 : 3),
        -5 * hello - (fox ? Math.max(0, direction * step) * 10 : 0));
    });
    feet.forEach((foot, i) => {
      const leg = (i ? -1 : 1) * (step + groove);
      foot(leg * 13, 3 * leg, -(run ? 13 : 9) * Math.max(0, leg) - 4 * lift);
    });
    particles?.(u, active);
  }

  let frame = 0, elapsed = 0, last: number | undefined, painted = 0;
  function dispose() {
    if (mounted.get(host) !== dispose) return;
    mounted.delete(host);
    window.cancelAnimationFrame?.(frame);
    window.removeEventListener("pointermove", point);
    art!.removeAttribute("data-live-2d");
    portal?.dispose();
    if (ledge && leaving) ledge.removeAttribute("visibility");
    for (const extra of body.querySelectorAll("[data-particles], [data-brow]")) extra.remove();
    for (const bone of body.querySelectorAll("[data-joint]")) bone.replaceWith(...bone.childNodes);
    body.parentElement?.replaceWith(...body.childNodes);
  }
  function tick(now: number) {
    if (!art?.isConnected) return dispose();
    const delta = now - (last ?? now);
    last = now;
    if (!document.hidden && !art.closest(".studio-paused") && (track || !art.closest(".low-resource")) && !reduced?.matches) {
      elapsed += delta;
      if (elapsed - painted >= (resting && !talk || art.closest(".low-resource") ? 60 : 16)) {
        draw(elapsed);
        painted = elapsed;
      }
    }
    frame = window.requestAnimationFrame(tick);
  }
  mounted.set(host, dispose);
  if (action !== "stop" && !still) {
    draw(0);
    if (action === "follow") window.addEventListener("pointermove", point);
    if (window.requestAnimationFrame) frame = window.requestAnimationFrame(tick);
  }
  return dispose;
}
