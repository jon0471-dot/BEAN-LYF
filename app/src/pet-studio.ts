import { invoke, isTauri } from "@tauri-apps/api/core";
import { baseLook, color, expressions, frameCount, imagePattern, petArt, species } from "./pet-art";
import type { PetProfile } from "./pet-types";
import { inspectPicture } from "./studio-inspection";
import { constrainDesign, instructions, missingInput, unknownSubject, specify, assess, blocked } from "./studio-intent";
import "./pet-studio.css";

const personalities = ["Friendly", "Funny", "Cute", "Intelligent", "Sarcastic", "Shy", "Energetic", "Calm", "Protective", "Professional", "Custom"];
const languages = { auto: "Match my language", en: "English", hi: "Hindi", ta: "Tamil", te: "Telugu", kn: "Kannada", ml: "Malayalam" };
const palette: Record<string, string> = {
  red: "#e76468", gold: "#e9b754", orange: "#fc975d", yellow: "#ffd969", green: "#6cca92",
  mint: "#93ebcb", teal: "#319d9d", cyan: "#00e6ff", blue: "#518bea", navy: "#445483",
  lavender: "#bcabff", purple: "#9a79e8", violet: "#9b68db", pink: "#fb95b9", brown: "#995f48",
  black: "#252840", white: "#faf6ee", silver: "#bfcce0", grey: "#999fab", gray: "#999fab",
};
const kinds: [string, RegExp][] = [
  ["Robot", /\b(robot|android|mech|bot)\b/i], ["Animal", /\b(animal|cat|dog|bunny|rabbit|fox|kitten|bear|puppy)\b/i],
  ["Alien", /\b(alien|extraterrestrial)\b/i], ["Monster", /\b(monster|ogre)\b/i],
  ["Fantasy", /\b(fantasy|dragon|unicorn|fairy|elf)\b/i], ["Anime", /\banime\b/i],
  ["Human", /\b(human|person)\b/i], ["Creature", /\bcreature\b/i], ["Custom", /\bcustom\b/i],
];

// Offline phrase matching is deliberately independent of the optional image model.
export function describePet(pet: PetProfile, text: string): PetProfile {
  const description = text.trim().slice(0, 1200);
  const lower = instructions(description).positive.toLowerCase();
  const match = kinds.find(([, pattern]) => pattern.test(lower))?.[0];
  const c: PetProfile["config"] = { ...pet.config, appearanceBrief: description };
  if (match && match !== c.species) Object.assign(c, baseLook(match));
  const colorWords = new RegExp(`\\b(${Object.keys(palette).join("|")})\\b(?:[ -]+(eyes?|irises|hair|fur|skin|body|clothing|hoodie|dress|scarf))?`, "g");
  let primary = "", accent = pet.accent;
  for (const hit of lower.matchAll(colorWords)) {
    const paint = palette[hit[1]];
    if (/^(eye|eyes|irises)$/.test(hit[2])) c.eyeColor = paint;
    else if (hit[2] === "hair") { c.hairColor = paint; if (c.hair === "None") c.hair = "Crop"; }
    else if (/^(hoodie|dress|scarf|clothing)$/.test(hit[2])) accent = paint;
    else if (!primary || hit[2]) primary = paint;
  }
  if (primary) c.skin = primary;
  if (/\b(tiny|small|short|mini)\b/.test(lower)) c.height = "76";
  if (/\b(tall|giant|large)\b/.test(lower)) c.height = "100";
  if (/\b(big|large|oversized) head\b/.test(lower)) c.proportion = "112";
  if (/\b(glow|glowing|neon)\b/.test(lower)) c.effect = "Glow";
  if (/\b(starry|sparkly|stars)\b/.test(lower)) c.effect = "Stars";
  if (/\b(bouncy|energetic|excitable)\b/.test(lower)) c.animation = "Bounce";
  if (/\banime\b/.test(lower)) c.eyes = "Gem";
  if (/\b(wings|winged)\b/.test(lower)) c.wings = /\b(bat|dragon)\b/.test(lower) ? "Bat" : "Fairy";
  if (/\b(horns|horned)\b/.test(lower)) c.horns = /\bcurled\b/.test(lower) ? "Curled" : "Pointed";
  if (/\btail\b/.test(lower)) c.tail = /\bdevil\b/.test(lower) ? "Devil" : "Fox";
  if (/\b(bunny|rabbit)\b/.test(lower)) c.ears = "Bunny";
  if (/\bbear\b/.test(lower)) c.ears = "Bear";
  for (const [key, choices] of Object.entries({
    clothing: ["Hoodie", "Dress", "Scarf"], accessory: ["Headphones", "Glasses", "Crown", "Bow"],
    body: ["Slender", "Plump"], hair: ["Waves", "Crop", "Twintails"],
  })) {
    const chosen = choices.find(word => new RegExp(`\\b${word}\\b`, "i").test(lower));
    if (chosen) c[key] = chosen;
  }
  const personality = personalities.find(p => new RegExp(`\\b${p}\\b`, "i").test(lower)) ?? pet.personality;
  const spoken = Object.entries(languages).filter(([, name]) => lower.includes(name.toLowerCase()));
  if (spoken.length) c.language = spoken.length > 1 ? "auto" : spoken[0][0];
  if (spoken.length || /\b(calls?|speak|jokes?|help|loves?|personality|likes?)\b/.test(lower)) {
    c.personalityDescription = description.slice(0, 500);
  }
  return constrainDesign(pet,{ ...pet, accent, personality, config: c },description,!pet.config.species || !!match && match!==pet.config.species);
}

