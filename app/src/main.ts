import { invoke, isTauri } from "@tauri-apps/api/core";
import "./styles.css";

// Public assets are served unchanged by Vite and remain compatible with the classic-script UI harness.
const beanLyfDarkLogo = "/branding/bean-lyf-logo-dark.png";
const beanLyfLightLogo = "/branding/bean-lyf-logo-light.png";
const beanLyfAppIcon = "/branding/bean-lyf-app-icon.png";

type Page = "home" | "riishe" | "create" | "companions" | "collection" | "ai-team" | "library" | "settings";

interface Companion {
  id: string;
  name: string;
  appearance: string;
  personality: string;
  purpose: string;
  accent: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  resting: boolean;
  interactionCount: number;
  lastInteractedAt: string | null;
}

interface CompanionDraft {
  name: string;
  appearance: string;
  personality: string;
  purpose: string;
  accent: string;
}

interface FreeCreature {
  presetId: string; name: string; appearance: string; personality: string; purpose: string;
  description: string; preferredInteraction: string; accent: string;
  companionId: string | null; favorite: boolean; isActive: boolean;
}

interface ArtworkState { pending: Array<{assetId: string; status: string}>; currentAssetId: string | null;
  revision: number; canRollback: boolean; }
interface ArtworkPreview { assetId: string; dataUri: string; width: number; height: number;
  prompt: string; generatedUnix: number; }

interface LocalStatus {
  appVersion: string;
  dataDirectory: string;
  databaseFile: string;
  companionCount: number;
  companionAlwaysOnTop?: boolean;
}

const appRoot = document.querySelector<HTMLDivElement>("#app");
if (!appRoot) throw new Error("BEAN LYF app root is missing");

const isDesktop = isTauri();
const companionSurface = document.body.dataset.surface === "companion" || new URLSearchParams(window.location.search).get("surface") === "companion";
const navItems: Array<{ id: Page; label: string; icon: string }> = [
  { id: "home", label: "Home", icon: "⌂" },
  { id: "create", label: "Create a companion", icon: "✳" },
  { id: "riishe", label: "RIISHE chat", icon: "✧" },
  { id: "companions", label: "My companions", icon: "◉" },
  { id: "collection", label: "Free creatures", icon: "✦" },
  { id: "ai-team", label: "AI team", icon: "✧" },
  { id: "library", label: "Library", icon: "▤" },
  { id: "settings", label: "Settings", icon: "⚙" },
];

let currentPage: Page = "home";
let reviewCompanionId = "";
let reviewRequest = 0;
let companions: Companion[] = [];
let localStatus: LocalStatus | null = null;
let toastTimer: number | undefined;
let freeCreatures: FreeCreature[] = [];
let selectedPreset = "beryl";

let selectedPromptCategory = "wonder-beasts";

