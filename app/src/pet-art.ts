import type { PetProfile } from "./pet-types";
import "./pet-art.css";

export const expressions = ["idle", "happy", "sad", "thinking", "speaking", "listening", "sleeping", "excited"];

// Each silhouette starts with an editable palette and set of parts.
const speciesLooks: Record<string, Partial<Record<string, string>>> = {
  Robot: { skin: "#b8caff", head: "Squircle", body: "Suit", eyes: "Pill", accessory: "Headphones" },
  Human: { skin: "#edb695", hair: "Crop", clothing: "Hoodie", eyes: "Dot" },
  Animal: { skin: "#f0b87e", ears: "Cat", tail: "Fox", clothing: "Scarf" },
  Alien: { skin: "#98e7b5", head: "Pear", body: "Slender", ears: "Fin", eyes: "Slant" },
  Fantasy: { skin: "#e9b7fa", hair: "Waves", wings: "Fairy", ears: "Fin", accessory: "Crown" },
  Monster: { skin: "#86c9c4", body: "Plump", horns: "Curled", tail: "Devil", eyes: "Slant" },
  Anime: { skin: "#ffd9b5", hair: "Twintails", hairColor: "#b3a5f2", clothing: "Dress", eyes: "Gem" },
  Creature: { skin: "#a0dfd5", ears: "Bear", clothing: "Scarf" },
  Custom: {},
};
export const species = Object.keys(speciesLooks);
export function baseLook(kind: string): Record<string, string> {
  const selected = species.includes(kind) ? kind : "Creature";
  return {
    species: selected, skin: "#ffcd92", body: "Bean", head: "Round", eyes: "Round", eyeColor: "#35deee",
    hair: "None", hairColor: "#493448", clothing: "None", accessory: "None", ears: "None",
    wings: "None", horns: "None", tail: "None", ...speciesLooks[selected],
  };
}

export function color(value: string | undefined, fallback: string) {
  return value && /^#[0-9a-f]{6}$/i.test(value) ? value : fallback;
}

export function clamp(value: string, min: number, max: number, fallback: number) {
  const number = Number(value);
  return Number.isInteger(number) && number >= min && number <= max ? number : fallback;
}

export const imagePattern = /^data:image\/(?:png|gif);base64,[A-Za-z0-9+/]+={0,2}$/;
export function frameCount(config: PetProfile["config"]) {
  return clamp(config.frames, 1, 32, 1);
}

function imported(uri: string, config: PetProfile["config"], state: string): string {
  const frames = uri.startsWith("data:image/png;") ? frameCount(config) : 1;
  const fps = clamp(config.fps, 1, 24, 8);
  const index = clamp(config[`frame_${state}`], 1, frames, 0);
  const still = index || frames === 1;
  const width = clamp(config.pixelWidth, 1, 2048, 1) / frames;
  const height = clamp(config.pixelHeight, 1, 2048, 1);
  const ratio = 96 / Math.max(width, height);
  const playback = still ? `transform:translateX(-${(Math.max(index, 1) - 1) * 100 / frames}%)`
    : `animation:bean-frames ${frames / fps}s steps(${frames},end) infinite`;
  return `<span class="pet-crop" style="width:${width * ratio}%;height:${height * ratio}%">
    <img alt="" draggable="false" src="${uri}" style="width:${frames * 100}%;${playback}"></span>`;
}

// Draw the ledge between the torso and the feet so the paws hang over its lip.
function ledge(x: number, y: number) {
  return `<g class="studio-ledge" transform="translate(${x} ${y})" stroke="none">
    <rect x="-96" y="-5" width="192" height="15" rx="6" fill="#564037"/>
    <rect x="-96" y="-7" width="192" height="8" rx="4" fill="#d0a677"/>
    <ellipse cy="-4" rx="47" ry="6" fill="#23172d" opacity=".28"/>
  </g>`;
}

