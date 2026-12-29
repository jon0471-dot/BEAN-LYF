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

function side(part: string) {
  return part ? `${part}<g transform="scale(-1 1)">${part}</g>` : "";
}

function foxTail(id: string, skin: string, galaxy: boolean) {
  const brush = "M23 94C93 86 44 26 107 -12L100 -1Q129 -17 134 -55Q151 -28 143 14L151 0Q153 38 140 55L150 46C137 109 95 137 28 116Z";
  return `<g class="pet-tail" data-tail="Fox">
    <path d="${brush}" fill="${skin}" stroke="#100e2e" stroke-width="3" stroke-linejoin="round"/>
    <clipPath id="${id}-brush"><path d="${brush}"/></clipPath>
    <g clip-path="url(#${id}-brush)">
    ${galaxy ? `<defs>
      <linearGradient id="${id}-nebula" x1="0%" y1="100%" x2="82%" y2="0%">
        <stop stop-color="${skin}"/><stop offset=".32" stop-color="#3528a0"/><stop offset=".51" stop-color="#9854d7"/>
        <stop offset=".59" stop-color="#edaae9"/><stop offset=".68" stop-color="#5569dc"/><stop offset="1" stop-color="#172653"/>
      </linearGradient>
      <radialGradient id="${id}-core">
        <stop stop-color="#fff"/><stop offset=".19" stop-color="#c1fbff"/><stop offset=".44" stop-color="#7397ff"/>
        <stop offset="1" stop-color="#3532a1" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <g data-pattern="Galaxy">
      <path fill="url(#${id}-nebula)" d="${brush}"/>
      <g transform="translate(109 49) rotate(-48)">
        <ellipse rx="60" ry="27" fill="url(#${id}-core)"/>
        <path fill="#eee2ff" d="M-74 0C-43 -32 51 -19 32 -3Q28 2 9 2C54 -8 3 -15 -21 -13Q-52 -12 -74 0M74 0C43 32 -51 19 -32 3Q-28 -2 -9 -2C-54 8 -3 15 21 13Q52 12 74 0"/>
        <path fill="#9cf5ff" opacity=".64" d="M-48 6C-80 -18 -15 -28 26 -22C-11 -24 -63 -14 -48 6M48 -6C80 18 15 28 -26 22C11 24 63 14 48 -6"/>
        <ellipse rx="12" ry="4" fill="#fff"/>
      </g>
      <g fill="#fff">
        ${[[92, 22, 5], [128, 19, 3], [139, 44, 4], [83, 54, 3], [115, 81, 6], [78, 93, 4], [96, 105, 3]].map(
          ([x, y, r]) => `<path transform="translate(${x} ${y}) scale(${r})" d="M0 -1.35Q.1 -.09 1 0Q.1 .09 0 1.35Q-.1 .09 -1 0Q-.1 -.09 0 -1.35"/>`
        ).join("")}
        <path stroke="#d6faff" stroke-width="2" stroke-linecap="round" d="M78 40h.1M105 15h.1M118 24h.1M144 23h.1M94 42h.1M131 58h.1M121 70h.1M99 79h.1M87 69h.1M114 97h.1M62 100h.1M87 108h.1"/>
      </g>
    </g>` : ""}
      <path fill="#fff" opacity=".81" d="M74 21V-56H154V10L144 25L139 12L127 23L121 3L99 14L104 4Z"/>
      <path d="M32 109Q112 120 144 50L156 39V128H32Z" fill="#100e2e" opacity=".3"/>
    </g>
  </g>`;
}