function summarize(c: PetProfile["config"]) {
  return `${c.skin} ${c.species}, ${c.body} body, ${c.head} head, ${c.eyeColor} ${c.eyes} eyes`
    + ["ears", "hair", "clothing", "accessory", "wings", "horns", "tail"]
      .filter(k => c[k] && c[k] !== "None").map(k => `, ${c[k]} ${k}`).join("");
}

const maxBytes = 4 * 1024 * 1024;
type Picture = { uri: string; width: number; height: number };
export function checkHeader(header: ArrayBuffer) {
  const bytes = new Uint8Array(header);
  const view = new DataView(header);
  const prefix = String.fromCharCode(...bytes.subarray(0, 8));
  const png = prefix === "\x89PNG\r\n\x1a\n" && bytes.length >= 24 && view.getUint32(12) === 0x49484452;
  const gif = /^GIF8[79]a/.test(prefix) && bytes.length >= 10;
  if (!png && !gif) throw new Error("Choose a PNG, GIF or horizontal PNG sprite sheet.");
  const width = png ? view.getUint32(16) : view.getUint16(6, true);
  const height = png ? view.getUint32(20) : view.getUint16(8, true);
  if (!width || !height || width > 2048 || height > 2048) throw new Error("Each side must be 1–2048 pixels.");
  return { width, height, mime: png ? "image/png" : "image/gif" };
}

async function decodePicture(uri: string) {
  if (!imagePattern.test(uri) || uri.length > Math.ceil(maxBytes / 3) * 4 + 32) throw new Error("Choose a PNG or GIF up to 4 MiB.");
  const image = new Image();
  image.src = uri;
  await image.decode();
  const { naturalWidth: width, naturalHeight: height } = image;
  if (!width || !height || width > 2048 || height > 2048) throw new Error("Each side must be 1–2048 pixels.");
  return { uri, width, height };
}

export async function readPicture(file: File): Promise<Picture> {
  if (!file.size || file.size > maxBytes) throw new Error("Choose a nonempty image up to 4 MiB.");
  const { mime, width, height } = checkHeader(await file.slice(0, 24).arrayBuffer());
  const uri = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("This picture could not be read."));
    reader.readAsDataURL(file.slice(0, file.size, mime));
  });
  const picture = await decodePicture(uri);
  if (picture.width !== width || picture.height !== height) throw new Error("The image size changed during import.");
  return picture;
}

