export type StarterCharacterCategory = "human" | "anime";

export interface StarterCharacter {
  id: string;
  name: string;
  category: StarterCharacterCategory;
  imagePath: string;
  animationSet: readonly string[];
  assetStatus: "awaiting-artwork";
}

/**
 * Collection 001 defines the first twenty original starter characters.
 * Artwork paths are reserved; the PNG files must be supplied and validated
 * before these entries are exposed as adoptable characters in the collection UI.
 */
const SHARED_ANIMATIONS = [
  "idle", "blink", "look-around", "walk", "run", "jump", "sit",
  "sleep", "wake", "wave", "laugh", "cry", "surprise", "dance",
  "pet-reaction", "celebrate", "stretch", "fall-and-recover",
] as const;

function character(
  id: string,
  name: string,
  category: StarterCharacterCategory,
  signature: string[],
): StarterCharacter {
  return {
    id,
    name,
    category,
    imagePath: `/creatures/collection-001/${category === "human" ? "humans" : "anime"}/${id}.png`,
    animationSet: [...SHARED_ANIMATIONS, ...signature],
    assetStatus: "awaiting-artwork",
  };
}

export const COLLECTION_001_CHARACTERS: readonly StarterCharacter[] = [
  character("arin", "Arin", "human", ["thoughtful-nod", "curious-lean"]),
  character("theo", "Theo", "human", ["sleepy-stretch", "goofy-shrug"]),
  character("amara", "Amara", "human", ["warm-wave", "gentle-laugh"]),
  character("marco", "Marco", "human", ["chef-flip", "proud-pose"]),
  character("daniel", "Daniel", "human", ["meeting-nod", "desk-stretch"]),
  character("leo", "Leo", "human", ["hero-pose", "playful-flex"]),
  character("elias", "Elias", "human", ["wobbly-step", "surprised-recover"]),
  character("maya", "Maya", "human", ["disco-groove", "spin-and-pose"]),
  character("oliver", "Oliver", "human", ["magnify-look", "detective-think"]),
  character("ravi", "Ravi", "human", ["excited-point", "friendly-wave"]),
  character("ren", "Ren", "anime", ["dramatic-eye", "quick-dash"]),
  character("aiko", "Aiko", "anime", ["soft-smile", "shy-peek"]),
  character("haru", "Haru", "anime", ["sword-ready-pose", "victory-sheath"]),
  character("yuna", "Yuna", "anime", ["sparkle-reaction", "magic-pose"]),
  character("kai", "Kai", "anime", ["cool-glance", "wind-swept-idle"]),
  character("akira", "Akira", "anime", ["chaotic-spin", "comic-surprise"]),
  character("sora", "Sora", "anime", ["star-gaze", "floating-hop"]),
  character("hana", "Hana", "anime", ["leaf-dance", "gentle-bow"]),
  character("kenji", "Kenji", "anime", ["sneaky-tip-toe", "mischief-grin"]),
  character("hikari", "Hikari", "anime", ["sunny-wave", "radiant-cheer"]),
];

export function getStarterCharacter(id: string): StarterCharacter | undefined {
  return COLLECTION_001_CHARACTERS.find((item) => item.id === id);
}