function foxBody(c: PetProfile["config"], skin: string, accent: string, trim: string) {
  const clothing = ["Scarf", "Hoodie", "Dress"].includes(c.clothing) ? c.clothing : "";
  const width = c.body === "Slender" ? .83 : c.body === "Plump" ? 1.14 : 1;
  const paw = `<g class="fox-paw" fill="${skin}">
    <path d="M32 78Q35 87 31 109Q43 110 41 121Q40 129 21 129Q9 129 9 122L7 84" stroke="#100e2e" stroke-width="3" stroke-linecap="round"/>
    <path d="M10 94L22 102L32 94L31 109Q43 110 41 121Q40 129 21 129Q9 129 9 122Z" fill="#100e2e" opacity=".55"/>
    <path d="M25 127Q24 122 27 119M34 126Q33 122 35 120" fill="none" stroke="#fff" opacity=".38" stroke-width="2" stroke-linecap="round"/>
  </g>`;
  return `<g transform="scale(${width} 1)">
    <path class="fox-torso" d="M-25 19Q-60 73 -43 109C-33 128 42 127 60 111Q76 96 59 70Q35 38 23 19Z" fill="${skin}" stroke="#100e2e" stroke-width="3"/>
    <path d="M-42 57Q1 97 51 62L22 21H-24Z" fill="#100e2e" opacity=".51"/>
    <path d="M59 76Q29 67 26 116Q43 125 62 109Q73 98 59 76Z" fill="#fff" opacity=".1"/>
    ${c.perch === "edge" ? ledge(20, 109) : ""}
    ${side(paw)}
    <path d="M-30 33Q-34 64 -19 78L-20 71Q-12 91 0 99Q14 89 20 71L21 78Q35 61 28 33Z" fill="#ececf5"/>
    ${c.bodyMarkings === "Stars" ? `<g data-markings="Stars" fill="${color(c.markingColor, "#e9b754")}">
      ${[[-36, 62, 5, 10], [-40, 76, 3, -12], [-25, 87, 6, -15], [29, 59, 4, 12],
          [44, 68, 7, 15], [31, 76, 3, -8], [53, 84, 4, -10], [21, 92, 5, 12], [44, 99, 6, 16]].map(
        ([x, y, r, a]) => `<path transform="translate(${x} ${y}) rotate(${a}) scale(${r})" d="M0 -1L.29 -.38L.97 -.31L.45 .15L.59 .81L0 .46L-.59 .81L-.45 .15L-.97 -.31L-.29 -.38Z"/>`
      ).join("")}
    </g>` : ""}
    ${clothing ? `<g data-clothing="${clothing}">
      ${clothing === "Scarf" ? "" : `<path d="M-34 36Q-50 66 -39 94Q0 109 39 94L34 36Z" fill="${accent}"/>`}
      ${trim}
    </g>` : ""}
  </g>`;
}

function foxEar(skin: string) {
  return `<g class="fox-ear">
    <path d="M16 -41C24 -64 55 -88 68 -93Q74 -93 72 -61Q72 -24 54 -11Z" fill="${skin}" stroke="#100e2e" stroke-width="3"/>
    <path d="M31 -43Q41 -63 63 -83Q68 -53 54 -24Z" fill="#100e2e" opacity=".72"/>
    <path d="M34 -38Q45 -57 59 -68L54 -49L61 -53L52 -28Z" fill="#fff" opacity=".58"/>
  </g>`;
}