type Reply = { status: string; request_id?: string; error?: string; events?: { kind: string; data_uri?: string }[] };
// The caller supplies a PNG only after consent for this invocation. Never infer it from draft.image.
export async function generate(draft: PetProfile, cancelled: () => boolean, referenceUri?: string) {
  if (cancelled()) throw new Error("Generation stopped.");
  const request = (method: string, params: Record<string, unknown>) => invoke<Reply>("riishe_request", { method, params });
  const brief = {
    companion_id: "studio-draft", name: draft.name.trim() || "Bean",
    appearance: draft.config.appearanceBrief?.trim() || summarize(draft.config),
    style: "Follow the supplied description and exclusions. Preserve the subject, proportions, colors and style.",
    width: 512, height: 512, steps: 20, seed: crypto.getRandomValues(new Uint32Array(1))[0] >>> 1,
  };
  let started: Reply;
  if (referenceUri !== undefined) {
    const prefix = "data:image/png;base64,";
    if (!referenceUri.startsWith(prefix) || referenceUri.length > prefix.length + Math.ceil(maxBytes / 3) * 4
      || !imagePattern.test(referenceUri)) throw new Error("Choose a PNG reference up to 4 MiB.");
    started = await invoke<Reply>("reference_generate", {
      request: brief, pngBase64: referenceUri.slice(prefix.length), consent: true, previewOnly: true,
    });
  } else {
    started = await request("image.generate.start", { ...brief, preview_only: true });
  }
  if (started.status !== "accepted" || !started.request_id) throw new Error(started.error || "LAXII is unavailable.");
  const args = { request_id: started.request_id };
  const deadline = Date.now() + 450_000;
  try {
    let uri: string | undefined;
    while (!cancelled() && Date.now() < deadline) {
      const reply = await request("image.poll", args);
      if (cancelled()) break;
      // The worker can emit its last event just before the job status changes.
      uri ??= reply.events?.find(e => e.kind === "preview")?.data_uri;
      if (reply.status === "completed" && uri) {
        const picture = await decodePicture(uri);
        if (cancelled()) break;
        return picture;
      }
      if (reply.status !== "running") throw new Error(reply.error || "No preview was produced.");
      await new Promise(resolve => setTimeout(resolve, 350));
    }
    await request("image.cancel", args);
    throw new Error(cancelled() ? "Generation stopped." : "The local model timed out.");
  } finally {
    await request("image.close", args).catch(() => undefined);
  }
}