interface FreePromptIdea { id: string; name: string; concept: string; prompt: string; }
interface FreePromptCategorySeed { id: string; label: string; icon: string; style: string; note: string; ideas: Array<[string, string, string]>; }
interface FreePromptCategory { id: string; label: string; icon: string; style: string; note: string; ideas: FreePromptIdea[]; }
const FREE_PROMPT_CATEGORY_SEEDS: FreePromptCategorySeed[] = [
  { id:"wonder-beasts", label:"Wonder Beasts", icon:"✧", style:"whimsical fantasy creature mascot", note:"Impossible little creatures with big personalities.", ideas:[
    ["waffle-wyrm","Waffle Wyrm","A tiny cinnamon dragon whose scale plates look like crisp waffles and whose nostrils puff maple-scented clouds."],
    ["sir-hopsalot","Sir Hops-a-Lot","A round moon rabbit knight in a teacup-sized acorn helmet, carrying a ridiculously tiny foam sword."],
    ["professor-puffclaw","Professor Puffclaw","A fluffy owl-bear scholar with oversized spectacles, ink-stained paws and a backpack full of shiny rocks."],
    ["noodlehorn","Noodlehorn","A cheerful unicorn with a bendy spaghetti horn, marshmallow hooves and a rainbow tail tied in a bow."],
    ["biscuit-basilisk","Biscuit Basilisk","A harmless biscuit-scaled lizard whose huge eyes turn grumpy rocks into soft cookies."],
    ["blorbo-bloomtail","Blorbo Bloomtail","A fuzzy blue forest beast with flower-shaped ears, leaf wings and a tail that sprouts tiny daisies."],
    ["pickle-pegasus","Pickle Pegasus","A mint-green winged pony with feathery celery wings and a proud, slightly crooked smile."],
    ["fluffernaut","Fluffernaut","A floating cosmic sheep in a bubble helmet, with starry wool and tiny rocket slippers."],
    ["toastasaurus","Toastasaurus","A baby dinosaur with golden toast-like plates, butter-yellow spots and a tail shaped like a question mark."],
    ["snifflescale","Sir Snifflescale","A polite mini sea-serpent with a knitted scarf, round glasses and a permanent sneeze sparkle."]
  ]},
  { id:"people-pals", label:"People & Pals", icon:"☺", style:"stylized friendly adult human character mascot", note:"Original grown-up characters, from everyday heroes to lovable oddballs.", ideas:[
    ["captain-napkin","Captain Napkin","A cheerful adult café owner superhero wearing an apron cape, carrying snacks and a notebook of terrible puns."],
    ["auntie-wifi","Auntie Wi-Fi","A stylish adult grandma inventor with silver curls, bright sneakers and a router-shaped handbag."],
    ["uncle-sidequest","Uncle Sidequest","A friendly adult delivery cyclist with a huge backpack, colorful patches and the expression of someone who took a wrong turn."],
    ["professor-pajamas","Professor Pajamas","An eccentric adult astronomer in star-print pajamas, fuzzy slippers and a coat full of little telescopes."],
    ["chef-chappal","Chef Chappal","A confident adult street-food chef wearing a spotless apron, dramatic moustache and comically oversized kitchen sandals."],
    ["mister-monday","Mister Monday","A sleepy adult office worker with a tiny coffee thermos, rumpled tie and heroic under-eye circles."],
    ["madam-mango","Madam Mango","A warm adult botanist in bright overalls, sun hat and a belt full of seed packets and garden tools."],
    ["detective-dosa","Detective Dosa","A clever adult detective in a folded-paper trench coat, round magnifying glasses and a crisp breakfast badge."],
    ["battery-bhai","Battery Bhai","An upbeat adult repair-shop tinkerer with colorful tool pockets, protective goggles and a pocket-sized fan."],
    ["dj-dandelion","DJ Dandelion","A joyful adult music-lover with headphones, flower-print jacket and a portable turntable backpack."]
  ]},
  { id:"anime-originals", label:"Anime Originals", icon:"✦", style:"original anime-inspired character design", note:"Fresh anime-style original characters, not existing franchise characters.", ideas:[
    ["ramen-ronin","Ramen Ronin","A young adult wandering noodle swordsman with a broth-bowl hat, steam-swirled scarf and a wooden ladle katana."],
    ["mecha-mochi","Mecha Mochi","A tiny adult pilot in a rounded pastel mecha suit with mochi-shaped shoulder armor and glowing friendship buttons."],
    ["neon-ninja-nila","Neon Ninja Nila","A confident adult night courier with teal-violet streetwear, glowing ribbon tools and a tiny holographic cat companion."],
    ["sakura-socks","Sakura Socks","A cheerful adult shrine-garden caretaker with blossom hair clips, mismatched socks and a basket of magical seed packets."],
    ["senpai-sardine","Senpai Sardine","A dramatic anime-style fish-shop apprentice in a crisp jacket, starry eyes and a tiny fish-shaped messenger bag."],
    ["pixel-princess-pia","Pixel Princess Pia","A brave adult arcade champion with a pixel crown, oversized jacket and a glowing handheld game console."],
    ["kawaii-kaiju-keeper","Kawaii Kaiju Keeper","A gentle adult monster caretaker in a utility jumpsuit, holding a miniature friendly kaiju on one palm."],
    ["thunder-tea-taro","Thunder Tea Taro","An energetic adult tea mage with lightning-shaped hair, a teapot staff and storm-cloud sleeves."],
    ["cosplay-capybara","Cosplay Capybara","An adult anime convention fan in an elaborate capybara mascot hoodie, carrying badges and a stack of manga."],
    ["moonlight-masala","Moonlight Masala","A calm adult spell-cook with crescent hair ornaments, a spice satchel and a floating glowing recipe book."]
  ]},
  { id:"animal-antics", label:"Animal Antics", icon:"🐾", style:"adorable expressive animal mascot illustration", note:"Familiar animals with very unserious jobs and hobbies.", ideas:[
    ["purrito","Purrito","A plump tabby cat curled like a burrito in a soft blanket tortilla, with only its delighted face and paws showing."],
    ["bark-twain","Bark Twain","A thoughtful beagle author wearing round spectacles, holding a tiny notebook and sitting beside one oversized pencil."],
    ["hedgehog-holmes","Hedgehog Holmes","A curious hedgehog detective with a magnifying glass, miniature cape and one leaf stuck to its quills."],
    ["corgi-mcflurry","Corgi McFlurry","A fluffy corgi wearing a tiny ice-cream vendor hat, with a wagging sprinkle-covered tail."],
    ["frogatha-christie","Frogatha Christie","A green frog mystery writer in a polka-dot scarf, balancing a lily-pad notebook on its knees."],
    ["otter-space","Otter Space","A playful river otter in a clear bubble helmet, hugging a floating pebble like a precious moon."],
    ["meowzart","Meowzart","A tuxedo cat composer at a toy piano, wearing a dramatic powdered wig and looking extremely serious."],
    ["capybaraista","Capybaraista","A relaxed capybara barista with a tiny apron, serving a cup of warm leaf tea from a miniature cart."],
    ["duckworth","Duckworth","A proud yellow duck in an oversized bow tie, carrying a briefcase full of absolutely useless feathers."],
    ["llama-drama","Llama Drama","A fluffy llama theatre star wearing a velvet cape, dramatic eyelashes and an expression fit for a standing ovation."]
  ]},
  { id:"plant-pals", label:"Plants & Greens", icon:"❀", style:"cute living plant mascot illustration", note:"Pocket-sized botanical friends with expressive faces.", ideas:[
    ["sproutacus","Sproutacus","A tiny heroic bean sprout wearing a leaf cape, flexing two delicate roots like mighty arms."],
    ["thyme-lord","Thyme Lord","A dignified thyme bush with a tiny clock monocle, curled herb moustache and a walking stick made from a twig."],
    ["prickly-pete","Prickly Pete","A round cactus with soft rounded spines, rosy cheeks and a knitted scarf wrapped safely around its pot."],
    ["fernando","Fern-ando","A floppy fern with a dramatic side part, expressive fronds and a miniature fan for hot afternoons."],
    ["basil-fizz","Basil Fizz","A bubbly basil plant in a fizzy soda glass planter, with minty leaves and little carbonation sparkles."],
    ["aloe-vera-wang","Aloe Vera Wang","A fashionable aloe plant wearing a tiny runway sash and elegant sunglasses, standing proudly in a terracotta pot."],
    ["monstera-mash","Monstera Mash","A baby monstera with oversized split leaves, tiny dancing shoes and a very enthusiastic grin."],
    ["pothos-potato","Pothos Potato","A sleepy pothos vine curled around a potato-shaped planter, with trailing leaves like messy hair."],
    ["mint-condition","Mint Condition","A fresh mint sprig with polished green leaves, a cheeky smile and a little sparkle-cleaning brush."],
    ["chilli-chuckles","Chilli Chuckles","A bright red chilli plant with tiny feet, leafy eyebrows and a mischievous grin, looking proud but not spicy."]
  ]},
  { id:"tree-spirits", label:"Tree Spirits", icon:"♧", style:"magical friendly tree spirit character illustration", note:"Old-soul trees, tiny saplings and forest guardians.", ideas:[
    ["branch-manager","Branch Manager","A miniature oak tree wearing a tiny office tie, carrying a clipboard and growing one new leaf for every completed task."],
    ["twiggy-stardust","Twiggy Stardust","A slender willow spirit with star-shaped leaves, glittering bark freckles and a flowing branch hairstyle."],
    ["sir-oak-a-lot","Sir Oak-a-Lot","A stout old oak guardian with acorn pauldrons, a mossy beard and a warm grandfatherly smile."],
    ["maple-mop","Maple Mop","A cheerful maple sapling with a leaf-shaped hairdo, autumn-colored foliage and a tiny broom made of twigs."],
    ["willow-wobble","Willow Wobble","A shy willow tree spirit with long drooping branch arms, a flower crown and soft glowing eyes."],
    ["bonsai-boss","Bonsai Boss","A confident miniature bonsai master tree with a curled trunk, neat cloud-like foliage and a tiny red tool belt."],
    ["cedar-cheddar","Cedar Cheddar","A friendly cedar spirit with layered evergreen branches, a cheese-yellow scarf and a very serious woodland grin."],
    ["palm-pudding","Palm Pudding","A tropical palm tree sprite with coconut cheeks, frond hair and tiny flip-flops."],
    ["acorny","Acorny","A baby acorn tree with a huge acorn cap, two leaf ears and a wobbly root stance."],
    ["the-great-barkini","The Great Barkini","A show-off forest magician tree with bark-patterned robes, branch-shaped arms and a cascade of floating leaves."]
  ]},
  { id:"snack-squad", label:"Snack Squad", icon:"🍡", style:"cute anthropomorphic snack mascot illustration", note:"Snack-shaped buddies who are always ready for a tiny party.", ideas:[
    ["dumplington","Dumplington","A steamed dumpling with pleated cheeks, tiny sneakers and a paper crown that keeps sliding sideways."],
    ["captain-crouton","Captain Crouton","A heroic golden crouton with a napkin cape, sesame freckles and a spoon-shaped shield."],
    ["mochi-mischief","Mochi Mischief","A squishy pink mochi ball with powdered-sugar cheeks, tiny arms and a delightfully sneaky grin."],
    ["nacho-average-pal","Nacho Average Pal","A cheerful tortilla chip wearing a melted-cheese cape and a tiny salsa-bowl backpack."],
    ["waffle-wobble","Waffle Wobble","A square waffle mascot with syrupy hair, blueberry buttons and butter pat slippers."],
    ["boba-bouncer","Boba Bouncer","A round milk-tea cup mascot with tapioca pearl freckles, a bubble wand and a straw like a jaunty antenna."],
    ["samosa-sam","Samosa Sam","A triangular samosa adventurer with a crunchy golden jacket, chutney satchel and brave little boots."],
    ["idli-billy","Idli Billy","A soft fluffy idli character with a tiny steamer-hat, coconut-chutney cape and gentle smile."],
    ["popcorn-poppins","Popcorn Poppins","A happy popcorn bucket with fluffy popcorn hair, striped socks and a confetti kernel trail."],
    ["pickle-poppins","Pickle Poppins","A bouncy pickle mascot in a tiny umbrella hat, with polka-dot cheeks and a pocket full of crunchy jokes."]
  ]},
  { id:"space-oddities", label:"Space Oddballs", icon:"✺", style:"whimsical cosmic alien mascot illustration", note:"Cosmic weirdos from the friendliest corner of the universe.", ideas:[
    ["cosmo-noodle","Cosmo Noodle","A noodle-shaped alien wrapped around a tiny ringed planet, wearing a bubble helmet and smiling with three eyes."],
    ["astro-potato","Astro Potato","A lumpy potato astronaut with moon-dust freckles, tiny thrusters and a proud explorer pose."],
    ["nebula-nibbles","Nebula Nibbles","A fluffy purple space hamster with a glowing star tail and a snack pouch full of meteor crumbs."],
    ["orbit-oops","Orbit Oops","A round blue alien with floating orbit rings, mismatched antennae and an apologetic smile."],
    ["moonbean","Moonbean","A sleepy crescent-moon bean creature in a quilted space blanket, holding one tiny star like a nightlight."],
    ["meteor-momo","Meteor Momo","A peach-colored comet buddy with a soft sparkling tail, round mittens and an excited open-mouth grin."],
    ["galactic-goober","Galactic Goober","A one-eyed lime-green alien with four tiny boots, a floating backpack and a very enthusiastic wave."],
    ["black-hole-biscuit","Black Hole Biscuit","A cookie-shaped cosmic creature with a harmless swirling cocoa center and orbiting sprinkle satellites."],
    ["stardust-samosa","Stardust Samosa","A golden triangular space traveler with constellation crumbs, a glass helmet and tiny rocket fins."],
    ["planet-pickle","Planet Pickle","A floating pickle-shaped planet pal with little crater dimples, leaf antennas and a ring made of cucumber ribbons."]
  ]},
  { id:"ocean-oddities", label:"Ocean Oddballs", icon:"≈", style:"adorable underwater sea creature mascot illustration", note:"Deep-sea pals with bright colors and absolutely no deadlines.", ideas:[
    ["bloop-mcgill","Bloop McGill","A round translucent deep-sea fish with glowing cheeks, tiny fins and a lantern bulb shaped like a jellybean."],
    ["shelldon","Shelldon","A baby sea turtle with a shell patterned like colorful patchwork tiles and a cheerful snorkel mask."],
    ["squidney","Squidney","A shy lavender squid with eight neatly curled tentacles, a bow tie and a tiny waterproof sketchbook."],
    ["clammy-davis","Clammy Davis","A smiling clam with pearl earrings, a velvet shell and the posture of a jazz lounge singer."],
    ["jellybean-jelly","Jellybean Jelly","A rainbow jellyfish with soft glowing tendrils, a transparent bell and a happy floating expression."],
    ["crabby-tabby","Crabby Tabby","A tiny orange crab with cat-ear-shaped claws, whisker freckles and a sideways shuffle."],
    ["professor-bubbles","Professor Bubbles","A wise pufferfish scientist with round glasses, a tiny lab coat and floating bubble equations."],
    ["narwhal-norman","Narwhal Norman","A plump pastel narwhal with a spiral party-horn tusk and a knitted ocean-blue scarf."],
    ["seahorse-salsa","Seahorse Salsa","A bright coral seahorse with a curled tail, maraca-like fins and a tiny dancer's hat."],
    ["tuna-turnip","Tuna Turnip","A goofy round tuna with turnip-shaped cheeks, leafy fins and an oversized grin."]
  ]},
  { id:"pocket-robots", label:"Pocket Robots", icon:"⌘", style:"cute original pocket robot mascot illustration", note:"Tiny machines with big feelings and questionable engineering.", ideas:[
    ["beep-biscuit","Beep Biscuit","A toaster-sized robot with a biscuit-shaped body, blinking pixel eyes and springy little feet."],
    ["toaster-dot-exe","Toaster.exe","A friendly retro toaster robot with chrome arms, warm toast antennae and a tiny glowing status screen."],
    ["wobbletron-3000","Wobbletron 3000","A cheerful robot assembled from colorful mismatched parts, with one wheel, one spring leg and a wobble-ready stance."],
    ["noodle-circuit","Noodle Circuit","A flexible noodle-shaped helper bot with bendy cable arms, LED freckles and a magnetized spoon tool."],
    ["usbert","USBert","A tiny rectangular robot with a USB-plug backpack, oversized round eyes and a very proud charging cable tail."],
    ["sprocket-pocket","Sprocket Pocket","A round brass pocket robot with gear-shaped ears, a wind-up key and a pouch of spare buttons."],
    ["bleep-bloopington","Bleep Bloopington","A polished toy robot with two antennae, a speaker belly and a face that displays happy pixel expressions."],
    ["four-oh-four-buddy","404 Buddy","A lovable little robot with a blank map screen, tiny explorer boots and a confused but optimistic wave."],
    ["mister-beep","Mister Beep","A dapper mini robot in a bow tie, with a kettle-shaped head and a tiny umbrella attachment."],
    ["clank-sprout","Clank Sprout","A garden helper robot with a watering-can backpack, soft moss patches and a seedling growing from its head."]
  ]}
];
const FREE_PROMPT_CATEGORIES: FreePromptCategory[] = FREE_PROMPT_CATEGORY_SEEDS.map((category) => ({
  ...category,
  ideas: category.ideas.map(([id, name, concept]) => ({
    id, name, concept,
    prompt: `Create an original ${category.style} named "${name}" for the BEAN LYF free companion collection. Design: ${concept} Render one complete, full-body character, centered and isolated, with a clear readable silhouette, expressive friendly face, polished premium character-concept art, soft studio lighting, crisp details and charming proportions. Transparent background, PNG with clean alpha edges. No scenery, no platform, no frame, no lettering, no logo, no watermark, no extra characters. Keep the entire character inside the canvas and readable as a small desktop pet.`
  }))
}));
const promptCount = FREE_PROMPT_CATEGORIES.reduce((count, category) => count + category.ideas.length, 0);
if(FREE_PROMPT_CATEGORIES.length!==10 || FREE_PROMPT_CATEGORIES.some(category=>category.ideas.length!==10) || promptCount!==100) throw new Error("Prompt collection count must be exactly 10 categories x 10 ideas.");


