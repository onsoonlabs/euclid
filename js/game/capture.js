import { tick } from './match.js';

export function seekCapture(state,requested,maxTicks=300000){
  const valid=Number.isFinite(requested) && requested>=0;
  for(let i=0;valid && i<maxTicks && state.clockSeconds<requested && state.phase!=='FULLTIME';i++){
    if(state.phase==='HALFTIME') state.resumeRequested=true;
    tick(state);
  }
  const reachedEnd=state.phase==='FULLTIME', clock=state.clockSeconds;
  const result={ready:valid && (clock>=requested || reachedEnd),clock,requested,seed:state.seed,reachedEnd,ticks:state.tickCount};
  if(!valid) result.error='pauseAt must be a finite non-negative number';
  else if(!result.ready) result.error='Capture tick limit reached: '+maxTicks;
  return result;
}
