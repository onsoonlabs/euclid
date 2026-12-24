import { carrier, teamPlayers, distance, isOffside } from './state.js';
export const isReceiver = (s,p,q) => q.id!==p.id&&q.role!=='GK'&&!isOffside(s,p,q);
export const isOppositeSide = (p,q) => q.position.z*p.position.z<0;
export const isSwitchTarget = (p,q) => isOppositeSide(p,q)&&Math.abs(q.position.z-p.position.z)>=20;
export function passingOptions(s,rules,longPass=false) {
  const p=carrier(s); if(!p) return [];
  return teamPlayers(s,p.team).filter(q=>distance(p.position,q.position)<(longPass?70:q.role==='FB'?rules.supportReach:rules.passReach)&&isReceiver(s,p,q));
}