function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[char] ?? char);
}

function safeAccent(value: string): string {
  return /^#[0-9a-fA-F]{6}$/.test(value) ? value : "#c99b52";
}

function activeCompanion(): Companion | undefined {
  return companions.find((item) => item.isActive) ?? companions[0];
}

function toast(message: string): void {
  let element = document.querySelector<HTMLDivElement>(".toast");
  if (!element) {
    element = document.createElement("div");
    element.className = "toast";
    document.body.append(element);
  }
  element.textContent = message;
  element.classList.add("visible");
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => element?.classList.remove("visible"), 2800);
}

async function refreshData(): Promise<void> {
  if (isDesktop) {
    const [items, status] = await Promise.all([
      invoke<Companion[]>("list_companions"),
      invoke<LocalStatus>("local_status"),
    ]);
    companions = items;
    localStatus = status;
    return;
  }
  try {
    const saved = JSON.parse(localStorage.getItem("bean-lyf-companions") ?? "[]") as Companion[];
    companions = Array.isArray(saved) ? saved.map((item) => ({
      ...item,
      resting: item.resting === true,
      interactionCount: Number.isSafeInteger(item.interactionCount) && item.interactionCount >= 0 ? item.interactionCount : 0,
      lastInteractedAt: typeof item.lastInteractedAt === "string" ? item.lastInteractedAt : null,
    })) : [];
  } catch {
    companions = [];
  }
  localStatus = {
    appVersion: "browser-preview",
    dataDirectory: "Browser preview only",
    databaseFile: "localStorage preview",
    companionCount: companions.length,
  };
}

const builtInIds = new Set(["beryl", "kumo", "pip", "lumi", "moss", "nova"]);
function builtInImage(presetId: string, name: string): string {
  return builtInIds.has(presetId) ? '<img src="/creatures/' + presetId + '.svg" alt="Original 2D illustration of ' + escapeHtml(name) + '" draggable="false" />' : "";
}
function avatarMarkup(accent: string, size = "large", id = "", name = "companion"): string {
  const presetId = freeCreatures.find((item) => item.companionId === id)?.presetId ?? "";
  if (builtInIds.has(presetId)) return '<div class="creature-avatar ' + size + ' built-in-art" aria-label="' + escapeHtml(name) + ' illustration">' + builtInImage(presetId, name) + '</div>';
  const color = safeAccent(accent);
  return `<div class="creature-avatar ${size}" style="--creature-accent:${color}" aria-label="Illustrated companion preview">
    <span class="creature-ear ear-left"></span><span class="creature-ear ear-right"></span>
    <span class="creature-body"><span class="creature-eye eye-left"></span><span class="creature-eye eye-right"></span><span class="creature-mouth"></span><span class="creature-belly"></span></span>
    <span class="creature-shadow"></span>
  </div>`;
}

function shellMarkup(): string {
  const active = activeCompanion();
  return `
    <div class="app-shell">
      <aside class="sidebar">
        <div class="brand-lockup"><picture><source srcset="${beanLyfLightLogo}" media="(prefers-color-scheme: light)" /><img class="brand-logo-image" src="${beanLyfDarkLogo}" alt="BEAN LYF — Your little universe" /></picture></div>
        <div class="sidebar-label">WORKSPACE</div>
        <nav class="nav-list" aria-label="Main navigation">
          ${navItems.map((item) => `<button class="nav-item ${currentPage === item.id ? "active" : ""}" data-page="${item.id}"><span class="nav-icon">${item.icon}</span><span>${item.label}</span>${item.id === "create" ? '<span class="nav-plus">+</span>' : ""}</button>`).join("")}
        </nav>
        <div class="sidebar-bottom">
          <div class="privacy-chip"><span class="privacy-dot"></span><div><strong>Private by default</strong><small>Your companion stays here</small></div></div>
          <div class="sidebar-version">DESKTOP PREVIEW · 0.1.0</div>
        </div>
      </aside>
      <main class="main-area">
        <header class="topbar">
          <div class="breadcrumb"><span>BEAN LYF</span><i>/</i><strong>${navItems.find((item) => item.id === currentPage)?.label ?? "Home"}</strong></div>
          <div class="topbar-right"><span class="local-indicator"><span></span> LOCAL SPACE</span><div class="profile-dot"><img src="${beanLyfAppIcon}" alt="BEAN LYF" /></div></div>
        </header>
        <section class="page-content" id="page-content">${pageMarkup(active)}</section>
      </main>
    </div>`;
}

function pageMarkup(active: Companion | undefined): string {
  switch (currentPage) {
    case "create": return createPageMarkup();
    case "riishe": return chatPageMarkup();
    case "companions": return companionsPageMarkup();
    case "collection": return freeCollectionPageMarkup();
    case "ai-team": return aiTeamPageMarkup();
    case "library": return libraryPageMarkup();
    case "settings": return settingsPageMarkup();
    default: return homePageMarkup(active);
  }
}

function homePageMarkup(active: Companion | undefined): string {
  if (!active) {
    return `
      <div class="welcome-row"><div><div class="eyebrow">A NEW KIND OF DESKTOP COMPANION</div><h1>Make room for a little <em>life.</em></h1><p class="lead">Imagine a creature that feels like yours. Give it a name, a personality and a place in your day.</p></div><div class="welcome-orbit"><div class="orbit orbit-one"></div><div class="orbit orbit-two"></div><div class="orbit-creature">${avatarMarkup("#c99b52", "hero")}</div></div></div>
      <div class="empty-create-card"><div class="empty-symbol">✳</div><div><h2>Your story starts with a creature.</h2><p>Create your first companion and give it an identity.</p></div><button class="primary-button" data-go="create">Create your companion <span>→</span></button></div>
      <div class="section-heading"><div><div class="eyebrow">THE BEAN LYF PROMISE</div><h2>A companion, not another app to manage.</h2></div></div>
      <div class="feature-grid"><article class="feature-card"><span>01</span><h3>Made around you</h3><p>Describe the creature you imagine. Shape its identity in your own words.</p></article><article class="feature-card"><span>02</span><h3>Lives on your desktop</h3><p>Keep a small, expressive companion close while you work and create.</p></article><article class="feature-card"><span>03</span><h3>Yours to keep</h3><p>Identity and companion records are saved locally on this device.</p></article></div>`;
  }
  return `
    <div class="welcome-row compact"><div><div class="eyebrow">YOUR LITTLE UNIVERSE</div><h1>Good to see you <em>again.</em></h1><p class="lead">A little company makes the day better.</p></div></div>
    <div class="companion-hero-card">
      <div class="companion-copy"><div class="eyebrow">YOUR ACTIVE COMPANION</div><div class="companion-name-row"><h2>${escapeHtml(active.name)}</h2><span class="active-pill">${active.resting ? "RESTING" : "AT HOME"}</span></div><p>${escapeHtml(active.personality)}</p><div class="companion-meta"><span>✧ ${escapeHtml(active.purpose)}</span><span>♡ ${active.interactionCount} little hello${active.interactionCount === 1 ? "" : "s"}</span><span>◉ Saved on this device</span></div><div class="hero-actions"><button class="primary-button" data-action="open-companion">Bring ${escapeHtml(active.name)} to desktop <span>↗</span></button><button class="quiet-button" data-page="companions">View identity</button></div></div>
      <div class="hero-art" style="--creature-accent:${safeAccent(active.accent)}"><div data-portrait="${escapeHtml(active.id)}">${avatarMarkup(active.accent, "hero", active.id, active.name)}</div><div class="hero-art-caption"><span class="online-dot"></span> YOUR COMPANION</div></div>
    </div>
    <div class="dashboard-grid"><article class="dashboard-card"><div class="card-kicker">IDENTITY</div><h3>One of a kind.</h3><p>${escapeHtml(active.appearance)}</p><button class="text-button" data-page="companions">Open companion profile →</button></article><article class="dashboard-card"><div class="card-kicker">AI TEAM</div><h3>Creation is a team effort.</h3><p>RIISHE coordinates your ideas with the BEAN specialist systems.</p><button class="text-button" data-page="ai-team">Explore the team →</button></article><article class="dashboard-card"><div class="card-kicker">YOUR LIBRARY</div><h3>${companions.length} companion ${companions.length === 1 ? "identity" : "identities"}</h3><p>Your saved companions and their portable identity packages.</p><button class="text-button" data-page="library">Open library →</button></article></div>`;
}