function field(label: string, key: string, control: string, wide = false) {
  return `<label${wide ? ' class="ps-wide"' : ""}><span>${label}</span>${control.replace("FIELD", `data-key="${key}"`)}</label>`;
}
function picker(label: string, key: string, choices: string[]) {
  return field(label, key, `<select FIELD>${choices.map(choice => `<option>${choice}</option>`).join("")}</select>`);
}
function paint(label: string, key: string) {
  return field(label, key, '<input type="color" FIELD>');
}
function slider(label: string, key: string, min: number, max: number) {
  return field(label, key, `<input type="range" min="${min}" max="${max}" FIELD>`);
}
function details(label: string, key: string, hint: string) {
  return field(label, key, `<textarea rows="2" maxlength="500" placeholder="${hint}" FIELD></textarea>`, true);
}
const titleCase = (value: string) => value[0].toUpperCase() + value.slice(1);
const panels: Record<string, string> = {
  Design: `<p class="ps-wide">Choosing a species loads its colours and parts. Fine-tune any of them below.</p>
    ${picker("Species", "species", species)}
    ${picker("Body shape", "body", ["Bean","Suit","Slender","Plump"])}
    ${picker("Head shape", "head", ["Round","Squircle","Pear"])}
    ${picker("Eye shape", "eyes", ["Round","Dot","Pill","Slant","Gem"])}
    <div class="ps-swatches ps-wide">${paint("Skin", "skin")}${paint("Eyes", "eyeColor")}${paint("Hair", "hairColor")}${paint("Accent", "accent")}</div>
    ${picker("Hairstyle", "hair", ["None","Crop","Waves","Twintails"])}
    ${picker("Clothing", "clothing", ["None","Scarf","Hoodie","Dress"])}
    ${picker("Accessory", "accessory", ["None","Headphones","Glasses","Bow","Crown"])}
    ${picker("Ears", "ears", ["None","Cat","Bunny","Bear","Fin","Fox"])}
    ${picker("Wings", "wings", ["None","Fairy","Bat"])}
    ${picker("Horns", "horns", ["None","Curled","Pointed"])}
    ${picker("Tail", "tail", ["None","Fox","Devil"])}
    ${slider("Height", "height", 65, 100)}
    ${slider("Head proportion", "proportion", 78, 112)}`,
  Artwork: `<label class="ps-wide ps-upload"><span>Import a picture or animation</span>
      <input type="file" accept=".gif,.png,image/png,image/gif">
      <small>PNG with or without transparency, GIF or horizontal PNG sheet. Up to 4 MiB and 2048 px per side. GIFs support up to 300 frames and 64 million total pixels.</small>
    </label>
    <p class="ps-wide">Your original stays unchanged. Saving a new picture replaces only this pet’s private copy.</p>
    <button type="button" data-action="portrait" class="secondary-button ps-wide" hidden>Preview approved gallery portrait</button>
    <div class="ps-wide ps-pair" data-sprites hidden>
      <p class="ps-wide">For a horizontal strip, set the number of evenly spaced frames. Use 1 for a still picture.</p>
      ${field("Frames", "frames", '<input FIELD type="number" min="1" max="32">')}
      ${field("Frames per second", "fps", '<input FIELD type="number" min="1" max="24">')}
      <div class="ps-wide ps-pair" data-map></div>
    </div>`,
  Motion: `${picker("Animation", "animation", ["Float","Sway","Bounce","Still"])}
    ${picker("Backdrop", "background", ["None","Halo","Bubble"])}
    ${picker("Visual effect", "effect", ["None","Stars","Fireflies","Glow"])}
    ${paint("Accent", "accent")}
    <p class="ps-wide">Choose an expression in the preview to see it in motion. Imported GIF timing is embedded in the file.</p>`,
  Personality: `${picker("Personality", "personality", personalities)}
    ${field("Language", "language", `<select FIELD>${Object.entries(languages).map(([key, label]) => `<option value="${key}">${label}</option>`).join("")}</select>`)}
    ${details("Personality description", "personalityDescription", "Funny anime robot who calls me bro")}
    ${details("Speaking style", "speakingStyle", "Use short answers and occasional jokes")}
    ${details("Greeting", "greeting", "Hey bro, what shall we build today?")}
    ${details("Favourite topics", "topics", "Programming, music and astronomy")}
    ${details("Behaviour rules", "rules", "Ask before giving hints")}
    ${details("Conversation preferences", "preferences", "Explain one step at a time")}
    ${details("Emotional reactions", "reactions", "Celebrate when a test passes")}
    ${details("Pet-specific instructions", "instructions", "Speak Tamil and English") }`,
};