let sequence = 0;
function character(pet: PetProfile, state: string): string {
  const c = { ...baseLook(pet.config.species), ...pet.config };
  const metal = c.species === "Robot";
  const head = c.head === "Pear" ? "M-70 -15C-70 -80 70 -80 70 -15Q65 43 0 47Q-65 43 -70 -15Z"
    : c.head === "Squircle" ? "M-38 -50Q-71 -50 -71 -20V18Q-71 49 -38 49H38Q71 49 71 18V-20Q71 -50 38 -50Z"
    : "M-70 0C-70 -76 70 -76 70 0C70 69 -70 69 -70 0Z";
  const skin = color(c.skin, "#a0dfd5"), iris = color(c.eyeColor, "#35deee");
  const hair = color(c.hairColor, "#493448"), accent = color(pet.accent, "#db9954");
  const id = `bean${++sequence}`;
  const shell = `url(#${id}-shell)`, shade = `url(#${id}-shade)`;
  const outfit = c.clothing === "None" || c.clothing === "Scarf" ? shell : accent;
  const smiling = state === "happy", sad = state === "sad", asleep = state === "sleeping";
  const mouth = state === "speaking" || state === "excited"
    ? `<ellipse cx="0" cy="27" rx="8" ry="7"/><ellipse cx="0" cy="30" rx="6" ry="3" fill="#fe8b94"/>`
    : `<path d="${sad ? "M-7 28Q0 21 7 28" : asleep ? "M-4 25H4"
      : state === "thinking" ? "M-4 25L5 24" : "M-8 23Q0 32 8 23"}" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="round"/>`;
  const eye = asleep || smiling
    ? `<path d="${asleep ? "M-12 1Q0 11 12 1" : "M-12 3Q0 -11 12 3"}" stroke="currentColor" stroke-width="5" stroke-linecap="round" fill="none"/>`
    : state === "excited" ? `<path d="M0 12C-34 -9 -7 -22 0 -10C9 -22 33 -9 0 12" fill="#ff769b"/>`
    : c.eyes === "Pill" ? `<rect x="-7.5" y="-13" width="15" height="26" rx="7.5" fill="${iris}" stroke="${metal ? "none" : "#312943"}" stroke-width="3"/><circle cx="-2" cy="-7" r="3" fill="white"/>`
    : c.eyes === "Dot" ? `<circle r="8" fill="#27243c" stroke="${iris}" stroke-width="3"/><circle cx="-2" cy="-3" r="2.5" fill="white"/>`
    : `<g transform="${c.eyes === "Slant" ? "rotate(32) scale(.84 1.1)" : c.eyes === "Gem" ? "scale(1.2 1.35)" : "scale(1)"}">
      <ellipse rx="11" ry="13.5" fill="#1f1c33"/><ellipse cy="2" rx="8.5" ry="10" fill="${iris}"/><ellipse rx="6.5" ry="9" fill="#181a32"/>
      <circle cx="-3" cy="-5" r="4.2" fill="white"/><circle cx="4" cy="4" r="2.1" fill="#fffefb"/></g>`;
  const ears = c.ears === "Cat" ? `<path fill="${shell}" d="M21 -42Q72 -89 68 -53L64 -7Z"/><path fill="#ee9490" d="M37 -38L59 -56L57 -22Z"/>`
    : c.ears === "Bear" ? `<circle cx="49" cy="-38" r="24" fill="${shell}"/><circle cx="49" cy="-38" r="14" fill="#e39491"/>`
    : c.ears === "Fin" ? `<path fill="${shell}" d="M50 -14Q74 0 96 -21Q93 24 56 19Z"/><path fill="#ffffff70" d="M70 6L87 -9Q80 9 70 11Z"/>`
    : c.ears === "Bunny" ? `<ellipse cx="33" cy="-53" rx="14" ry="34" fill="${shell}"/><ellipse cx="33" cy="-57" rx="7" ry="22" fill="#f2aaa8"/>` : "";
  const horns = c.horns === "Curled" ? `<path d="M30 -41C29 -86 87 -66 68 -42Q57 -32 52 -50" stroke="#fbd38b" stroke-width="14" fill="none" stroke-linecap="round"/>`
    : c.horns === "Pointed" ? `<path d="M27 -43Q50 -52 53 -76Q69 -34 51 -26Z" fill="#ffd897"/>` : "";
  const wings = c.wings === "Fairy" ? `<path d="M27 96Q106 23 111 45Q114 77 74 85Q122 92 82 111Q55 118 27 96" fill="${accent}" stroke="#ffffffa0" stroke-width="2"/><path d="M42 97L95 57L68 88L86 101Z" fill="#ffffff80"/>`
    : c.wings === "Bat" ? `<path d="M26 101Q54 54 97 40Q83 65 112 97Q76 83 74 108Q61 94 26 110Z" fill="${accent}" stroke="#24223f" stroke-width="3"/>` : "";
  const tail = c.tail === "Fox" ? `<path d="M19 116Q94 142 82 68Q44 58 50 97Q47 112 19 116" fill="${shell}"/><path d="M50 94Q44 60 84 49Q90 82 79 91L65 82L61 95Z" fill="#fff2d8"/>`
    : c.tail === "Devil" ? `<path d="M14 119Q81 152 86 84" stroke="${skin}" stroke-width="9" fill="none"/><path d="M65 92L92 58L102 95Z" fill="${skin}"/>` : "";
  const side = (part: string) => part ? `${part}<g transform="scale(-1 1)">${part}</g>` : "";
  const trim = c.clothing === "Hoodie" ? `<path d="M-17 59V78M17 59V78" stroke="#fff" stroke-width="4" stroke-linecap="round"/><path d="M-26 100L-17 87H17L26 100Z" fill="#312b4340"/>`
    : c.clothing === "Dress" ? `<path fill="${accent}" d="M-25 63L-52 111Q0 125 52 111L25 63Z"/><path d="M-32 80Q0 87 32 80" stroke="#fff4d6" fill="none" stroke-width="6"/>`
    : c.clothing === "Scarf" ? `<path d="M-35 40Q0 55 35 40L38 56L11 62L-4 101L-23 92L-9 61L-38 55Z" fill="${accent}"/><path d="M-35 50Q0 65 35 50" fill="none" stroke="#ffffff80" stroke-width="3"/>`
    : `<path d="M0 67L4 76L13 80L4 84L0 93L-4 84L-13 80L-4 76Z" fill="${accent}"/>`;
  const locks = c.hair === "Waves" ? `<path d="M-73 31C-101 112 -45 72 0 72C45 72 101 112 73 31Q86 -66 0 -63Q-86 -66 -73 31" fill="${hair}"/>`
    : c.hair === "Twintails" ? side(`<path d="M45 -27Q108 -61 100 12Q88 45 103 62Q54 52 58 -8Z" fill="${hair}"/><circle cx="69" cy="-29" r="11" fill="${accent}"/>`) : "";
  const bangs = c.hair !== "None" ? `<path d="M-68 19Q-89 -59 -12 -62Q88 -70 69 19Q58 -14 31 -23Q25 -16 -4 -11L6 -27Q-8 -14 -36 -10L-27 -26Q-54 -21 -68 19Z" fill="${hair}"/><path d="M-47 -39Q-16 -60 29 -49" fill="none" stroke="#ffffff35" stroke-width="7" stroke-linecap="round"/>` : "";
  const accessory = c.accessory === "Headphones" ? `<path d="M-76 7C-92 -91 92 -91 76 7" stroke="#242437" stroke-width="11" fill="none"/>${side(`<rect x="63" y="-17" width="25" height="48" rx="12" fill="#23223c"/><rect x="70" y="-12" width="17" height="38" rx="9" fill="${accent}"/><rect x="74" y="-5" width="4" height="22" rx="2" fill="#fff9cd"/>`)}`
    : c.accessory === "Glasses" ? `<g fill="none" stroke="#29243f" stroke-width="4">${side('<circle cx="27" cy="4" r="20"/>')}<path d="M-7 1Q0 -4 7 1"/></g>`
    : c.accessory === "Crown" ? `<path d="M-21 -49L-29 -78L-10 -66L0 -85L10 -66L29 -78L21 -49Z" fill="#ffcf61" stroke="#f9ab42" stroke-linejoin="round" stroke-width="3"/><circle cy="-61" r="5" fill="${accent}"/>`
    : c.accessory === "Bow" ? `<g transform="translate(43 -41) rotate(24)" fill="${accent}"><path d="M0 0Q-31 -35 -23 0Q-31 35 0 0Q31 -35 23 0Q31 35 0 0"/><circle r="9" stroke="#ffffffa0" stroke-width="2"/></g>` : "";

  const body = c.body === "Suit" ? `<rect x="-36" y="30" width="72" height="82" rx="25" fill="${outfit}"/>`
    : `<ellipse cy="74" rx="${c.body === "Slender" ? 26 : c.body === "Plump" ? 49 : 39}" ry="43" fill="${outfit}"/>`;
  const size = clamp(c.height, 65, 100, 100) / 100;
  const scale = clamp(c.proportion, 78, 112, 100) / 100;
  const feet = side(`<ellipse cx="22" cy="117" rx="18" ry="12" fill="${shell}"/><ellipse cx="22" cy="117" rx="18" ry="12" fill="${shade}"/>`);
  const seated = c.perch === "edge";
  return `<svg viewBox="0 0 260 260" aria-hidden="true">
    <defs>
      <radialGradient id="${id}-shell" cx=".38" cy=".28" r=".82">
        <stop offset="0" stop-color="white"/><stop offset=".55" stop-color="${skin}"/><stop offset="1" stop-color="${skin}" style="filter:brightness(.74)"/>
      </radialGradient>
      <linearGradient id="${id}-shade" x2="0%" y2="100%"><stop stop-color="#19223d" stop-opacity="0"/><stop offset="1" stop-color="#19223d" stop-opacity=".29"/></linearGradient>
    </defs>
    <g transform="translate(130 236) scale(${size}) translate(0 -129)">
      <g class="pet-tail">${tail}</g>
      <g class="pet-wings">${side(wings)}</g>
      ${seated ? "" : feet}
      ${side(`<ellipse cx="46" cy="70" rx="12" ry="24" transform="rotate(${state === "excited" ? -37 : 26} 46 70)" fill="${shell}"/>`)}
      ${body}${trim}
      ${seated ? ledge(0, 109) + side(`<ellipse cx="25" cy="116" rx="15" ry="20" fill="${shell}"/><ellipse cx="25" cy="121" rx="9" ry="8" fill="${accent}"/>`) : ""}
      <g transform="scale(${scale})"><g class="pet-head">
        ${c.species === "Alien" || metal ? `<path d="M0 -42V-73" stroke="${skin}" stroke-width="7"/><circle cy="-76" r="9" fill="${accent}"/><circle cx="-2" cy="-79" r="3" fill="white"/>` : ""}
        ${locks}${side(ears)}${side(horns)}
        <path d="${head}" fill="${shell}"/><path d="${head}" fill="${shade}"/>
        <path d="M-46 -32Q-20 -50 15 -44" fill="none" stroke="#ffffff80" stroke-width="6" stroke-linecap="round"/>
        ${metal ? '<rect x="-59" y="-31" width="118" height="70" rx="29" fill="#191c37" stroke="#e5e8ff" stroke-width="3"/><path d="M-48 -6Q-48 -22 -27 -22H31" stroke="#424866" stroke-width="4" fill="none" stroke-linecap="round"/>' : ""}
        ${side('<ellipse cx="42" cy="21" rx="10" ry="5" fill="#ff869c" opacity=".67"/>')}
        <g class="pet-face" color="${metal ? iris : "#252038"}">
          ${side(`<g transform="translate(27 4)"><g class="pet-eye">${eye}</g>${sad ? '<path d="M-11 -17L9 -12" stroke="currentColor" stroke-width="4" stroke-linecap="round"/>' : ""}</g>`)}
          ${c.species === "Animal" ? '<path d="M-6 14Q0 10 6 14Q0 24 -6 14" fill="currentColor"/>' : ""}
          <g class="pet-art-mouth" fill="currentColor">${mouth}</g>
        </g>
        ${bangs}${accessory}
      </g></g>
    </g>
  </svg>`;
}

