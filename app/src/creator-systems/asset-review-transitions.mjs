const NEXT={draft:["pending_review","rejected"],pending_review:["approved","rejected","draft"],approved:["archived"],rejected:["draft","archived"],archived:[]};
export function transitionAssetReview(current,next,{hasVerifiedBytes=false,hasConsent=true}={}) {
  if(!Object.hasOwn(NEXT,current)||!Object.hasOwn(NEXT,next)) throw new Error("asset review state is unsupported");
  if(!NEXT[current].includes(next)) throw new Error("asset review transition is not allowed");
  if(next==="approved"&&!hasVerifiedBytes) throw new Error("asset bytes must be verified before approval");
  if(next==="approved"&&!hasConsent) throw new Error("required asset consent is missing");
  return {from:current,to:next};
}
export function canDeleteReviewedAsset(state) {
  if(!Object.hasOwn(NEXT,state)) throw new Error("asset review state is unsupported");
  return state!=="approved";
}
