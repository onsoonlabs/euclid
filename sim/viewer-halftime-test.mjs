import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { createMatch,tick,tickUntil,SIM_DT } from '../js/game/match.js';
import { halftimeBrief,selectStance } from '../js/game/stance.js';

const configs=await Promise.all(['engine','commentary','stance','policy'].map(async name=>JSON.parse(await readFile(new URL('../data/'+name+'.json',import.meta.url)))));
const html=await readFile(new URL('../viewer.html',import.meta.url),'utf8');
const state=createMatch(3,...configs),stc=configs[2];
state.haltAtHalftime=true;
let central=0,wing=0;
while(state.phase!=='HALFTIME' && state.tickCount<20000){
  const playing=state.phase==='IN_PLAY';
  tick(state);
  if(playing && state.possessionTeamId==='B'){
    if(Math.abs(state.ball.position.z)>18) wing++;
    else central++;
  }
}
assert.equal(state.phase,'HALFTIME');
const zoneAdvice=()=>halftimeBrief(state,stc).find(r=>r.suggest?.group==='defend_zone');
function checkAdvice(central,wing){
  const row=zoneAdvice();
  if(central===wing)return assert.equal(row,undefined);
  const [option,word,ticks]=central>wing?['central','중앙',central]:['wing','측면',wing];
  assert.equal(row.suggest.option,option,JSON.stringify({central,wing,text:row.text}));
  assert.ok(row.text.includes(`${Math.round(100*ticks/(central+wing))}%는 ${word}`),row.text);
}
check('실제 경기에서 센 상대 점유가 조언의 방향과 비율이 된다',()=>{
  assert.ok(central+wing>0);
  assert.deepEqual(state.seq.firstHalfB,{central,wing});
  checkAdvice(central,wing);
});
for(const [name,central,wing] of [['중앙 우세',80,20],['측면 우세',31,69],['동률',5,5],['표본 없음',0,0]])check(`하프타임 조언: ${name}`,()=>{
  state.seq.firstHalfB={central,wing};
  checkAdvice(central,wing);
});
// 아래 버튼 검사는 정책이 어떻게 두든 같도록, 수비 구역과 총공세 제안만 뜨는 상태를 직접 만든다.
state.seq.firstHalfB={central:80,wing:20};
state.stats={...state.stats,possTicks:{A:1,B:1},onTarget:{A:1,B:1},xg:{A:1,B:1}};
state.stance.A.defend_zone='balance';state.stance.A.mentality='balance';state.pending.A=null;
state.score.A=0;state.score.B=1; // 수비 구역과 총공세 제안을 함께 띄운다.
function element(){return {children:[],disabled:false,classList:{toggle(){},remove(){}},appendChild(child){this.children.push(child);}};}
const ht=element(),htback=element();
let message;
const halftime=runInNewContext(html.slice(html.indexOf('// ── 하프타임:'),html.indexOf('function frame(now)'))+'\nhalftime',{
  state,stc,halftimeBrief,selectStance,document:{createElement:element},$:id=>({ht,htback})[id],toast:text=>{message=text;}
});
halftime();
const [a,b]=ht.children.filter(row=>row.children.length).map(row=>row.children[0]);
const first=halftimeBrief(state,stc).find(row=>row.suggest).suggest;
function expect(btn,label){assert.equal(btn.textContent,label);assert.equal(btn.disabled,label!=='받아들이기');}
function check(name,fn){fn();console.log('PASS',name);}

check('적용된 지시는 같은 그룹의 다른 예약이 있을 때만 다시 선택할 수 있다',()=>{
  state.stance.A.mentality='all_out';a.onclick();halftime();expect(b,'적용됨');
  selectStance(state,'A','mentality','counter',stc);halftime();expect(b,'받아들이기');
  state.pending.A=null;b.onclick();assert.equal(message,'이미 적용 중');expect(b,'적용됨');
  state.stance.A.mentality='balance';halftime();
});
check('마지막 제안만 전달 예정이고 앞 제안을 다시 선택할 수 있다',()=>{
  a.onclick();b.onclick();
  expect(a,'받아들이기');expect(b,'전달 예정');
  a.onclick();
  expect(a,'전달 예정');expect(b,'받아들이기');
});
check('후반 시작 2초 뒤 전달 예정이던 지시만 적용된다',()=>{
  expect(a,'전달 예정');expect(b,'받아들이기');
  const due=state.clockSeconds+2;
  assert.equal(state.pending.A.applyAt,due);
  ht.children.at(-1).onclick();
  assert.ok(tickUntil(state,s=>s.clockSeconds>=due,60));
  assert.ok(tickUntil(state,s=>!s.pending.A,3));
  assert.ok(state.clockSeconds<=due+2*SIM_DT+1e-9);
  assert.equal(state.half,2);assert.equal(state.stance.A[first.group],first.option);
  assert.equal(state.stance.A.mentality,'balance');
});
check('동률과 표본 없음에서는 방향 추천 없이 후반 시작 가능',()=>{
  halftime();
  state.phase='HALFTIME';
  state.score={A:0,B:0};
  state.stats={...state.stats,possTicks:{A:1,B:1},onTarget:{A:1,B:1},xg:{A:1,B:1}};
  for(const n of [0,5]){
    state.seq.firstHalfB={central:n,wing:n};
    assert.equal(halftimeBrief(state,stc).length,1);
  }
  ht.children=[];
  halftime();
  assert.equal(ht.children.length,2);
  assert.equal(ht.children.at(-1).textContent,'후반 시작 ▶');
  ht.children.at(-1).onclick();
  assert.equal(state.resumeRequested,true);
});