function dragon(c: PetProfile["config"], emotion: string) {
  const skin=color(c.body,color(c.skin,"#9263ce")), iris=color(c.eyes,color(c.eyeColor,"#edc679"));
  const wing='<path class="wyrm-wing" d="M86 130Q66 71 6 77Q27 91 11 117Q39 108 43 134Q62 119 86 144Z M12 81Q47 85 67 126 M18 114Q43 101 68 126" />';
  const eye='<g class="wyrm-eye"><ellipse rx="12" ry="16" fill="#23172d"/><ellipse rx="9" ry="12" fill="'+iris+'"/><ellipse rx="4" ry="10" fill="#15111b"/><circle cx="-4" cy="-6" r="4" fill="white" stroke="none"/></g>';
  return `<svg viewBox="0 0 220 220" fill="${skin}" stroke="#23172d" stroke-width="3" stroke-linejoin="round">
    ${wing}<g transform="translate(220) scale(-1 1)">${wing}</g>
    <path d="M125 164Q176 190 191 140Q203 210 119 190Z"/>
    <path fill="#efd693" d="M190 150L178 139L195 122L201 145Z"/>
    <ellipse cx="110" cy="149" rx="41" ry="47"/>
    <ellipse cx="110" cy="160" rx="27" ry="34" fill="#f6dca5"/>
    <path fill="none" stroke-opacity=".35" d="M85 156Q110 166 135 156M86 171Q110 181 134 171"/>
    <ellipse cx="72" cy="147" rx="14" ry="20"/><ellipse cx="148" cy="147" rx="14" ry="20"/>
    ${c.perch === "edge" ? ledge(110, 181) + `
      <ellipse cx="83" cy="190" rx="17" ry="21"/><ellipse cx="137" cy="190" rx="17" ry="21"/>
      <g stroke="none" fill="#f6dca5"><ellipse cx="83" cy="195" rx="10" ry="9"/><ellipse cx="137" cy="195" rx="10" ry="9"/></g>`
      : '<ellipse cx="80" cy="185" rx="19" ry="15"/><ellipse cx="140" cy="185" rx="19" ry="15"/>'}
    <g class="wyrm-head">
    <path d="M64 95Q35 90 31 50L76 68M156 95Q185 90 189 50L144 68"/>
    <path fill="#efd693" d="M88 53Q59 54 57 13Q75 37 95 34M132 53Q161 54 163 13Q145 37 125 34"/>
    <path d="M49 87Q48 32 110 32Q172 32 171 87Q180 134 110 134Q40 134 49 87"/>
    <path fill="#fff" opacity=".32" d="M89 51l9 7 8-7M114 51l9 7 8-7M101 64l9 7 9-7M102 40l8 6 8-6"/>
    <g transform="translate(81 87)">${eye}</g><g transform="translate(139 87)">${eye}</g>
    <g stroke="none" fill="#ffba99" opacity=".62"><ellipse cx="68" cy="107" rx="11" ry="5"/><ellipse cx="152" cy="107" rx="11" ry="5"/></g>
    ${emotion === "sad" ? '<path d="M96 70L74 79M124 70L146 79M99 119Q110 106 121 119" fill="none" stroke-linecap="round"/>' :
      emotion === "speaking" || emotion === "excited" ? '<g class="pet-art-mouth"><ellipse cx="110" cy="116" rx="13" ry="11" fill="#703346"/><path d="M102 121Q110 116 118 121Q110 128 102 121" fill="#ff869c" stroke="none"/></g>' :
      emotion === "thinking" || emotion === "listening" ? '<ellipse cx="110" cy="115" rx="5" ry="4" fill="#703346"/>' :
      emotion === "happy" ? '<path class="pet-art-mouth" d="M90 109Q110 138 130 109Q110 119 90 109" fill="#703346"/>' :
      '<path class="pet-art-mouth" d="M98 111Q110 130 122 111Z" fill="#703346"/>'}
    </g>
  </svg>`;
}