function createPageMarkup(): string {
  return `
    <div class="page-intro"><div class="eyebrow">THE FIRST HELLO</div><h1>Imagine your <em>companion.</em></h1><p class="lead">Start with a feeling, a creature or a wild idea. You can shape the details as you go.</p></div>
    <section class="creation-path"><div><span class="eyebrow">CREATE WITH RIISHE</span><h2>Start with your idea, not a form.</h2><p>Talk through the details, review RIISHE’s proposed identity, then choose whether to save it. A local model is required; nothing is saved automatically.</p></div><button class="primary-button" type="button" id="create-with-riishe">Start a conversation →</button></section>
    <p class="manual-label">OR CREATE MANUALLY · THE ORIGINAL IDENTITY FORM</p>
    <form class="create-layout" id="create-form">
      <div class="form-panel"><div class="form-step"><span>01</span><div><h2>Give them a name</h2><p>What should we call your new friend?</p></div></div><label class="field-label" for="companion-name">COMPANION NAME</label><input id="companion-name" name="name" maxlength="48" required placeholder="e.g. Miso" autocomplete="off" />
      <div class="form-step second"><span>02</span><div><h2>Describe their look</h2><p>Write what you picture. This is your creative brief.</p></div></div><label class="field-label" for="companion-appearance">APPEARANCE NOTES</label><textarea id="companion-appearance" name="appearance" maxlength="1200" required rows="4" placeholder="A tiny cloud fox with soft round ears, warm amber eyes and a tail that glows like a lantern..."></textarea>
      <div class="two-fields"><div><label class="field-label" for="companion-personality">PERSONALITY</label><input id="companion-personality" name="personality" maxlength="500" required placeholder="Curious, gentle, playful" /></div><div><label class="field-label" for="companion-purpose">PURPOSE</label><input id="companion-purpose" name="purpose" maxlength="500" required placeholder="Keep me company while I work" /></div></div>
      <div class="field-label">SIGNATURE COLOUR</div><div class="colour-row"><label class="colour-choice selected"><input type="radio" name="accent" value="#c99b52" checked /><span style="--swatch:#c99b52"></span>Amber</label><label class="colour-choice"><input type="radio" name="accent" value="#7da9a0" /><span style="--swatch:#7da9a0"></span>Sage</label><label class="colour-choice"><input type="radio" name="accent" value="#a58bc7" /><span style="--swatch:#a58bc7"></span>Lavender</label><label class="colour-choice"><input type="radio" name="accent" value="#d98788" /><span style="--swatch:#d98788"></span>Rose</label></div>
      <div class="form-footer"><span>Saved locally on this device.</span><button class="primary-button" type="submit">Save companion identity <span>→</span></button></div></div>
      <aside class="creation-preview"><div class="preview-label">A LITTLE PREVIEW</div><div class="preview-stage" id="creation-avatar">${avatarMarkup("#c99b52", "hero")}</div><div class="preview-caption"><strong id="preview-name">Your new friend</strong><span id="preview-mood">Waiting to meet you</span></div><div class="preview-note">This illustrated starter appearance is a UI preview, not AI-generated artwork.</div></aside>
    </form>`;
}

function companionsPageMarkup(): string {
  if (!companions.length) return `<div class="page-intro"><div class="eyebrow">YOUR CREATURES</div><h1>My <em>companions.</em></h1><p class="lead">Every companion begins with an idea.</p></div><div class="empty-state"><div class="empty-symbol">◉</div><h2>No companions yet</h2><p>Create your first identity to see it here.</p><button class="primary-button" data-go="create">Create a companion →</button></div>`;
  return `<div class="page-intro"><div class="eyebrow">YOUR CREATURES</div><h1>My <em>companions.</em></h1><p class="lead">The identities you have created and saved on this device.</p></div><div class="companion-list">${companions.map((item) => `<article class="companion-list-card"><div class="list-avatar" data-portrait="${escapeHtml(item.id)}">${avatarMarkup(item.accent, "small", item.id, item.name)}</div><div class="list-copy"><div class="list-title-row"><h2>${escapeHtml(item.name)}</h2>${item.isActive ? '<span class="active-pill">ACTIVE</span>' : ""}</div><p>${escapeHtml(item.personality)}</p><small>${escapeHtml(item.appearance)}</small></div><div class="list-actions"><button class="secondary-button" data-review="${escapeHtml(item.id)}" type="button" aria-label="Review artwork for ${escapeHtml(item.name)}">Review artwork</button>${item.isActive ? '<span class="current-label">CURRENT COMPANION</span>' : `<button class="secondary-button" data-activate="${item.id}">Make active</button>`}</div></article>`).join("")}</div><section id="artwork-review" class="artwork-review" aria-label="Companion artwork review" aria-live="polite"></section><button class="secondary-button add-another" data-go="create">+ Create another companion</button>`;
}


function freeCollectionPageMarkup(): string {
  const chosen = freeCreatures.find((item) => item.presetId === selectedPreset) ?? freeCreatures[0];
  const tiles = freeCreatures.map((item) =>
    '<button class="free-creature-tile ' + (item.presetId === chosen?.presetId ? 'selected' : '') + '" type="button" data-preview-preset="' + escapeHtml(item.presetId) + '" aria-label="Preview ' + escapeHtml(item.name) + '">' +
    builtInImage(item.presetId, item.name) + '<strong>' + escapeHtml(item.name) + '</strong><small>' +
    (item.companionId ? (item.isActive ? 'ACTIVE' : 'ADOPTED') : 'FREE') + '</small></button>'
  ).join('');
  const preview = chosen ? (
    '<article class="free-creature-preview"><div class="free-preview-art">' + builtInImage(chosen.presetId, chosen.name) + '</div><div>' +
    '<span class="eyebrow">FREE · 2D COMPANION</span><h2>' + escapeHtml(chosen.name) + '</h2>' +
    '<p>' + escapeHtml(chosen.description) + '</p><p>' + escapeHtml(chosen.appearance) + '</p>' +
    '<p><strong>Personality:</strong> ' + escapeHtml(chosen.personality) + '</p>' +
    '<p><strong>Purpose:</strong> ' + escapeHtml(chosen.purpose) + '</p>' +
    '<p><strong>Enjoys:</strong> ' + escapeHtml(chosen.preferredInteraction) + '</p><div class="free-actions">' +
    (!chosen.companionId
      ? '<button class="primary-button" data-adopt="' + escapeHtml(chosen.presetId) + '"' + (!isDesktop ? ' disabled' : '') + '>Adopt ' + escapeHtml(chosen.name) + ' for free</button>'
      : '<button class="secondary-button" data-switch="' + escapeHtml(chosen.companionId) + '"' + (chosen.isActive ? ' disabled' : '') + '>' + (chosen.isActive ? 'Active companion' : 'Make active') + '</button>' +
        '<button class="secondary-button" data-favorite="' + escapeHtml(chosen.presetId) + '" aria-pressed="' + String(chosen.favorite) + '">' + (chosen.favorite ? '★ Favorited' : '☆ Favorite') + '</button>') +
    '</div></div></article>'
  ) : '';
  return '<div class="page-intro"><div class="eyebrow">NO PURCHASE REQUIRED</div><h1>Meet the <em>free creatures.</em></h1>' +
    '<p class="lead">Six original, locally bundled 2D friends. Preview before choosing; your existing companions stay yours.</p></div>' +
    '<section id="free-collection" aria-label="Free creature collection">' +
    (freeCreatures.length ? '<div class="free-creature-grid">' + tiles + '</div>' : '<p>Loading free creatures from this device…</p>') +
    preview + '<button class="secondary-button" data-restore-companion' + (!isDesktop ? ' disabled' : '') + '>Restore previous companion</button>' +
    '<p class="library-footnote">The six adoptable starter creatures include built-in artwork. The 100 prompt ideas below are free to browse and copy; copying a prompt does not generate or purchase artwork.</p></section>' + promptLibraryMarkup();
}


