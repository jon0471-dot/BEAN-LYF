export function splitSharedPlayReward(total,participants) {
  if(!Number.isSafeInteger(total)||total<0||total>1000000) throw new Error("shared reward total is invalid");
  if(!Array.isArray(participants)||participants.length<1||participants.length>12) throw new Error("shared play participants are invalid");
  const ids=new Set();let weightTotal=0;
  for(const p of participants) {
    if(!p||typeof p.id!=="string"||!/^[a-zA-Z0-9._-]{1,128}$/.test(p.id)||ids.has(p.id)||!Number.isSafeInteger(p.weight)||p.weight<1||p.weight>1000) throw new Error("shared play participant is invalid");
    ids.add(p.id);weightTotal+=p.weight;
  }
  const shares=participants.map(p=>{const exact=total*p.weight/weightTotal,base=Math.floor(exact);return {id:p.id,amount:base,remainder:exact-base};});
  let remaining=total-shares.reduce((sum,p)=>sum+p.amount,0);
  const order=[...shares].sort((a,b)=>b.remainder-a.remainder||a.id.localeCompare(b.id));
  for(let i=0;i<remaining;i++) order[i].amount++;
  return shares.map(({id,amount})=>({id,amount}));
}
