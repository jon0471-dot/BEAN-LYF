export function validateRoutine(routine) {
  return !!routine && typeof routine==="object" && !Array.isArray(routine)
    && Number.isInteger(routine.wakeHour)&&routine.wakeHour>=0&&routine.wakeHour<24
    && Number.isInteger(routine.sleepHour)&&routine.sleepHour>=0&&routine.sleepHour<24
    && routine.wakeHour!==routine.sleepHour
    && Number.isInteger(routine.playMinutes)&&routine.playMinutes>=5&&routine.playMinutes<=90;
}
function validScheduleHours(routine) {
  return !!routine && typeof routine==="object" && !Array.isArray(routine)
    && Number.isInteger(routine.wakeHour)&&routine.wakeHour>=0&&routine.wakeHour<24
    && Number.isInteger(routine.sleepHour)&&routine.sleepHour>=0&&routine.sleepHour<24
    && routine.wakeHour!==routine.sleepHour
    && (routine.playMinutes===undefined||(Number.isInteger(routine.playMinutes)&&routine.playMinutes>=5&&routine.playMinutes<=90));
}
export function planRoutine(routine,date=new Date()) {
  if(!validScheduleHours(routine))throw new TypeError("invalid routine");
  if(!(date instanceof Date)||!Number.isFinite(date.getTime()))throw new TypeError("invalid date");
  const hour=date.getHours();
  const awake=routine.wakeHour<routine.sleepHour?hour>=routine.wakeHour&&hour<routine.sleepHour:hour>=routine.wakeHour||hour<routine.sleepHour;
  const elapsed=(hour+24-routine.wakeHour)%24;
  const phase=!awake?"rest":elapsed<2?"greeting":elapsed<6?"active-play":"quiet-play";
  return Object.freeze({awake,phase,nextTransitionHour:awake?routine.sleepHour:routine.wakeHour});
}
