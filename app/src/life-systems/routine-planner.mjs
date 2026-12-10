export function planRoutine(routine, date=new Date()) {
 if(!routine||![routine.wakeHour,routine.sleepHour].every(Number.isInteger)||routine.wakeHour<0||routine.wakeHour>23||routine.sleepHour<0||routine.sleepHour>23||routine.wakeHour===routine.sleepHour) throw new TypeError("invalid routine");
 if(!(date instanceof Date)||!Number.isFinite(date.getTime())) throw new TypeError("invalid date");
 const hour=date.getHours(), awake=routine.wakeHour<routine.sleepHour?hour>=routine.wakeHour&&hour<routine.sleepHour:hour>=routine.wakeHour||hour<routine.sleepHour;
 const phase=!awake?"rest":(hour+24-routine.wakeHour)%24<2?"greeting":(hour+24-routine.wakeHour)%24<6?"active-play":"quiet-play";
 return Object.freeze({awake,phase,nextTransitionHour:awake?routine.sleepHour:routine.wakeHour});
}
export function validateRoutine(r) { return !!r&&Number.isInteger(r.wakeHour)&&r.wakeHour>=0&&r.wakeHour<24&&Number.isInteger(r.sleepHour)&&r.sleepHour>=0&&r.sleepHour<24&&r.wakeHour!==r.sleepHour&&Number.isInteger(r.playMinutes)&&r.playMinutes>=5&&r.playMinutes<=90; }