function promptLibraryMarkup(): string {
  const category = FREE_PROMPT_CATEGORIES.find((item) => item.id === selectedPromptCategory) ?? FREE_PROMPT_CATEGORIES[0];
  const categoryButtons = FREE_PROMPT_CATEGORIES.map((item) =>
    '<button class="prompt-category-button ' + (item.id === category.id ? 'selected' : '') + '" type="button" data-prompt-category="' + item.id + '" aria-pressed="' + String(item.id === category.id) + '">' +
    '<span class="prompt-category-icon">' + item.icon + '</span><span class="prompt-category-label">' + escapeHtml(item.label) + '</span><small>10 ideas</small></button>'
  ).join('');
  const cards = category.ideas.map((idea, index) =>
    '<article class="prompt-idea-card"><div class="prompt-idea-index">' + String(index + 1).padStart(2, '0') + '</div>' +
    '<div class="prompt-idea-copy"><h3>' + escapeHtml(idea.name) + '</h3><p>' + escapeHtml(idea.concept) + '</p><small>' + escapeHtml(category.label) + ' · Original character</small></div>' +
    '<button class="secondary-button" type="button" data-copy-prompt="' + idea.id + '">Copy prompt</button></article>'
  ).join('');
  return '<section class="free-prompt-library" aria-label="Free image prompt library" data-prompt-count="' + promptCount + '">' +
    '<div class="prompt-library-heading"><div><span class="eyebrow">100 ORIGINAL IDEAS · FREE PLAN</span><h2>Dream up your next <em>little friend.</em></h2><p>Pick a world, meet ten funny characters, then copy a ready-to-use image prompt.</p></div><button class="secondary-button" type="button" data-copy-category="' + category.id + '">Copy all 10 prompts</button></div>' +
    '<div class="prompt-category-grid" aria-label="Prompt categories">' + categoryButtons + '</div>' +
    '<div class="prompt-category-title"><div><span class="eyebrow">' + escapeHtml(category.label.toUpperCase()) + '</span><h3>' + escapeHtml(category.note) + '</h3></div><span class="prompt-count">10 PROMPTS</span></div>' +
    '<div class="prompt-idea-grid">' + cards + '</div>' +
    '<p class="library-footnote">All prompts are original concepts. Anime-style entries are original characters, not copies of existing series or characters. Image generation runs only when you choose a compatible generation workflow.</p>' +
    '</section>';
}

async function copyPromptText(value: string): Promise<void> {
  if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
    await navigator.clipboard.writeText(value);
    return;
  }
  const helper = document.createElement("textarea");
  helper.value = value;
  helper.setAttribute("readonly", "");
  helper.style.position = "fixed";
  helper.style.opacity = "0";
  document.body.append(helper);
  helper.select();
  const copied = typeof document.execCommand === "function" && document.execCommand("copy");
  helper.remove();
  if (!copied) throw new Error("Clipboard permission is unavailable");
}

async function loadFreeCollection(): Promise<void> {
  if (!isDesktop) { freeCreatures = []; return; }
  try {
    freeCreatures = await invoke<FreeCreature[]>("list_free_creatures");
    if (currentPage === "collection") renderShell();
  } catch (error) {
    toast("Free creature collection unavailable: " + String(error));
  }
}

function bindFreeCollection(): void {
  appRoot?.querySelectorAll<HTMLButtonElement>("[data-prompt-category]").forEach((button) => {
    button.addEventListener("click", () => {
      selectedPromptCategory = button.dataset.promptCategory ?? "wonder-beasts";
      renderShell();
    });
  });
  appRoot?.querySelectorAll<HTMLButtonElement>("[data-copy-prompt]").forEach((button) => {
    button.addEventListener("click", async () => {
      const idea = FREE_PROMPT_CATEGORIES.flatMap((category) => category.ideas).find((item) => item.id === button.dataset.copyPrompt);
      if (!idea) { toast("This prompt could not be found."); return; }
      try {
        await copyPromptText(idea.prompt);
        toast(idea.name + " prompt copied.");
      } catch (error) {
        toast("Could not copy prompt: " + String(error));
      }
    });
  });
  appRoot?.querySelectorAll<HTMLButtonElement>("[data-copy-category]").forEach((button) => {
    button.addEventListener("click", async () => {
      const category = FREE_PROMPT_CATEGORIES.find((item) => item.id === button.dataset.copyCategory);
      if (!category) { toast("This prompt category could not be found."); return; }
      try {
        await copyPromptText(category.ideas.map((idea, index) => (index + 1) + ". " + idea.name + "\\n" + idea.prompt).join("\\n\\n"));
        toast("All 10 " + category.label + " prompts copied.");
      } catch (error) {
        toast("Could not copy prompts: " + String(error));
      }
    });
  });
  appRoot?.querySelectorAll<HTMLButtonElement>("[data-preview-preset]").forEach((button) => {
    button.addEventListener("click", () => {
      selectedPreset = button.dataset.previewPreset ?? "beryl";
      renderShell();
    });
  });
  appRoot?.querySelectorAll<HTMLButtonElement>("[data-adopt],[data-switch],[data-favorite],[data-restore-companion]").forEach((button) => {
    button.addEventListener("click", async () => {
      if (!isDesktop) return;
      button.disabled = true;
      try {
        if (button.dataset.adopt) await invoke("adopt_free_creature", { presetId: button.dataset.adopt });
        else if (button.dataset.switch) await invoke("set_active_companion", { id: button.dataset.switch });
        else if (button.dataset.favorite) await invoke("favorite_free_creature", {
          presetId: button.dataset.favorite,
          favorite: button.getAttribute("aria-pressed") !== "true",
        });
        else await invoke("restore_previous_companion");
        await refreshData();
        await loadFreeCollection();
        toast("Creature collection saved on this device.");
      } catch (error) {
        button.disabled = false;
        toast("Could not update collection: " + String(error));
      }
    });
  });
}

function aiTeamPageMarkup(): string {
  const team = [
    ["RIISHE", "Conversation and orchestration", "Understands your idea and coordinates the creation journey.", "✧"],
    ["LAXII", "Creature artwork and image assets", "Creates the visual artwork and portrait assets for your companion.", "◈"],
    ["GIFTZ", "Behaviour and coding", "Builds validated companion behaviour within permission boundaries.", "⌘"],
    ["JAZMII", "Animation and motion", "Creates expressive animation and motion assets.", "〰"],
    ["NIIKI", "VFX and compositing", "Creates visual effects and compositing assets.", "✦"],
    ["GANGZII", "Sound and voice", "Creates speech, sound effects and audio assets.", "♫"],
  ];
  return `<div class="page-intro"><div class="eyebrow">THE CREATIVE TEAM</div><h1>Meet the <em>AI team.</em></h1><p class="lead">Each specialist has a focused role in bringing your companion to life.</p></div><div class="team-grid">${team.map(([name, role, description, icon]) => `<article class="team-card"><div class="team-icon">${icon}</div><div class="team-card-top"><span class="eyebrow">BEAN SPECIALIST</span><span class="team-state">ROLE DEFINED</span></div><h2>${name}</h2><h3>${role}</h3><p>${description}</p></article>`).join("")}</div><div class="honesty-note"><span>✧</span><p>AI-generated artwork, behaviour and audio are only presented as completed when a compatible local model has actually produced and validated the result. This screen does not simulate specialist output.</p></div>`;
}

interface ChatReply { status: string; error?: string; reason?: string; available?: boolean; provider_remote?: boolean;
  operational?: boolean; request_id?: string; model_setup?: {model_id: string; model_file: string;
    model_sha256: string; model_directories: string[]; runtime_file: string; runtime_configured: boolean};
  events?: Array<{kind: string; text: string; model_id?: string; memory_persisted?: boolean}>;
  has_more?: boolean; messages?: Array<{role: string; content: string}>;
  conversations?: Array<{conversation_id: string; message_count: number}>;
  draft?: CompanionDraft; }
let conversationId: string = crypto.randomUUID();
let activeChatId = "";
let chatMessages: Array<{role: string; content: string}> = [];
let chatConsent = false;
let creationMode = false;
let proposedDraft: CompanionDraft | null = null;
let creatingSave = false;

async function riishe(method: string, params: Record<string, unknown>): Promise<ChatReply> {
  if (!isDesktop) return { status: "unavailable", error: "Local AI requires the installed desktop application." };
  return invoke<ChatReply>("riishe_request", { method, params });
}

function chatPageMarkup(): string {
  return `<div class="page-intro"><div class="eyebrow">PRIVATE LOCAL CONVERSATION</div><h1>Talk with <em>RIISHE.</em></h1><p class="lead">Replies only appear after an installed local model actually generates them.</p></div>
    <div class="chat-panel"><p id="chat-readiness" role="status">Checking local AI…</p>
    <section id="chat-model-setup" aria-label="Local RIISHE model setup" hidden></section>
    <label><input type="checkbox" id="chat-consent" ${chatConsent ? "checked" : ""}> Save and read this conversation on this device</label>
    <div><button class="secondary-button" id="chat-history">Read saved conversation</button> <button class="secondary-button" id="chat-list">Saved conversations</button> <button class="secondary-button" id="chat-new">New conversation</button></div>
    <label for="chat-specialist">AI team</label><select id="chat-specialist" aria-describedby="chat-specialist-status">
      <option value="RIISHE">RIISHE · local conversation and coordination</option>
      <option value="GIFTZ">GIFTZ · coding (runtime not installed)</option>
      <option value="LAXII">LAXII · images (runtime not verified)</option>
      <option value="JAZMII">JAZMII · motion (runtime not installed)</option>
      <option value="NIIKI">NIIKI · effects (runtime not installed)</option>
      <option value="GANGZII">GANGZII · audio (runtime not installed)</option>
    </select><p id="chat-specialist-status" role="status">RIISHE handles local conversation when its approved model is installed. Other specialists cannot run until their verified local runtimes are integrated.</p>
    <div id="chat-saved" aria-label="Saved local conversations"></div>
    ${creationMode ? `<section class="creation-brief"><span class="eyebrow">EVOLVING BRIEF · IN THIS SESSION</span><p id="creation-brief-text"></p><div class="chat-actions"><button type="button" class="secondary-button" id="chat-propose">Prepare identity for review</button><button type="button" class="secondary-button" id="chat-reject">Reject proposal</button></div><div id="chat-proposal"></div></section>` : `<button class="secondary-button" type="button" id="chat-create">Create with RIISHE</button>`}
    <div class="chat-messages" id="chat-messages" aria-live="polite"></div>
    <form id="chat-form"><label for="chat-prompt">Your message</label><textarea id="chat-prompt" maxlength="60000" required placeholder="Tell RIISHE about your companion…"></textarea><div class="chat-actions"><button class="primary-button" type="submit" id="chat-send">Send</button><button class="secondary-button" type="button" id="chat-stop">Stop</button></div></form></div>`;
}