function foxHead(skin: string, iris: string, state: string, eye: string, mouth: string) {
  const forehead = "M0 -54C31 -54 49 -38 60 -13L67 -21Q66 -8 80 4L68 6L78 14C54 19 24 43 0 48C-24 43 -54 19 -78 14L-68 6L-80 4Q-66 -8 -67 -21L-60 -13C-49 -38 -31 -54 0 -54Z";
  const gaze = eye || `<path d="M-13 2C-13 -11 -3 -16 14 -13C12 4 9 14 -3 13Q-12 13 -13 2Z" fill="#0a0b24"/>
    <ellipse class="fox-iris" rx="9" ry="10.5" fill="${iris}"/>
    <ellipse cy="-2" rx="4.5" ry="8.2" fill="#0a0b24"/>
    <circle cx="3.5" cy="-6" r="3.2" fill="#fff"/><circle cx="-4" cy="4" r="1.6" fill="#fff"/>`;
  return `<path d="${forehead}" fill="${skin}" stroke="#100e2e" stroke-width="3" stroke-linejoin="round"/>
    ${side(`<path d="M10 -48Q35 -48 51 -22Q32 -38 19 -35L25 -39Z" fill="#fff" opacity=".13"/>
      <path d="M28 -24Q33 -31 45 -25Q39 -25 34 -21Z" fill="#fff" opacity=".49"/>`)}
    <path class="fox-muzzle" fill="#fff" opacity=".89" d="M0 47C-26 42 -52 20 -74 14L-61 10L-69 6C-35 4 -30 22 -15 21L-10 11L0 24L10 11L15 21C30 22 35 4 69 6L61 10L74 14C52 20 26 42 0 47Z"/>
    <g class="pet-face" color="${iris}">
      ${side(`<g transform="translate(31 -4)"><g class="pet-eye">${gaze}</g>${state === "sad" ? '<path d="M-12 -18L9 -12" stroke="currentColor" stroke-width="3" stroke-linecap="round"/>' : ""}</g>`)}
      <path d="M-10 18Q-10 14 0 14Q10 14 10 18Q9 23 0 27Q-9 23 -10 18Z" fill="#090b24"/>
      <path d="M-6 18Q-3 16 1 17" stroke="white" stroke-width="2" opacity=".67" stroke-linecap="round"/>
      <g transform="translate(0 6)" color="#100e2e"><g class="pet-art-mouth" fill="currentColor">${mouth}</g></g>
    </g>`;
}