function screen(edit: boolean, removable: boolean) {
  return `<section class="pet-studio">
    <header><div><div class="eyebrow">${edit ? "PET SETTINGS" : "BEAN LYF"}</div><h2>Create Pet <em>Studio</em></h2></div>
      ${removable ? '<button type="button" class="ps-delete" data-action="delete">Delete Pet</button>' : ""}
    </header>
    <div class="ps-layout">
      <aside>
        <div class="ps-stage"><div class="ps-figure"></div></div>
        <div class="ps-caption"><strong></strong><small></small></div>
        <div class="ps-states" aria-label="Preview expression">${expressions.map(s => `<button type="button" data-state="${s}">${titleCase(s)}</button>`).join("")}</div>
        <div class="ps-actions"><button type="button" class="secondary-button" data-action="cancel">Cancel</button>
          <button type="button" class="primary-button" data-action="save">${edit ? "Save changes" : "Save pet"}</button></div>
        <div class="ps-status" role="status"></div>
      </aside>
      <div class="ps-controls">
        ${field("Pet name", "name", '<input FIELD maxlength="48" required placeholder="Give your pet a name">')}
        <div class="ps-brief">
          ${field("Describe your pet", "appearanceBrief", '<textarea FIELD rows="3" maxlength="1200" placeholder="A small blue robot with glowing cyan eyes, headphones and a cute personality"></textarea>')}
          <div class="ps-actions"><button type="button" data-action="interpret">Apply description</button><button type="button" data-action="generate" hidden>Generate with LAXII</button>
            <button type="button" data-action="stop" hidden>Stop generation</button></div>
          <small class="ps-model">Offline phrase matching is ready. You can always adjust the result.</small>
          <div class="ps-proposal" hidden><img alt="Unapplied artwork preview">
            <div class="ps-actions"><button type="button" data-action="apply">Use picture</button>
            <button type="button" data-action="discard">Discard</button></div>
          </div>
        </div>
        <div class="ps-tabs">${Object.keys(panels).map(key => `<button type="button" data-tab="${key}">${key}</button>`).join("")}</div>
        <div class="ps-image-notice" hidden><p>Picture mode uses the imported image in place of drawn parts.</p>
          <button type="button" data-action="drawn">Switch to drawn pet</button></div>
        ${Object.entries(panels).map(([key, content]) => `<section class="ps-pair" data-panel="${key}" hidden>${content}</section>`).join("")}
      </div>
    </div>
  </section>`;
}

type Control = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

