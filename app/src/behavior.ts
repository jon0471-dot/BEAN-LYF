export type PetTrait =
  | "curious" | "playful" | "gentle" | "shy" | "bold"
  | "affectionate" | "silly" | "calm" | "energetic" | "sleepy" | "balanced";

export interface PersonalityProfile {
  primaryTrait: PetTrait;
  traits: PetTrait[];
}

export interface PetBehaviour {
  animation: string;
  message: string;
}

const TRAIT_RULES: Array<{ trait: PetTrait; words: string[] }> = [
  { trait: "curious", words: ["curious", "inquisitive", "explorer", "adventurous", "observant", "nosy"] },
  { trait: "playful", words: ["playful", "play", "fun", "bouncy", "cheerful", "mischievous"] },
  { trait: "gentle", words: ["gentle", "kind", "soft", "patient", "tender", "peaceful"] },
  { trait: "shy", words: ["shy", "timid", "reserved", "bashful", "cautious"] },
  { trait: "bold", words: ["bold", "brave", "confident", "fearless", "adventurous"] },
  { trait: "affectionate", words: ["affectionate", "loving", "cuddly", "friendly", "clingy", "sweet"] },
  { trait: "silly", words: ["silly", "goofy", "funny", "clumsy", "dramatic", "wacky"] },
  { trait: "calm", words: ["calm", "quiet", "relaxed", "serene", "chill", "laid-back"] },
  { trait: "energetic", words: ["energetic", "active", "hyper", "excited", "lively", "sporty"] },
  { trait: "sleepy", words: ["sleepy", "lazy", "drowsy", "dreamy", "nap", "slow"] },
];

const BEHAVIOURS: Record<PetTrait, PetBehaviour[]> = {
  curious: [
    { animation: "peek", message: "What's happening over there?" },
    { animation: "tilt", message: "Hmm… tell me more." },
    { animation: "investigate", message: "Just having a little look around." },
  ],
  playful: [
    { animation: "bounce", message: "Boing! Play with me!" },
    { animation: "wiggle", message: "I have happy wiggles!" },
    { animation: "dance", message: "Tiny dance break!" },
  ],
  gentle: [
    { animation: "soft-bob", message: "I'm happy just being here with you." },
    { animation: "slow-blink", message: "A little peaceful moment." },
    { animation: "nuzzle", message: "Sending you a gentle hello." },
  ],
  shy: [
    { animation: "peek", message: "Oh… hi. I was just looking." },
    { animation: "glance", message: "Is it okay if I come closer?" },
    { animation: "hide", message: "Hehe… you found me." },
  ],
  bold: [
    { animation: "proud", message: "Ready for anything!" },
    { animation: "stretch", message: "Standing tall today!" },
    { animation: "cheer", message: "We can do this!" },
  ],
  affectionate: [
    { animation: "heart", message: "You are my favourite human." },
    { animation: "nuzzle", message: "Can I have a little cuddle?" },
    { animation: "wave", message: "A big hello, just for you!" },
  ],
  silly: [
    { animation: "silly", message: "I meant to do that." },
    { animation: "laugh", message: "Hehehe! I made myself laugh." },
    { animation: "tumble", message: "Oops. Totally graceful." },
  ],
  calm: [
    { animation: "breathe", message: "Let's take it easy." },
    { animation: "slow-blink", message: "No rush. I'm right here." },
    { animation: "float", message: "A quiet little moment." },
  ],
  energetic: [
    { animation: "hop", message: "Let's go, let's go!" },
    { animation: "spin", message: "Wheeeee!" },
    { animation: "dance", message: "I have so much energy!" },
  ],
  sleepy: [
    { animation: "yawn", message: "Just one tiny yawn…" },
    { animation: "doze", message: "Five more minutes…" },
    { animation: "stretch", message: "Mmm… waking up slowly." },
  ],
  balanced: [
    { animation: "soft-bob", message: "Just hanging out with you." },
    { animation: "blink", message: "Hello there!" },
    { animation: "look", message: "What's next?" },
  ],
};

export function analyzePersonality(description: string): PersonalityProfile {
  if (typeof description !== "string") {
    throw new TypeError("personality description must be text");
  }
  const normalized = description.toLocaleLowerCase();
  const matched = TRAIT_RULES
    .map(({ trait, words }) => ({
      trait,
      score: words.reduce((total, word) => total + (new RegExp(`\\b${word}\\b`, "i").test(normalized) ? 1 : 0), 0),
    }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || a.trait.localeCompare(b.trait));
  if (!matched.length) return { primaryTrait: "balanced", traits: ["balanced"] };
  return {
    primaryTrait: matched[0].trait,
    traits: matched.map((entry) => entry.trait),
  };
}

/** A seeded selector makes behaviour tests repeatable while still allowing varied idle actions. */
export function chooseBehaviour(description: string, seed = 0): PetBehaviour {
  if (!Number.isSafeInteger(seed)) {
    throw new TypeError("behaviour seed must be a safe integer");
  }
  const profile = analyzePersonality(description);
  const safeSeed = Math.abs(seed);
  const trait = profile.traits[safeSeed % profile.traits.length] ?? profile.primaryTrait;
  const choices = BEHAVIOURS[trait];
  const actionIndex = Math.floor(safeSeed / profile.traits.length) % choices.length;
  return choices[actionIndex];
}