let sequence = 0;
function character(pet: PetProfile, state: string): string {
  const fox = pet.config.subject === "Fox" && pet.config.species === "Animal";
  // A named fox has its own anatomy. Do not inherit the generic Animal's ears or scarf.
  const c: PetProfile["config"] = { ...baseLook(pet.config.species), ...(fox ? { ears: "Fox", clothing: "None" } : {}), ...pet.config };
  const metal = c.species === "Robot";
  const head = c.head === "Pear" ? "M-70 -15C-70 -80 70 -80 70 -15Q65 43 0 47Q-65 43 -70 -15Z"
    : c.head === "Squircle" ? "M-38 -50Q-71 -50 -71 -20V18Q-71 49 -38 49H38Q71 49 71 18V-20Q71 -50 38 -50Z"
    : "M-70 0C-70 -76 70 -76 70 0C70 69 -70 69 -70 0Z";
  const skin = color(c.skin, "#a0dfd5"), iris = color(c.eyeColor, "#35deee");
  const hair = color(c.hairColor, "#493448"), accent = color(pet.accent, "#db9954");
  const id = `bean${++sequence}`;
  const shell = fox ? skin : `url(#${id}-shell)`, shade = `url(#${id}-shade)`;
  const outfit = c.clothing === "None" || c.clothing === "Scarf" ? shell : accent;
  const smiling = state === "happy", sad = state === "sad", asleep = state === "sleeping";
  const mouth = state === "speaking" || state === "excited"
    ? `<ellipse cx="0" cy="27" rx="8" ry="7"/><ellipse cx="0" cy="30" rx="6" ry="3" fill="#fe8b94"/>`
    : `<path d="${sad ? "M-7 28Q0 21 7 28" : asleep ? "M-4 25H4"
      : state === "thinking" ? "M-4 25L5 24" : "M-8 23Q0 32 8 23"}" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="round"/>`;
  const eye = asleep || smiling
    ? `<path d="${asleep ? "M-12 1Q0 11 12 1" : "M-12 3Q0 -11 12 3"}" stroke="currentColor" stroke-width="5" stroke-linecap="round" fill="none"/>`
    : state === "excited" ? `<path d="M0 12C-34 -9 -7 -22 0 -10C9 -22 33 -9 0 12" fill="${fox ? iris : "#ff769b"}"/>`
    : c.eyes === "Pill" ? `<rect x="-7.5" y="-13" width="15" height="26" rx="7.5" fill="${iris}" stroke="${metal ? "none" : "#312943"}" stroke-width="3"/><circle cx="-2" cy="-7" r="3" fill="white"/>`
    : c.eyes === "Dot" ? `<circle r="8" fill="#27243c" stroke="${iris}" stroke-width="3"/><circle cx="-2" cy="-3" r="2.5" fill="white"/>`
    : `<g transform="${c.eyes === "Slant" ? "rotate(32) scale(.84 1.1)" : c.eyes === "Gem" ? "scale(1.2 1.35)" : "scale(1)"}">
      <ellipse rx="11" ry="13.5" fill="#1f1c33"/><ellipse cy="2" rx="8.5" ry="10" fill="${iris}"/><ellipse rx="6.5" ry="9" fill="#181a32"/>
      <circle cx="-3" cy="-5" r="4.2" fill="white"/><circle cx="4" cy="4" r="2.1" fill="#fffefb"/></g>`;
  const ears = c.ears === "Cat" ? `<path fill="${shell}" d="M21 -42Q72 -89 68 -53L64 -7Z"/><path fill="#ee9490" d="M37 -38L59 -56L57 -22Z"/>`
    : c.ears === "Fox" ? foxEar(skin)
    : c.ears === "Bear" ? `<circle cx="49" cy="-38" r="24" fill="${shell}"/><circle cx="49" cy="-38" r="14" fill="#e39491"/>`
    : c.ears === "Fin" ? `<path fill="${shell}" d="M50 -14Q74 0 96 -21Q93 24 56 19Z"/><path fill="#ffffff70" d="M70 6L87 -9Q80 9 70 11Z"/>`
    : c.ears === "Bunny" ? `<ellipse cx="33" cy="-53" rx="14" ry="34" fill="${shell}"/><ellipse cx="33" cy="-57" rx="7" ry="22" fill="#f2aaa8"/>` : "";
  const horns = c.horns === "Curled" ? `<path d="M30 -41C29 -86 87 -66 68 -42Q57 -32 52 -50" stroke="#fbd38b" stroke-width="14" fill="none" stroke-linecap="round"/>`
    : c.horns === "Pointed" ? `<path d="M27 -43Q50 -52 53 -76Q69 -34 51 -26Z" fill="#ffd897"/>` : "";
  const wings = c.wings === "Fairy" ? `<path d="M27 96Q106 23 111 45Q114 77 74 85Q122 92 82 111Q55 118 27 96" fill="${accent}" stroke="#ffffffa0" stroke-width="2"/><path d="M42 97L95 57L68 88L86 101Z" fill="#ffffff80"/>`
    : c.wings === "Bat" ? `<path d="M26 101Q54 54 97 40Q83 65 112 97Q76 83 74 108Q61 94 26 110Z" fill="${accent}" stroke="#24223f" stroke-width="3"/>` : "";
  const tail = c.tail === "Fox" ? `<path d="M19 116Q94 142 82 68Q44 58 50 97Q47 112 19 116" fill="${shell}"/><path d="M50 94Q44 60 84 49Q90 82 79 91L65 82L61 95Z" fill="#fff2d8"/>`
    : c.tail === "Devil" ? `<path d="M14 119Q81 152 86 84" stroke="${skin}" stroke-width="9" fill="none"/><path d="M65 92L92 58L102 95Z" fill="${skin}"/>` : "";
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
  if (fox) {
    const foxEye = asleep || smiling || state === "excited" || c.eyes !== "Round" ? eye : "";
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 260 260" data-subject="Fox" aria-hidden="true">
      <g transform="translate(${c.tail === "Fox" ? Math.round(130 - size * 27) : 130} 236) scale(${size}) translate(0 -129)">
        ${c.tail === "Fox" ? foxTail(id, skin, c.tailPattern === "Galaxy") : tail ? `<g class="pet-tail" data-tail="Devil">${tail}</g>` : ""}
        ${wings ? `<g class="pet-wings">${side(`<g class="pet-wing">${wings}</g>`)}</g>` : ""}
        ${foxBody(c, skin, accent, trim)}
        <g transform="scale(${scale})"><g class="pet-head">
          ${locks}${side(ears + horns)}${foxHead(skin, iris, state, foxEye, mouth)}${bangs}
          ${accessory ? `<g data-accessory="${c.accessory}">${accessory}</g>` : ""}
        </g></g>
      </g>
    </svg>`;
  }
  const feet = side(`<g class="pet-foot"><ellipse cx="22" cy="117" rx="18" ry="12" fill="${shell}"/><ellipse cx="22" cy="117" rx="18" ry="12" fill="${shade}"/></g>`);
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
      <g class="pet-wings">${wings ? side(`<g class="pet-wing">${wings}</g>`) : ""}</g>
      ${seated ? "" : feet}
      ${side(`<ellipse class="pet-arm" cx="46" cy="70" rx="12" ry="24" transform="rotate(${state === "excited" ? -37 : 26} 46 70)" fill="${shell}"/>`)}
      ${body}${trim}
      ${seated ? ledge(0, 109) + side(`<g class="pet-foot"><ellipse cx="25" cy="116" rx="15" ry="20" fill="${shell}"/><ellipse cx="25" cy="121" rx="9" ry="8" fill="${accent}"/></g>`) : ""}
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
    ${c.wings==="None"?"":wing+`<g transform="translate(220) scale(-1 1)">${wing}</g>`}
    ${c.suppressTail==="yes"?"":`<g class="wyrm-tail"><path d="M125 164Q176 190 191 140Q203 210 119 190Z"/>
    <path fill="#efd693" d="M190 150L178 139L195 122L201 145Z"/></g>`}
    <ellipse cx="110" cy="149" rx="41" ry="47"/>
    <ellipse cx="110" cy="160" rx="27" ry="34" fill="#f6dca5"/>
    <path fill="none" stroke-opacity=".35" d="M85 156Q110 166 135 156M86 171Q110 181 134 171"/>
    <ellipse class="pet-arm" cx="72" cy="147" rx="14" ry="20"/><ellipse class="pet-arm" cx="148" cy="147" rx="14" ry="20"/>
    ${c.perch === "edge" ? ledge(110, 181) + `
      <g class="pet-foot"><ellipse cx="83" cy="190" rx="17" ry="21"/><ellipse cx="83" cy="195" rx="10" ry="9" stroke="none" fill="#f6dca5"/></g>
      <g class="pet-foot"><ellipse cx="137" cy="190" rx="17" ry="21"/><ellipse cx="137" cy="195" rx="10" ry="9" stroke="none" fill="#f6dca5"/></g>`
      : '<ellipse class="pet-foot" cx="80" cy="185" rx="19" ry="15"/><ellipse class="pet-foot" cx="140" cy="185" rx="19" ry="15"/>'}
    <g class="wyrm-head">
    <path d="M64 95Q35 90 31 50L76 68M156 95Q185 90 189 50L144 68"/>
    ${c.horns==="None"?"":'<path class="wyrm-horns" fill="#efd693" d="M88 53Q59 54 57 13Q75 37 95 34M132 53Q161 54 163 13Q145 37 125 34"/>'}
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
  // Still suppresses every descendant animation, including the action itself.
  // An explicit controller replaces idle movement without adding a float loop.
  const mode = animation === "Still" && ["walk","run","fly","jump","dance","sleep"].includes(move) ? "Action" : animation;
  return `<span class="pet-art" role="img" aria-label="${emotion} pet" data-state="${emotion}" data-motion="${mode}" data-back="${backdrop}" data-effect="${fx}" style="--pet-tint:${color(pet.accent, "#c99b52")}">
    <span class="pet-motion"><span class="studio-body" data-move="${move}" data-attack="${token(c.studioEffect || c.effect)}" data-sfx="${token(c.sound)}" ${c.soundSeconds && /^\d(?:\.\d+)?$/.test(c.soundSeconds) ? `data-sfx-seconds="${c.soundSeconds}"` : ""} data-follow="${c.follow==="yes"}"
      data-trigger="${c.trigger === "head" ? "head" : "body"}" data-clip="${token(c.onClick)}" data-dance-on-beat="${c.danceOnBeat === "yes"}" style="--beat:${1/speed}s">${art}</span></span>${symbol ? `<span class="pet-signal">${symbol}</span>` : ""}
    ${fx === "Stars" || fx === "Fireflies" ? '<i></i><i></i><i></i>' : ""}
  </span>`;
}
