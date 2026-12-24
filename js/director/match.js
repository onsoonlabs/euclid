import { copy, createState, startRestart, visual, hash, distance, direction } from './state.js';
import { CARDS, command, legal } from './cards.js';
import { prepareEncounter } from './scenario.js';
import { resolveEncounter } from './resolve.js';
const name=p=>p?`${p.team==='A'?'청해':'홍림'} ${p.number}번`:'';
// A presentation montage reads an already committed record; it never resolves an action.
export function presentationCuts(r) {
  const last=r.beats.filter(b=>b.kind!=='TACTIC').at(-1)??r.beats[0];
  const linked=r.events.filter(e=>last.eventIds.includes(e.id)),loose=linked.some(e=>e.type==='PASS_LOOSE');
  let action=last;
  if(loose&&last.actorIds.length===2) {
    // Older saves labelled every loose pass AERIAL_PASS and omitted the defender.
    const pass=linked.find(e=>e.type==='PASS'),contest=r.contests.findLast(c=>c.actorId===pass.actorId&&c.kind===pass.mode);
    action={...last,kind:pass.mode,flight:pass.mode!=='PASS',actorIds:[...last.actorIds,contest.defenderId]};
  }
  const first=r.beats[0]===last?action:r.beats[0];
  const changes=r.appliedChanges.filter(c=>c.team==='A'&&distance(c.from,c.to)>.01);
  const moving=changes.map(c=>c.playerId),players=first.from.players;
  const changed=changes.map(c=>`${name(players.find(p=>p.id===c.playerId))} ${c.reason}`).join(' · ');
  const directive=r.committedCommand.id==='hold'?'지시 없음, 그대로 간다':`${CARDS[r.committedCommand.id].name}! ${changed||'움직인 선수 없음'}`;
  const attacking=action.from.possessionTeam,attacker=action.from.ball.ownerId??action.actorIds.find(id=>players.find(p=>p.id===id)?.team===attacking);
  const defender=action.actorIds.find(id=>players.find(p=>p.id===id)?.team!==attacking);
  const attackName=name(players.find(p=>p.id===attacker)),defendName=name(players.find(p=>p.id===defender));
  const shot=['GOAL','SAVE','MISS'].includes(action.kind),pass=['PASS','CROSS','AERIAL_PASS','INTERCEPT'].includes(action.kind);
  const opposing=attacking==='A'?defender:attacker,ours=attacking==='A'?attacker:defender;
  const call=id=>id===attacker?`${attackName} ${shot?'슛!':pass?'패스!':'돌파!'}`:loose?`${defendName}, 패스 길에서 떨어져 있다`:`${defendName||'수비'} ${shot?'골문을 지킨다':pass?'패스 길을 막는다':'태클!'}`;
  const received=r.events.find(e=>e.type==='RECEIVE'&&moving.includes(e.actorId));
  const effect=received?`이동한 ${name(players.find(p=>p.id===received.actorId))}에게 연결`:changed?`${changed}${r.nextState.possessionTeam!=='A'?' · 이동한 채 홍림 소유':''}`:'추가 지시 이동 없음';
  const resultText=r.beats.filter(b=>b.kind!=='TACTIC').map(b=>b.text).join(' ')+` · ${effect}`;
  const still=b=>({...b,to:b.from});
  return [
    {...still(first),cut:'directive',duration:.6,text:directive,actorIds:[]},
    {...(r.beats.find(b=>b.kind==='TACTIC')??still(first)),cut:'movement',duration:.8,text:changed||'움직인 선수 없음',actorIds:moving},
    {...still(action),cut:'opponent',duration:.5,text:call(opposing),actorIds:opposing?[opposing]:[],attackingActor:opposing===attacker},
    {...still(action),cut:'ours',duration:.55,text:call(ours),actorIds:ours?[ours]:[],attackingActor:ours===attacker},
    {...action,to:{...action.to,score:action.from.score},cut:pass||shot?'ball':'face',duration:.45,text:shot?'골문으로!':pass?'공을 따라간다':`${attackName}, 경합!`,actorIds:attacker?[attacker]:[]},
    {...action,from:action.to,to:action.to,cut:'result',duration:.6,text:resultText}
  ];
}
const damagedRecord='저장된 경기 기록이 손상됐습니다. 이전 기록을 내보내거나 새 경기를 시작하세요.';
const point=p=>Number.isFinite(p?.x)&&Number.isFinite(p.z);
const team=id=>id==='A'||id==='B';
const validCard=c=>typeof c?.id==='string'&&Object.hasOwn(CARDS,c.id);
const validCommand=c=>validCard(c)&&['left','right'].includes(c.side);
const validInputs=log=>Array.isArray(log)&&log.every(e=>Number.isInteger(e?.encounterId)&&e.encounterId>0&&validCommand(e.command));
const validEvents=events=>Array.isArray(events)&&events.every(e=>typeof e?.type==='string');
function validFrame(s) {
  return point(s?.ball)&&Number.isFinite(s.ball.y)&&team(s.possessionTeam)&&[1,2].includes(s.half)&&Number.isFinite(s.matchSeconds)
    &&Number.isFinite(s.score?.A)&&Number.isFinite(s.score.B)&&Array.isArray(s.players)&&s.players.length===22
    &&s.players.every(p=>typeof p?.id==='string'&&p.id&&team(p.team)&&point(p.position))
    &&new Set(s.players.map(p=>p.id)).size===22&&s.players.filter(p=>p.team==='A').length===11;
}
function validState(s) {
  return validFrame(s)&&s.players.every(p=>point(p.home))&&Number.isInteger(s.encounterIndex)&&s.encounterIndex>=0
    &&Number.isFinite(s.rngStates?.contest)&&Number.isFinite(s.rngStates.opponent)&&validEvents(s.eventLog)&&Array.isArray(s.history)
    &&Array.isArray(s.tacticalExposure)&&s.tacticalExposure.every(e=>Array.isArray(e?.actorIds))
    &&(s.restart!=null?team(s.restart.team)&&point(s.restart.position):s.ball.mode==='LOOSE'||s.players.some(p=>p.id===s.ball.ownerId));
}
function validFlow(f,phase) {
  if(!validState(f?.snapshot)||typeof f.observation?.text!=='string'||!validCommand(f.opponentIntent))return false;
  if(['FLOW','COMMAND'].includes(phase)&&(!validFrame(f.to)||!validCard(f.advice)))return false;
  return phase!=='FLOW'||(validFrame(f.from)&&validEvents(f.events));
}
// The review reads only the last beat of each record. Playback needs both frames of every cut.
function validRecord(r) {
  return validCard(r?.committedCommand)&&Array.isArray(r.beats)&&Array.isArray(r.beats.at(-1)?.eventIds)
    &&Array.isArray(r.appliedChanges)&&r.appliedChanges.every(c=>team(c?.team));
}
function validResolution(r) {
  return validRecord(r)&&validEvents(r.events)&&team(r.nextState?.possessionTeam)
    &&r.appliedChanges.every(c=>point(c.from)&&point(c.to))
    &&r.beats.every(b=>Array.isArray(b?.actorIds)&&validFrame(b.from)&&validFrame(b.to));
}
function validSnapshot(x) {
  const active=['FLOW','COMMAND','PRESENT','ADVANCE'].includes(x.phase);
  return (active||['READY','HALFTIME','REVIEW'].includes(x.phase))&&Number.isFinite(x.remaining)
    &&(x.speed===undefined||Number.isFinite(x.speed)&&x.speed>0)&&validState(x.state)&&validCommand(x.pending)
    &&Array.isArray(x.records)&&x.records.every(validRecord)&&validInputs(x.inputLog)&&(x.replayInputs==null||validInputs(x.replayInputs))
    &&[x.commandEvents,x.seenCommands,x.resolvedIds].every(Array.isArray)&&!x.resolvedIds.includes(x.state.encounterIndex+1)
    &&((!active&&x.flow==null)||validFlow(x.flow,x.phase))
    &&(x.halftimeFlow==null||validFlow(x.halftimeFlow,'FLOW')&&validState(x.halftimeFlow.initialState))
    &&(!['PRESENT','ADVANCE'].includes(x.phase)||validResolution(x.resolution));
}
export class DirectorMatch {
  constructor(rules,seed=42,profile='wing') {
    this.rules=copy(rules); this.state=createState(seed,rules,profile);this.phase='READY';this.remaining=rules.durations.READY;
    this.view={side:'left',slice:false};
    this.pending=command();this.records=[];this.inputLog=[];this.replayInputs=null;this.commandEvents=[];this.flow=null;this.halftimeFlow=null;this.resolution=null;this.paused=false;this.speed=1;this.seenCommands=[];this.resolvedIds=[];
  }
  setPhase(phase) {this.phase=phase;this.remaining=this.rules.durations[phase]??0;}
  prepareHalftimeFlow() {return this.halftimeFlow??=prepareEncounter(this.state,this.rules);}
  commandSnapshot() {
    if(this.phase==='HALFTIME') return this.prepareHalftimeFlow().snapshot;
    return this.flow?.snapshot??this.state;
  }
  queue(cmd,id) {
    if(!['FLOW','COMMAND','HALFTIME'].includes(this.phase)) return '현재 지시는 확정됐습니다.';
    if(id&&this.seenCommands.includes(id)) return '이미 접수한 입력입니다.';
    const s=this.commandSnapshot(), error=legal(s,'A',cmd,this.rules,(this.halftimeFlow??this.flow)?.opponentIntent); if(error) return error;
    if(id) this.seenCommands.push(id);
    this.commandEvents.push({type:cmd.id==='hold'?'COMMAND_CANCELED':this.pending.id==='hold'?'COMMAND_QUEUED':'COMMAND_REPLACED',encounterId:s.encounterIndex+1,cardId:cmd.id});
    this.pending=copy(cmd); return null;
  }
  decide(cmd,id) {
    const error=this.queue(cmd,id);
    if(!error||this.pending.id!=='hold')this.view.side=error?this.pending.side:cmd.side;
    if(!error&&this.phase==='HALFTIME')this.advancePhase();
    if(!error&&this.phase==='FLOW')this.advancePhase();
    if(!error&&this.phase==='COMMAND')this.commit();
    return error;
  }
  replayStep() {
    const entry=this.replayInputs.find(x=>x.encounterId===this.state.encounterIndex+1);
    this.queue(entry?.command??command());this.view.side=this.pending.side;this.commit();
  }
  defaultSide(center='left') {
    if(this.pending.id!=='hold')return this.pending.side;
    const s=this.commandSnapshot();
    return s.ball.z===0?center:s.ball.z*direction(s,'A')>0?'right':'left';
  }
  beginFlow() {this.flow=this.halftimeFlow??prepareEncounter(this.state,this.rules);this.halftimeFlow=null;this.state=copy(this.flow.initialState);this.resolution=null;this.setPhase('FLOW');this.view.side=this.defaultSide(this.view.side);}
  commit() {
    if(this.phase!=='COMMAND') return false;
    const id=this.state.encounterIndex+1;if(this.resolvedIds.includes(id)) return false;
    if(legal(this.state,'A',this.pending,this.rules,this.flow.opponentIntent)) this.pending=command();
    this.commandEvents.push({type:'COMMAND_COMMITTED',encounterId:id,cardId:this.pending.id});
    this.inputLog.push({encounterId:id,command:copy(this.pending)});
    this.resolution=resolveEncounter(this.state,this.pending,this.flow.opponentIntent,this.rules);
    this.records.push(this.resolution);this.state=copy(this.resolution.nextState);this.resolvedIds.push(id);this.pending=command();this.setPhase('PRESENT');return true;
  }
  advancePhase() {
    if(['READY','HALFTIME'].includes(this.phase)) this.beginFlow();
    else if(this.phase==='FLOW') {this.state=copy(this.flow.snapshot);this.state.eventLog.push(...copy(this.flow.events));const reason=legal(this.state,'A',this.pending,this.rules,this.flow.opponentIntent);if(reason){this.commandEvents.push({type:'COMMAND_INVALIDATED',cardId:this.pending.id,reason,encounterId:this.flow.id});this.pending=command();}this.setPhase('COMMAND');}
    else if(this.phase==='COMMAND') this.commit();
    else if(this.phase==='PRESENT') this.setPhase('ADVANCE');
    else if(this.phase==='ADVANCE') {
      if(this.state.matchSeconds>=this.rules.halfSeconds*2) {this.state.eventLog.push({id:'fulltime',type:'FULLTIME'});this.setPhase('REVIEW');}
      else if(this.state.matchSeconds>=this.rules.halfSeconds && this.state.half===1) {this.state.eventLog.push({id:'halftime',type:'HALFTIME'});this.state.half=2; startRestart(this.state,'KICKOFF','B',{x:0,z:0});this.flow=null;this.setPhase('HALFTIME');}
      else this.beginFlow();
    }
  }
  tick(seconds) {
    if(this.paused||this.phase==='REVIEW') return;
    let wall=seconds;
    while(wall>0&&this.phase!=='REVIEW') {
      const rate=['FLOW','PRESENT','ADVANCE'].includes(this.phase)?this.speed:1;
      const used=Math.min(wall,this.remaining/rate); this.remaining=Math.max(0,this.remaining-used*rate); wall-=used;
      if(this.remaining<1e-8)this.advancePhase(); else break;
    }
  }
  skip() {if(this.phase==='PRESENT'){this.setPhase('ADVANCE');return true;}return false;}
  projection() {
    const runningSeconds=this.flow?Math.min(this.rules.deltaMin/4,this.rules.halfSeconds*this.flow.snapshot.half-this.flow.snapshot.matchSeconds):0;
    if(this.phase==='FLOW') {const t=1-this.remaining/this.rules.durations.FLOW;return {from:this.flow.from,to:this.flow.to,t,kind:'FLOW',cut:t<.5?'run':'wide',displaySeconds:this.flow.snapshot.matchSeconds+runningSeconds*t,text:this.flow.observation.text,eventIds:[],actorIds:[this.flow.observation.carrierId]};}
    if(this.phase==='PRESENT') {
      const cuts=presentationCuts(this.resolution),elapsed=this.rules.durations.PRESENT-this.remaining;
      let start=0,index=0;for(;index<cuts.length-1;index++){if(elapsed<start+cuts[index].duration)break;start+=cuts[index].duration;}
      return {...cuts[index],t:Math.min(1,(elapsed-start)/cuts[index].duration),index,displaySeconds:this.flow.snapshot.matchSeconds+runningSeconds};
    }
    const frame=this.phase==='COMMAND'?this.flow.to:visual(this.state);
    const elapsed=this.rules.durations.COMMAND-this.remaining;
    return {from:frame,to:frame,t:1,kind:this.phase,cut:this.phase==='COMMAND'?['choose','face','wide'][Math.floor(elapsed/1.5)%3]:this.phase,displaySeconds:this.phase==='COMMAND'?this.flow.snapshot.matchSeconds+runningSeconds:frame.matchSeconds,text:this.phase==='COMMAND'?'카드를 누르면 바로 진행합니다.':this.phase==='ADVANCE'?presentationCuts(this.resolution).at(-1).text:'',eventIds:[],actorIds:this.phase==='COMMAND'?[this.flow.observation.carrierId,this.flow.observation.defenderId]:[]};
  }
  snapshot() {return JSON.stringify({version:this.rules.version,...this});}
  static restore(raw,rules) {
    let x;try{x=JSON.parse(raw);}catch{throw new Error(damagedRecord);}
    if(typeof x?.version!=='string'||(x.version===rules.version&&!x.rules))throw new Error(damagedRecord);
    if(x.version!==rules.version||hash(x.rules)!==hash(rules))throw new Error('경기 규칙이 바뀌었습니다. 새 경기로 시작합니다.');
    if(!validSnapshot(x))throw new Error(damagedRecord);
    const g=new DirectorMatch(rules);
    for(const key of Object.keys(g))if(key!=='rules'&&Object.hasOwn(x,key))g[key]=x[key];
    g.view={side:['left','right'].includes(x.view?.side)?x.view.side:g.defaultSide(),slice:x.view?.slice===true};
    g.paused=true;return g;
  }
  resultHash() {return hash(this.state);}
}
