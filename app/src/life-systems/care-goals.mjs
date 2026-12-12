const METRICS=["hunger","energy","fun","cleanliness"];
export function createCareGoal({id,metric,target,createdAt,deadline=null}) {
  if(typeof id!=="string"||!/^[a-zA-Z0-9._-]{1,80}$/.test(id)) throw new Error("goal id is invalid");
  if(!METRICS.includes(metric)) throw new Error("care goal metric is unsupported");
  if(!Number.isInteger(target)||target<0||target>100) throw new Error("care goal target is invalid");
  if(!Number.isFinite(Date.parse(createdAt))) throw new Error("care goal creation time is invalid");
  if(deadline!==null&&(!Number.isFinite(Date.parse(deadline))||Date.parse(deadline)<Date.parse(createdAt))) throw new Error("care goal deadline is invalid");
  return {id,metric,target,createdAt,deadline};
}
export function evaluateCareGoal(goal,snapshot) {
  if(!goal||!METRICS.includes(goal.metric)||!snapshot||typeof snapshot!=="object") throw new Error("care goal input is invalid");
  const value=snapshot[goal.metric];
  if(!Number.isFinite(value)||value<0||value>100) throw new Error("care snapshot value is invalid");
  return {goalId:goal.id,metric:goal.metric,target:goal.target,current:value,complete:value>=goal.target,progress:Math.min(100,Math.round(value/Math.max(1,goal.target)*100))};
}