export function petArt(pet: PetProfile, state = "idle"): string {
  const c = pet.config;
  const emotion = expressions.includes(state) ? state : "idle";
  const animation = ["Float", "Sway", "Bounce", "Still"].includes(c.animation) ? c.animation : "Float";
  const backdrop = ["Halo", "Bubble"].includes(c.background) ? c.background : "None";
  const fx = ["Stars", "Fireflies", "Glow"].includes(c.effect) ? c.effect : "None";
  const art = pet.image && imagePattern.test(pet.image) ? imported(pet.image, c, emotion) : c.studioDragon==="yes" ? dragon(c,emotion) : character(pet, emotion);
  const token=(value:string)=>/^[a-z]{1,12}$/.test(value || "") ? value : "";
  const speed = Math.max(.3, Math.min(3, Number(c.speed) || 1));
  const move = c.danceOnBeat === "yes" && c.motion === "dance" ? "idle" : token(c.motion);
  const symbol = ({thinking:"•••", sleeping:"Zz", excited:"✦", listening:"❩❩", happy:"♥", sad:"☂", speaking:"♫"} as Record<string, string>)[emotion];
  return `<span class="pet-art" role="img" aria-label="${emotion} pet" data-state="${emotion}" data-motion="${animation}" data-back="${backdrop}" data-effect="${fx}" style="--pet-tint:${color(pet.accent, "#c99b52")}">
    <span class="pet-motion"><span class="studio-body" data-move="${move}" data-attack="${token(c.studioEffect || c.effect)}" data-sfx="${token(c.sound)}" data-follow="${c.follow==="yes"}"
      data-trigger="${c.trigger === "head" ? "head" : "body"}" data-clip="${token(c.onClick)}" data-dance-on-beat="${c.danceOnBeat === "yes"}" style="--beat:${1/speed}s">${art}</span></span>${symbol ? `<span class="pet-signal">${symbol}</span>` : ""}
    ${fx === "Stars" || fx === "Fireflies" ? '<i></i><i></i><i></i>' : ""}
  </span>`;
}