export function mountStudio(host: HTMLElement, pet: PetProfile, save: (draft: PetProfile) => Promise<void>,
  cancel: () => void, remove?: () => void): void {
  let original = !!pet.id && !pet.config.species && !pet.image;
  const known = personalities.includes(pet.personality);
  let draft: PetProfile = {
    ...pet, personality: known ? pet.personality : "Custom", accent: color(pet.accent, "#a0dfd5"),
    config: {
      ...baseLook(pet.config.species), height: "100", proportion: "100", language: "auto",
      animation: "Float", background: "None", effect: "None", frames: "1", fps: "8",
      personalityDescription: known ? "" : pet.personality, appearanceBrief: original ? pet.appearance : "",
      ...pet.config,
    },
  };
  let state = "idle", panel = "Design";
  let busy = false, stopping = false;
  let proposal: Picture | undefined;
  host.innerHTML = screen(Boolean(pet.id), Boolean(remove));
  const root = host.querySelector<HTMLElement>(".pet-studio")!;
  const get = <T extends HTMLElement = HTMLElement>(selector: string) => root.querySelector<T>(selector)!;
  const action = (name: string) => get<HTMLButtonElement>(`[data-action="${name}"]`);
  const report = (message: string) => { get(".ps-status").textContent = message; };
  const notice = get(".ps-image-notice");
  const file = get<HTMLInputElement>('input[type="file"]');
  const figure = get(".ps-figure");

  function selectPanel(name: string) {
    panel = name;
    notice.hidden = !(draft.image || original) || name !== "Design";
    notice.querySelector("p")!.textContent = original
      ? "Your existing artwork is preserved. The preview shows a possible new design."
      : "Picture mode uses the imported image in place of drawn parts.";
    root.querySelectorAll<HTMLElement>("[data-panel]").forEach(node => {
      node.hidden = node.dataset.panel !== name || !notice.hidden;
    });
    root.querySelectorAll<HTMLElement>("[data-tab]").forEach(node =>
      node.setAttribute("aria-pressed", String(node.dataset.tab === name)));
  }
  function caption() {
    get(".ps-caption strong").textContent = draft.name.trim() || "Your new friend";
    const type = draft.image ? (frameCount(draft.config) > 1 ? "Sprite sheet" : "Picture") : draft.config.species;
    get(".ps-caption small").textContent = `${draft.personality} · ${type}`;
  }
  function draw() {
    figure.innerHTML = petArt(draft, state);
    root.querySelectorAll<HTMLElement>(".ps-states button").forEach(node =>
      node.setAttribute("aria-pressed", String(node.dataset.state === state)));
    caption();
  }
  function reflect() {
    const count = frameCount(draft.config);
    get("[data-sprites]").hidden = !draft.image?.startsWith("data:image/png;");
    const map = get("[data-map]");
    map.innerHTML = count > 1
      ? `<p class="ps-wide">Loop the strip or assign a specific frame to each expression.</p>${expressions.map(s =>
        field(titleCase(s), `frame_${s}`, `<select FIELD><option value="">Loop</option>${Array.from({length: count}, (_, i) => `<option>${i + 1}</option>`).join("")}</select>`)).join("")}` : "";
    root.querySelectorAll<Control>("[data-key]").forEach(node => {
      const key = node.dataset.key!;
      const value = key === "name" || key === "personality" || key === "accent" ? draft[key] : draft.config[key];
      node.value = value ?? "";
      if (node instanceof HTMLSelectElement && node.selectedIndex < 0) node.selectedIndex = 0;
    });
    selectPanel(panel);
    draw();
  }
  function offer(picture?: Picture) {
    proposal = picture;
    get(".ps-proposal").hidden = !picture;
    const preview = get<HTMLImageElement>(".ps-proposal img");
    if (picture) {
      preview.src = picture.uri;
      report("Review the picture. Choose Use picture to apply it to your draft.");
    } else {
      preview.removeAttribute("src");
      report("");
    }
    action("save").disabled = busy || !!proposal;
  }
  function replace(picture?: Picture) {
    original = false;
    draft.image = picture?.uri ?? null;
    for (const key of Object.keys(draft.config)) {
      if (key.startsWith("frame_") || key === "pixelWidth" || key === "pixelHeight") delete draft.config[key];
    }
    if (picture) {
      draft.config.pixelWidth = String(picture.width);
      draft.config.pixelHeight = String(picture.height);
    }
    draft.config.frames = "1";
    offer();
    selectPanel(picture ? "Artwork" : "Design");
    reflect();
  }
  function lock(value: boolean, generation = false) {
    busy = value;
    action("stop").hidden = !value || !generation;
    for (const node of root.querySelectorAll<HTMLButtonElement>("button[data-action]")) {
      if (node.dataset.action !== "stop" && node.dataset.action !== "cancel") node.disabled = value;
    }
    file.disabled = value;
    action("save").disabled = value || !!proposal;
  }
  async function review(source: () => Promise<Picture>, generation = false) {
    if (busy) return;
    lock(true, generation);
    stopping = false;
    report(generation ? "LAXII is drawing on this device…" : "Checking the picture locally…");
    try {
      const picture = await source();
      if (!root.isConnected || stopping) return report("Stopped.");
      offer(picture);
      try {
        const summary=await inspectPicture(picture.uri);
        if(proposal===picture && !stopping)
          report(`${summary.width} × ${summary.height} · ${summary.palette.join(" · ")}. ${summary.note} Choose Use picture only after review.`);
      } catch {
        if (proposal===picture && !stopping) report("Review the picture yourself. Pixel analysis was unavailable.");
      }
    } catch (error) {
      report(String(error));
    } finally {
      lock(false);
    }
  }

  async function commit() {
    if (busy || proposal) return;
    const name = draft.name.trim();
    if (!name) {
      get('[data-key="name"]').focus();
      return report("Give your pet a name.");
    }
    if (draft.image?.startsWith("data:image/png;")) {
      const invalid = root.querySelector<HTMLInputElement>("[data-sprites] input:invalid");
      if (invalid || Number(draft.config.pixelWidth) % frameCount(draft.config)) {
        selectPanel("Artwork");
        return report("Use 1–32 equal frames across the image and 1–24 frames per second.");
      }
    }
    lock(true);
    action("cancel").disabled = true;
    get(".ps-controls").inert = true;
    const config = { ...draft.config };
    if (original) delete config.species;
    try {
      const appearance = original ? pet.appearance : config.appearanceBrief?.trim() || summarize(config);
      await save({ ...draft, name, appearance, config });
    } catch (error) {
      report(String(error));
    } finally {
      lock(false);
      action("cancel").disabled = false;
      get(".ps-controls").inert = false;
    }
  }

  root.addEventListener("input", event => {
    const node = event.target as Control;
    const key = node.dataset.key;
    if (!key) return;
    if (key === "name" || key === "personality") {
      draft[key] = node.value;
      return caption();
    }
    if (key === "accent") {
      draft.accent = node.value;
      return reflect();
    }
    if (key === "species") {
      for (const property of ["subject","studioDragon","bodyMarkings","tailPattern","markingColor"]) delete draft.config[property];
      Object.assign(draft.config, baseLook(node.value));
      return reflect();
    }
    draft.config[key] = node.value;
    if (key === "frames") return reflect();
    if (node.tagName !== "TEXTAREA" && key !== "language") draw();
  });
  file.addEventListener("change", () => {
    const choice = file.files?.[0];
    file.value = "";
    if (choice) void review(() => readPicture(choice));
  });
  root.addEventListener("click", event => {
    const button = (event.target as Element).closest<HTMLButtonElement>("button");
    if (!button || button.disabled) return;
    const { action: command, state: mood, tab } = button.dataset;
    if (mood) { state = mood; return draw(); }
    if (tab) return selectPanel(tab);
    switch (command) {
      case "interpret": {
        const text = draft.config.appearanceBrief;
        if (!text.trim()) return report("Describe the pet you imagine first.");
        const question=missingInput(text,draft,!!draft.image) || unknownSubject(text,pet.id || draft.config.subject ? draft : undefined,!!draft.image);
        if(question) return report(question);
        const candidate=describePet(draft, text);
        const intent=specify(draft,candidate,text,"editor",-1);
        assess(intent,candidate);
        const unresolved=intent.requirements.filter(r=>r.state==="NOT SUPPORTED" || r.state==="FAILED");
        if (blocked(intent)) return report(unresolved.map(r=>r.label+" · "+r.evidence).join(" "));
        draft = candidate;
        reflect();
        return report(original || draft.image ? "Description applied. Switch to a drawn pet to see its parts." :
          "Applied recognised details. You can adjust any setting before saving.");
      }
      case "generate": return void review(() => generate(draft, () => stopping || !root.isConnected), true);
      case "portrait": return void review(async () => {
        const existing = await invoke<{dataUri: string} | null>("portrait_preview", { companionId: pet.id });
        if (!existing) throw new Error("This pet has no approved portrait.");
        return decodePicture(existing.dataUri);
      });
      case "apply": if (proposal) replace(proposal); return;
      case "discard": return offer();
      case "drawn": return replace();
      case "save": return void commit();
      case "cancel": stopping = true; return cancel();
      case "stop": stopping = true; return report("Stopping generation…");
      case "delete": return remove?.();
    }
  });

  reflect();
  if (isTauri()) {
    action("portrait").hidden = !pet.id;
    type Routes = { specialists?: { id: string; route_available: boolean }[] };
    void invoke<Routes>("riishe_request", { method: "status", params: {} }).then(reply => {
      if (reply?.specialists?.some(route => route.id === "LAXII" && route.route_available)) {
        action("generate").hidden = false;
        get(".ps-model").textContent = "Apply uses local phrase matching. LAXII generates an optional private preview.";
      } else {
        get(".ps-model").textContent = "LAXII is unavailable. Use phrase matching, manual controls or an imported picture.";
      }
    }).catch(() => { get(".ps-model").textContent = "Image generation is unavailable. Design and import still work offline."; });
  }
}