function renderChatMessages(): void {
  const panel = appRoot?.querySelector<HTMLElement>("#chat-messages");
  if (!panel) return;
  panel.replaceChildren();
  for (const item of chatMessages) {
    const message = document.createElement("p");
    message.className = `chat-message ${item.role === "user" ? "user" : "assistant"}`;
    message.textContent = `${item.role === "user" ? "You" : "RIISHE"}: ${item.content}`;
    panel.append(message);
  }
  panel.scrollTop = panel.scrollHeight;
  renderCreationReview();
}

function renderCreationReview(): void {
  const brief = appRoot?.querySelector<HTMLElement>("#creation-brief-text");
  if (brief) {
    const ownerTurns = chatMessages.filter((m) => m.role === "user" &&
      !m.content.startsWith("Please propose the companion identity based on our conversation.")).slice(-4);
    brief.textContent = ownerTurns.length ? ownerTurns.map((m) => m.content).join(" · ").slice(0, 1800)
      : "Describe the companion you imagine. RIISHE can ask follow-up questions; this brief stays in memory unless you opt into history.";
  }
  const panel = appRoot?.querySelector<HTMLElement>("#chat-proposal");
  if (!panel) return;
  panel.replaceChildren();
  if (!proposedDraft) return;
  const title = document.createElement("h3");
  title.textContent = "Review this proposed identity";
  panel.append(title);
  for (const field of ["name", "appearance", "personality", "purpose", "accent"] as const) {
    const row = document.createElement("p");
    const label = document.createElement("strong");
    label.textContent = `${field}: `;
    row.append(label, document.createTextNode(proposedDraft[field]));
    panel.append(row);
  }
  const note = document.createElement("p");
  note.textContent = "This is model-generated text, not artwork or a saved companion. Review every detail. Approve to save the identity locally, or describe revisions in chat.";
  panel.append(note);
  const approve = document.createElement("button");
  approve.className = "primary-button";
  approve.textContent = "Approve and save identity →";
  approve.disabled = creatingSave;
  approve.addEventListener("click", async () => {
    if (!proposedDraft || creatingSave || activeChatId) return;
    if (!isDesktop) { toast("Saving requires the installed desktop application."); return; }
    creatingSave = true;
    approve.disabled = true;
    try {
      await invoke<Companion>("save_companion", {draft: proposedDraft});
      proposedDraft = null;
      await refreshData();
      currentPage = "companions";
      renderShell();
      toast("Approved identity saved locally.");
    } catch (error) { toast(`Could not save identity: ${String(error)}`); }
    finally { creatingSave = false; approve.disabled = false; }
  });
  panel.append(approve);
}


function bindChat(): void {
  const panel = appRoot?.querySelector<HTMLFormElement>("#chat-form");
  if (!panel) return;
  renderChatMessages();
  appRoot?.querySelector<HTMLElement>("#chat-create")?.addEventListener("click", () => {
    if (activeChatId) return;
    creationMode = true; proposedDraft = null; renderShell();
  });
  appRoot?.querySelector<HTMLElement>("#chat-reject")?.addEventListener("click", () => {
    proposedDraft = null; renderCreationReview(); toast("Proposal rejected; nothing saved.");
  });
  appRoot?.querySelector<HTMLElement>("#chat-propose")?.addEventListener("click", () => {
    if (activeChatId) { toast("Wait for the current turn to finish."); return; }
    if (!chatMessages.some((m) => m.role === "user")) { toast("Describe your companion first."); return; }
    const input = appRoot?.querySelector<HTMLTextAreaElement>("#chat-prompt");
    if (!input) return;
    input.value = "Please propose the companion identity based on our conversation. If essential details are missing, do not guess; ask me first.";
    panel.requestSubmit();
  });
  const indicator = appRoot?.querySelector<HTMLElement>("#chat-readiness");
  void riishe("status", {}).then((result) => {
    if (indicator) indicator.textContent = result.provider_remote
      ? "This desktop journey requires a local model; remote inference is not used."
      : result.available
      ? result.operational ? "Local model verified by a successful generation." : "Local model configured; inference not yet proven."
      : result.reason ?? result.error ?? "Local AI is unavailable.";
    const setup = appRoot?.querySelector<HTMLElement>("#chat-model-setup");
    if (setup && result.model_setup && !result.available) {
      const info = result.model_setup;
      setup.hidden = false;
      setup.innerHTML = `<h3>Set up local RIISHE</h3><p>The installer includes the worker, not the model or inference runtime. No model is downloaded automatically. The reviewed Resolve-Model.ps1 and Install-Model.ps1 tools in the trusted source checkout require separate owner approval before a large download; an existing verified installation can be reused.</p>
        <p>Install only the reviewed <strong>${escapeHtml(info.model_id)}</strong> model. Keep its original <code>${escapeHtml(info.model_file)}</code> and <code>model.bean-model.json</code> together in one of these folders:</p>
        <ul>${info.model_directories.map(path => `<li><code>${escapeHtml(path)}</code></li>`).join("")}</ul>
        <p>Install the pinned, verified <code>llama-server.exe</code> and its required libraries at <code>${escapeHtml(info.runtime_file)}</code>, or use the existing verified Windows runtime build location. After installation, restart BEAN LYF to verify the model and runtime. A model is not considered operational until real local generation succeeds.</p>`;
    }
  }).catch((error: unknown) => { if (indicator) indicator.textContent = String(error); });
  appRoot?.querySelector<HTMLInputElement>("#chat-consent")?.addEventListener("change", (event) => {
    chatConsent = (event.target as HTMLInputElement).checked;
  });
  appRoot?.querySelector<HTMLElement>("#chat-new")?.addEventListener("click", () => {
    if (activeChatId) { toast("Stop this generation before starting another conversation."); return; }
    const previous = conversationId;
    conversationId = crypto.randomUUID(); chatMessages = []; proposedDraft = null; renderChatMessages();
    void riishe("context.clear", {conversation_id: previous}).catch(() => {});
  });
  appRoot?.querySelector<HTMLElement>("#chat-list")?.addEventListener("click", async () => {
    if (!chatConsent) { toast("Enable local history consent first."); return; }
    try {
      const result = await riishe("history.list", {history_consent: true});
      if (result.status !== "success") { toast(result.error ?? "History unavailable"); return; }
      const saved = appRoot?.querySelector<HTMLElement>("#chat-saved");
      if (!saved) return;
      saved.replaceChildren();
      for (const entry of result.conversations ?? []) {
        const button = document.createElement("button");
        button.className = "secondary-button";
        button.textContent = `Conversation · ${entry.message_count} messages`;
        button.addEventListener("click", async () => {
          if (activeChatId) return;
          conversationId = entry.conversation_id; proposedDraft = null;
          const history = await riishe("history.get", {conversation_id: conversationId, history_consent: true});
          if (history.status === "success") {
            chatMessages = (history.messages ?? []).filter((m) => m.role === "user" || m.role === "assistant");
            renderChatMessages();
          } else toast(history.error ?? "History unavailable");
        });
        saved.append(button);
      }
    } catch (error) { toast(`History unavailable: ${String(error)}`); }
  });
  appRoot?.querySelector<HTMLElement>("#chat-history")?.addEventListener("click", async () => {
    if (!chatConsent) { toast("Enable local history consent first."); return; }
    try {
      const result = await riishe("history.get", { conversation_id: conversationId, history_consent: true });
      if (result.status !== "success") { toast(result.error ?? "History unavailable"); return; }
      proposedDraft = null;
      chatMessages = (result.messages ?? []).filter((m) => m.role === "user" || m.role === "assistant");
      renderChatMessages();
    } catch (error) { toast(`History unavailable: ${String(error)}`); }
  });
  appRoot?.querySelector<HTMLElement>("#chat-stop")?.addEventListener("click", async () => {
    if (activeChatId) await riishe("chat.cancel", { request_id: activeChatId });
  });
  const specialist = appRoot?.querySelector<HTMLSelectElement>("#chat-specialist");
  specialist?.addEventListener("change", () => {
    const enabled = specialist.value === "RIISHE";
    const info = appRoot?.querySelector<HTMLElement>("#chat-specialist-status");
    if (info) info.textContent = enabled
      ? "RIISHE handles local conversation when its approved model is installed."
      : `${specialist.value} is not connected to a verified local runtime. No request will be sent.`;
    const send = appRoot?.querySelector<HTMLButtonElement>("#chat-send");
    if (send) send.disabled = !enabled;
  });
  panel.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (activeChatId || specialist?.value !== "RIISHE") return;
    const promptInput = appRoot?.querySelector<HTMLTextAreaElement>("#chat-prompt");
    const prompt = promptInput?.value.trim() ?? "";
    if (!prompt || prompt.length > 60000) return;
    const proposalMode = creationMode && prompt.startsWith("Please propose the companion identity based on our conversation.");
    if (creationMode) proposedDraft = null;
    const send = appRoot?.querySelector<HTMLButtonElement>("#chat-send");
    if (send) send.disabled = true;
    try {
      const started = await riishe("chat.start", { conversation_id: conversationId, prompt, history_consent: chatConsent,
        creation_mode: creationMode, proposal_mode: proposalMode });
      if (started.status !== "accepted" || !started.request_id) { toast(started.error ?? "Local model is unavailable"); return; }
      activeChatId = started.request_id;
      chatMessages.push({role: "user", content: prompt}, {role: "assistant", content: ""});
      if (chatMessages.length > 32) chatMessages = chatMessages.slice(-32);
      if (promptInput) promptInput.value = "";
      renderChatMessages();
      for (let count = 0; count < 1800 && activeChatId; count++) {
        const result = await riishe("chat.poll", {request_id: activeChatId});
        for (const evt of result.events ?? []) if (evt.kind === "token") {
          chatMessages[chatMessages.length - 1].content += evt.text;
          renderChatMessages();
        }
        if (result.status !== "running" && !result.has_more) {
          if (result.status !== "completed") toast(result.error ?? `Generation ${result.status}`);
          else if (proposalMode) {
            const review = await riishe("creation.propose", {request_id: activeChatId});
            if (review.status === "review_required" && review.draft) {
              proposedDraft = review.draft;
              renderCreationReview();
            } else toast(review.error ?? "No valid identity proposal. Continue the conversation and try again.");
          }
          break;
        }
        await new Promise((resolve) => window.setTimeout(resolve, 250));
      }
    } catch (error) { toast(`RIISHE unavailable: ${String(error)}`); }
    finally {
      if (activeChatId) {
        try { await riishe("chat.close", {request_id: activeChatId}); } catch { /* worker may have exited */ }
        activeChatId = "";
      }
      if (send) send.disabled = false;
    }
  });
}

