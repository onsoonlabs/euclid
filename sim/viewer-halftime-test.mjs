import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { createMatch,tickUntil,SIM_DT } from '../js/game/match.js';
import { halftimeBrief,selectStance } from '../js/game/stance.js';

const configs=await Promise.all(['engine','commentary','stance','policy'].map(async name=>JSON.parse(await readFile(new URL('../data/'+name+'.json',import.meta.url)))));
const html=await readFile(new URL('../viewer.html',import.meta.url),'utf8');
const state=createMatch(3,...configs),stc=configs[2];
state.haltAtHalftime=true;
assert.ok(tickUntil(state,s=>s.phase==='HALFTIME'));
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
