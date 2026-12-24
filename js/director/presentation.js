import { distance, visual } from './state.js';
import { CARDS } from './cards.js';
import { passGap,CONTEST_REACH } from './passing.js';
export const isShotResult=kind=>['GOAL','SAVE','MISS'].includes(kind);
export const isPassCut=kind=>['PASS','CROSS','AERIAL_PASS','INTERCEPT'].includes(kind);
const name=p=>p?`${p.team==='A'?'청해':'홍림'} ${p.number}번`:'';
export function presentationAction(r) {
  const last=r.beats.filter(b=>b.kind!=='TACTIC').at(-1)??r.beats[0];
  if(!Array.isArray(last.eventIds))return null;
  const linked=r.events.filter(e=>last.eventIds.includes(e.id)),loose=linked.some(e=>e.type==='PASS_LOOSE');
  const pass=linked.find(e=>e.type==='PASS');
  let action=last;
  if(loose&&last.actorIds.length===2) {
    // Older saves labelled every loose pass AERIAL_PASS and omitted the defender.
    if(!pass||!Array.isArray(r.contests))return null;
    const contest=r.contests.findLast(c=>c?.actorId===pass.actorId&&c?.kind===pass.mode);
    if(!contest||!last.from.players.some(p=>p.id===contest.defenderId))return null;
    action={...last,kind:pass.mode,flight:pass.mode!=='PASS',actorIds:[...last.actorIds,contest.defenderId]};
  }
  return {last,action,pass,advance:linked.some(e=>e.type==='ADVANCE')};
}
// A presentation montage reads an already committed record; it never resolves an action.
export function presentationCuts(r) {
  const {last,action,pass:sent,advance}=presentationAction(r);
  const first=r.beats[0]===last?action:r.beats[0];
  const changes=r.appliedChanges.filter(c=>c.team==='A'&&distance(c.from,c.to)>.01);
  const moving=changes.map(c=>c.playerId),players=first.from.players;
  const changed=changes.map(c=>`${name(players.find(p=>p.id===c.playerId))} ${c.reason}`).join(' · ');
  const directive=r.committedCommand.id==='hold'?'지시 없음, 그대로 간다':`${CARDS[r.committedCommand.id].name}! ${changed||'움직인 선수 없음'}`;
  const attacking=action.from.possessionTeam,attacker=action.from.ball.ownerId??action.actorIds.find(id=>players.find(p=>p.id===id)?.team===attacking);
  const defender=action.actorIds.find(id=>players.find(p=>p.id===id)?.team!==attacking);
  const attackName=name(players.find(p=>p.id===attacker)),defendName=name(players.find(p=>p.id===defender));
  const shot=isShotResult(action.kind),pass=isPassCut(action.kind);
  const opposing=attacking==='A'?defender:attacker,ours=attacking==='A'?attacker:defender;
  // Everything up to the ball cut must look the same whatever the outcome, so read the start positions only.
  const at=id=>action.from.players.find(p=>p.id===id),passer=at(attacker),receiver=at(action.actorIds[1]),marker=at(defender);
  const airborne=!!sent&&sent.mode!=='PASS',open=!!sent&&!!passer&&!!receiver&&!!marker&&passGap(marker,passer,receiver,airborne)>CONTEST_REACH;
  const call=id=>{
    if(advance)return id===attacker?`${attackName}, 앞으로 몰고 간다!`:`${defendName}, 떨어져 있다`;
    if(id===attacker)return `${attackName} ${shot?'슛!':pass?'패스!':'돌파!'}`;
    if(pass&&open)return `${defendName}, ${airborne?'낙하지점':'패스 길'}에서 떨어져 있다`;
    return `${defendName||'수비'} ${shot?'골문을 지킨다':pass?'패스 길을 막는다':'태클!'}`;
  };
  const actionText=shot?'골문으로!':pass?'공을 따라간다':advance?`${attackName}, 전진!`:`${attackName}, 경합!`;
  const received=r.events.find(e=>e.type==='RECEIVE'&&moving.includes(e.actorId));
  const possession=r.nextState.ball?.mode==='LOOSE'?' · 이동한 채 공은 아직 주인 없음':r.nextState.possessionTeam!=='A'?' · 이동한 채 홍림 소유':'';
  const effect=received?`이동한 ${name(players.find(p=>p.id===received.actorId))}에게 연결`:changed?`${changed}${possession}`:'추가 지시 이동 없음';
  const resultText=r.beats.filter(b=>b.kind!=='TACTIC').map(b=>b.text).join(' ')+` · ${effect}`;
  const still=b=>({...b,to:b.from});
  return [
    {...still(first),cut:'directive',duration:.6,text:directive,actorIds:[]},
    {...(r.beats.find(b=>b.kind==='TACTIC')??still(first)),cut:'movement',duration:.8,text:changed||'움직인 선수 없음',actorIds:moving},
    {...still(action),cut:'opponent',duration:.5,text:call(opposing),actorIds:opposing?[opposing]:[],attackingActor:opposing===attacker},
    {...still(action),cut:'ours',duration:.55,text:call(ours),actorIds:ours?[ours]:[],attackingActor:ours===attacker},
    {...action,to:{...action.to,score:action.from.score},cut:pass||shot?'ball':'face',duration:.45,text:actionText,actorIds:attacker?[attacker]:[]},
    {...action,from:action.to,to:action.to,cut:'result',duration:.6,text:resultText}
  ];
}
export function projectFrame({phase,flow,rules,remaining,resolution,state}) {
  const runningSeconds=flow?Math.min(rules.deltaMin/4,rules.halfSeconds*flow.snapshot.half-flow.snapshot.matchSeconds):0;
  if(phase==='FLOW') {const t=1-remaining/rules.durations.FLOW;return {from:flow.from,to:flow.to,t,kind:'FLOW',cut:t<.5?'run':'wide',displaySeconds:flow.snapshot.matchSeconds+runningSeconds*t,text:flow.observation.text,eventIds:[],actorIds:[flow.observation.carrierId]};}
  if(phase==='PRESENT') {
    const cuts=presentationCuts(resolution),elapsed=rules.durations.PRESENT-remaining;
    let start=0,index=0;for(;index<cuts.length-1;index++){if(elapsed<start+cuts[index].duration)break;start+=cuts[index].duration;}
    return {...cuts[index],t:Math.min(1,(elapsed-start)/cuts[index].duration),index,displaySeconds:flow.snapshot.matchSeconds+runningSeconds};
  }
  const frame=phase==='COMMAND'?flow.to:visual(state);
  const elapsed=rules.durations.COMMAND-remaining;
  return {from:frame,to:frame,t:1,kind:phase,cut:phase==='COMMAND'?['choose','face','wide'][Math.floor(elapsed/1.5)%3]:phase,displaySeconds:phase==='COMMAND'?flow.snapshot.matchSeconds+runningSeconds:frame.matchSeconds,text:phase==='COMMAND'?'카드를 누르면 바로 진행합니다.':phase==='ADVANCE'?presentationCuts(resolution).at(-1).text:'',eventIds:[],actorIds:phase==='COMMAND'?[flow.observation.carrierId,flow.observation.defenderId]:[]};
}