function libraryPageMarkup(): string {
  return `<div class="page-intro"><div class="eyebrow">YOUR COLLECTION</div><h1>The <em>library.</em></h1><p class="lead">Companion identities and portable packages stay on this device.</p></div><div class="library-card"><div class="library-icon">▤</div><div><h2>Companion identity packages</h2><p>${companions.length} saved identity record(s). A package backup contains companion profiles and their appearance notes.</p></div><button class="secondary-button" data-action="backup">Create backup</button></div><div class="library-footnote">Artwork, animation and audio assets will appear here as real local generation and import pipelines are connected.</div>`;
}

function settingsPageMarkup(): string {
  return `<div class="page-intro"><div class="eyebrow">YOUR SPACE, YOUR RULES</div><h1>Settings & <em>privacy.</em></h1><p class="lead">Your companion identity database lives in your local application data folder.</p></div><div class="settings-grid"><article class="settings-card"><div class="card-kicker">LOCAL STORAGE</div><h2>On this device</h2><dl><dt>App version</dt><dd>${escapeHtml(localStatus?.appVersion ?? "—")}</dd><dt>Database</dt><dd>${escapeHtml(localStatus?.databaseFile ?? "—")}</dd><dt>Local data folder</dt><dd>${escapeHtml(localStatus?.dataDirectory ?? "—")}</dd><dt>Saved companions</dt><dd>${localStatus?.companionCount ?? companions.length}</dd></dl></article><article class="settings-card"><div class="card-kicker">PRIVACY</div><h2>Private by default</h2><p>There is no account requirement and this desktop shell does not start a network listener. Local AI components are connected through a separate integration boundary.</p><span class="status-line"><span class="privacy-dot"></span> Local application data</span></article><article class="settings-card"><div class="card-kicker">BACKUPS</div><h2>Keep a copy</h2><p>Export a portable JSON package of your companion identities.</p><button class="secondary-button" data-action="backup">Create companion backup</button></article></div>`;
}

function bindShellEvents(): void {
  appRoot?.querySelectorAll<HTMLElement>("[data-page]").forEach((element) => {
    element.addEventListener("click", () => {
      const page = element.dataset.page as Page | undefined;
      if (page) navigate(page);
    });
  });
  appRoot?.querySelectorAll<HTMLElement>("[data-go]").forEach((element) => {
    element.addEventListener("click", () => navigate(element.dataset.go as Page));
  });
  appRoot?.querySelector<HTMLElement>("[data-action='open-companion']")?.addEventListener("click", openCompanion);
  appRoot?.querySelectorAll<HTMLButtonElement>("[data-activate]").forEach((button) => {
    button.addEventListener("click", async () => {
      const id = button.dataset.activate;
      if (!id) return;
      try {
        if (isDesktop) await invoke("set_active_companion", { id });
        else companions = companions.map((item) => ({ ...item, isActive: item.id === id }));
        if (!isDesktop) localStorage.setItem("bean-lyf-companions", JSON.stringify(companions));
        await refreshData();
        renderShell();
        toast("Active companion updated.");
      } catch (error) {
        toast(`Could not update companion: ${String(error)}`);
      }
    });
  });
  appRoot?.querySelectorAll<HTMLElement>("[data-action='backup']").forEach((button) => {
    button.addEventListener("click", async () => {
      try {
        if (isDesktop) {
          const path = await invoke<string>("create_companion_backup");
          toast(`Backup saved: ${path}`);
        } else {
          const json = JSON.stringify({ format: "bean-lyf-companions", version: 1, companions }, null, 2);
          const url = URL.createObjectURL(new Blob([json], { type: "application/json" }));
          const link = document.createElement("a");
          link.href = url;
          link.download = "bean-lyf-companions.json";
          link.click();
          URL.revokeObjectURL(url);
          toast("Companion backup downloaded.");
        }
      } catch (error) {
        toast(`Backup failed: ${String(error)}`);
      }
    });
  });
  bindCreateForm();
  bindChat();
  bindArtworkReview();
}

function bindArtworkReview(): void {
  void renderApprovedPortraits();
  appRoot?.querySelectorAll<HTMLButtonElement>("[data-review]").forEach((button) => {
    button.addEventListener("click", () => {
      reviewCompanionId = button.dataset.review ?? "";
      void showArtworkReview();
    });
  });
  if (currentPage === "companions") void showArtworkReview();
}

async function renderApprovedPortraits(): Promise<void> {
  if (!isDesktop) return;
  appRoot?.querySelectorAll<HTMLElement>("[data-portrait]").forEach((host) => {
    const companionId = host.dataset.portrait;
    if (!companionId) return;
    void invoke<ArtworkPreview | null>("portrait_preview", {companionId}).then((portrait) => {
      if (!portrait || !host.isConnected || host.dataset.portrait !== companionId) return;
      const img = document.createElement("img");
      img.className = "approved-portrait";
      img.alt = `Approved portrait of ${companions.find((c) => c.id === companionId)?.name ?? "companion"}`;
      img.src = portrait.dataUri;
      host.replaceChildren(img);
    }).catch(() => { /* Missing or invalid asset: retain starter avatar, never show unsafe bytes. */ });
  });
}

