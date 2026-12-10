export function deriveMood(needs, previous="content") {
 const keys=["hunger","energy","fun","cleanliness"];
 if(!needs||keys.some(k=>!Number.isFinite(needs[k]))) throw new TypeError("complete needs required");
 const low=keys.filter(k=>needs[k]<20);
 const mood=needs.energy<20?"sleepy":needs.hunger<20?"hungry":needs.fun<20?"bored":needs.cleanliness<20?"messy":keys.every(k=>needs[k]>=75)?"joyful":"content";
 return Object.freeze({mood,reason:low.length?low[0]:"needs-balanced",changed:mood!==previous,priority:low.length?low.length:0});
}
export function moodCareHint(result) { const hints={sleepy:"Offer a quiet rest.",hungry:"Offer a meal.",bored:"Try a short play session.",messy:"Offer a grooming activity.",joyful:"Celebrate a happy moment.",content:"Spend a calm moment together."};return hints[result.mood]??hints.content; }