async function showArtworkReview(): Promise<void> {
  const panel = appRoot?.querySelector<HTMLElement>("#artwork-review");
  if (!panel) return;
  const companion = companions.find((item) => item.id === reviewCompanionId);
  const token = ++reviewRequest;
  panel.replaceChildren();
  if (!companion) {
    panel.textContent = "Choose a companion to review its artwork. No artwork is generated by this screen.";
    return;
  }
  const title = document.createElement("h2");
  title.textContent = `Artwork for ${companion.name}`;
  panel.append(title);
  if (!isDesktop) { panel.append("Artwork review is available in the installed desktop app."); return; }
  const status = document.createElement("p");
  status.textContent = "Checking stored artwork…";
  panel.append(status);
  try {
    const state = await invoke<ArtworkState>("artwork_state", {companionId: companion.id});
    if (token !== reviewRequest || !panel.isConnected) return;
    status.textContent = state.pending.length
      ? "Choose a stored proposal to inspect. Your current portrait stays unchanged until you approve."
      : "No pending artwork for this companion. Your portrait will not change without an explicit approval.";
    if (state.currentAssetId) {
      const current = document.createElement("p");
      current.textContent = "An approved portrait is currently in use. It will remain until you explicitly approve a replacement.";
      panel.append(current);
    }
    for (const item of state.pending) {
      const select = document.createElement("button");
      select.type = "button"; select.className = "secondary-button";
      select.textContent = "Open pending artwork preview";
      select.setAttribute("aria-label", `Open artwork proposal for ${companion.name}`);
      select.addEventListener("click", async () => {
        const slot = panel.querySelector<HTMLElement>("#artwork-preview");
        if (!slot) return;
        slot.replaceChildren(); slot.textContent = "Validating image…";
        try {
          const preview = await invoke<ArtworkPreview>("artwork_preview", {companionId: companion.id, assetId: item.assetId});
          if (token !== reviewRequest || !panel.isConnected) return;
          slot.replaceChildren();
          const image = document.createElement("img");
          image.src = preview.dataUri; image.alt = `Stored artwork proposal for ${companion.name}`;
          image.className = "artwork-full-preview";
          const caption = document.createElement("p");
          const when = Number.isFinite(preview.generatedUnix) && preview.generatedUnix > 0
            ? new Date(preview.generatedUnix * 1000).toLocaleString() : "Date unavailable";
          caption.textContent = `For ${companion.name} · ${preview.width} × ${preview.height} · Recorded ${when} · Visual brief: ${preview.prompt}`;
          slot.append(image, caption);
          const actions = document.createElement("div"); actions.className = "chat-actions";
          const approve = document.createElement("button"); approve.className = "primary-button";
          approve.type = "button"; approve.textContent = "Approve as portrait";
          const reject = document.createElement("button"); reject.className = "secondary-button";
          reject.type = "button"; reject.textContent = "Reject artwork";
          const decide = async (command: "approve_artwork" | "reject_artwork") => {
            approve.disabled = true; reject.disabled = true;
            try {
              await invoke(command, {companionId: companion.id, assetId: item.assetId, expectedRevision: state.revision});
              toast(command === "approve_artwork" ? "Portrait approved and saved." : "Artwork rejected; portrait unchanged.");
              await refreshData(); renderShell();
            } catch (error) {
              toast(`Artwork decision failed: ${String(error)}`);
              approve.disabled = false; reject.disabled = false;
            }
          };
          approve.addEventListener("click", () => void decide("approve_artwork"));
          reject.addEventListener("click", () => void decide("reject_artwork"));
          actions.append(approve, reject); slot.append(actions);
        } catch (error) { slot.textContent = `Artwork cannot be previewed: ${String(error)}`; }
      });
      panel.append(select);
    }
    const slot = document.createElement("div"); slot.id = "artwork-preview";
    panel.append(slot);
    if (state.canRollback) {
      const restore = document.createElement("button"); restore.type = "button";
      restore.className = "secondary-button"; restore.textContent = "Restore previous portrait";
      restore.addEventListener("click", async () => {
        restore.disabled = true;
        try {
          await invoke("restore_previous_portrait", {companionId: companion.id, expectedRevision: state.revision});
          toast("Previous portrait restored."); await refreshData(); renderShell();
        } catch (error) { toast(`Could not restore portrait: ${String(error)}`); restore.disabled = false; }
      });
      panel.append(restore);
    }
  } catch (error) { status.textContent = `Artwork is unavailable: ${String(error)}`; }
}

function bindCreateForm(): void {
  appRoot?.querySelector<HTMLElement>("#create-with-riishe")?.addEventListener("click", () => {
    if (activeChatId) { toast("Stop the current generation first."); return; }
    creationMode = true; proposedDraft = null; conversationId = crypto.randomUUID(); chatMessages = [];
    navigate("riishe");
  });
  const form = appRoot?.querySelector<HTMLFormElement>("#create-form");
  if (!form) return;
  const nameInput = form.elements.namedItem("name") as HTMLInputElement;
  const previewName = appRoot?.querySelector<HTMLElement>("#preview-name");
  nameInput.addEventListener("input", () => {
    if (previewName) previewName.textContent = nameInput.value.trim() || "Your new friend";
  });
  form.querySelectorAll<HTMLInputElement>("input[name='accent']").forEach((input) => {
    input.addEventListener("change", () => {
      form.querySelectorAll(".colour-choice").forEach((choice) => choice.classList.remove("selected"));
      input.closest(".colour-choice")?.classList.add("selected");
      const stage = appRoot?.querySelector<HTMLElement>("#creation-avatar");
      if (stage) stage.innerHTML = avatarMarkup(input.value, "hero");
    });
  });
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const values = new FormData(form);
    const draft: CompanionDraft = {
      name: String(values.get("name") ?? ""),
      appearance: String(values.get("appearance") ?? ""),
      personality: String(values.get("personality") ?? ""),
      purpose: String(values.get("purpose") ?? ""),
      accent: String(values.get("accent") ?? "#c99b52"),
    };
    const submit = form.querySelector<HTMLButtonElement>("button[type='submit']");
    if (submit) submit.disabled = true;
    try {
      if (isDesktop) {
        await invoke<Companion>("save_companion", { draft });
      } else {
        const now = new Date().toISOString();
        const next: Companion = { ...draft, id: crypto.randomUUID(), isActive: companions.length === 0, createdAt: now, updatedAt: now, resting: false, interactionCount: 0, lastInteractedAt: null };
        companions = [next, ...companions.map((item) => ({ ...item, isActive: false }))];
        localStorage.setItem("bean-lyf-companions", JSON.stringify(companions));
      }
      await refreshData();
      currentPage = "companions";
      renderShell();
      toast("Companion identity saved on this device.");
    } catch (error) {
      toast(`Could not save companion: ${String(error)}`);
      if (submit) submit.disabled = false;
    }
  });
}

async function openCompanion(): Promise<void> {
  if (!isDesktop) {
    toast("The floating desktop window is available in the installed app.");
    return;
  }
  try {
    await invoke("open_companion_window");
    toast("Your companion is on the desktop.");
  } catch (error) {
    toast(`Could not open companion: ${String(error)}`);
  }
}

function navigate(page: Page): void {
  currentPage = page;
  renderShell();
  if (page === "collection") void loadFreeCollection();
}

function renderShell(): void {
  if (!appRoot) return;
  appRoot.innerHTML = shellMarkup();
  bindShellEvents();
  if (currentPage === "collection") bindFreeCollection();
}

function companionWindowMarkup(active: Companion | undefined): string {
  if (!active) return `<div class="companion-window empty-companion"><div class="companion-window-top"><span>BEAN LYF</span><button data-close aria-label="Close">×</button></div><div class="empty-symbol">✳</div><h2>Your companion is waiting.</h2><button class="companion-pill" data-open-main>Create a companion</button></div>`;
  return `<div class="companion-window" data-companion-id="${escapeHtml(active.id)}" data-name="${escapeHtml(active.name)}" data-personality="${escapeHtml(active.personality)}" data-resting="${active.resting ? "true" : "false"}" data-interaction-count="${active.interactionCount}" style="--creature-accent:${safeAccent(active.accent)}"><div class="companion-window-top" data-tauri-drag-region><span data-tauri-drag-region>BEAN <b>LYF</b> · drag here</span><div class="window-controls"><details class="companion-menu"><summary aria-label="Companion controls">⋯</summary><div class="companion-menu-items"><button data-open-section="riishe">Chat</button><button data-open-section="settings">Settings</button><button data-top-toggle aria-pressed="${localStatus?.companionAlwaysOnTop !== false}">Stay on top: ${localStatus?.companionAlwaysOnTop !== false ? "On" : "Off"}</button><button data-close>Hide companion</button></div></details><button data-open-main title="Open BEAN LYF">↗</button><button data-close title="Close companion">×</button></div></div><div class="companion-bubble" id="companion-bubble">RIISHE replies will appear here after a completed chat turn.</div><button class="floating-creature-button" id="floating-creature" data-portrait="${escapeHtml(active.id)}" aria-label="Pet ${escapeHtml(active.name)}">${avatarMarkup(active.accent, "floating", active.id, active.name)}</button><div class="companion-window-name">${escapeHtml(active.name)}</div><div class="companion-window-caption">${escapeHtml(active.personality)}</div><div class="companion-window-actions"><button class="companion-pill" data-pet>♡ Say hello</button><button class="companion-icon-button" data-open-main title="Open BEAN LYF">✧</button></div></div>`;
}

async function renderCompanionWindow(): Promise<void> {
  await refreshData();
  await loadFreeCollection();
  const active = activeCompanion();
  if (!appRoot) return;
  appRoot.innerHTML = companionWindowMarkup(active);
  void renderApprovedPortraits();
  appRoot.querySelectorAll<HTMLElement>("[data-close]").forEach((button) => {
    button.addEventListener("click", async () => {
      if (isDesktop) await invoke("close_companion_window");
    });
  });
  appRoot.querySelectorAll<HTMLElement>("[data-open-main]").forEach((button) => {
    button.addEventListener("click", async () => {
      if (isDesktop) await invoke("open_main_window");
    });
  });
  appRoot.querySelectorAll<HTMLButtonElement>("[data-open-section]").forEach((button) => {
    button.addEventListener("click", () => {
      if (isDesktop) void invoke("open_main_window", { page: button.dataset.openSection });
    });
  });
  appRoot.querySelector<HTMLButtonElement>("[data-top-toggle]")?.addEventListener("click", async (event) => {
    const button = event.currentTarget as HTMLButtonElement;
    const enabled = button.getAttribute("aria-pressed") !== "true";
    if (!isDesktop) return;
    try {
      await invoke("set_companion_always_on_top", { enabled });
      button.setAttribute("aria-pressed", String(enabled));
      button.textContent = `Stay on top: ${enabled ? "On" : "Off"}`;
    } catch (error) { toast(`Couldn't save companion window setting: ${String(error)}`); }
  });
  if (active) {
    document.title = `${active.name} · BEAN LYF`;
  }
}

async function start(): Promise<void> {
  if (companionSurface) {
    await renderCompanionWindow();
    return;
  }
  try {
    await refreshData();
    await loadFreeCollection();
  } catch (error) {
    toast(`Local data could not be loaded: ${String(error)}`);
  }
  renderShell();
}

window.addEventListener("bean-open-riishe", () => { if (!companionSurface) navigate("riishe"); });
window.addEventListener("bean-open-settings", () => { if (!companionSurface) navigate("settings"); });
void start();
