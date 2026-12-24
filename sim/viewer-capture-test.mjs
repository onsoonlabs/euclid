import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createMatch,tick,tickUntil,SIM_DT } from '../js/game/match.js';
import { seekCapture } from '../js/game/capture.js';

const configs=await Promise.all(['engine','commentary','stance','policy'].map(async name=>JSON.parse(await readFile(new URL('../data/'+name+'.json',import.meta.url)))));
function game(){const state=createMatch(3,...configs);state.haltAtHalftime=true;return state;}
function check(name,fn){fn();console.log('PASS',name);}
function at(seconds,half){
  const state=game(), result=seekCapture(state,seconds);
  assert.equal(state.half,half);
  assert.ok(state.clockSeconds>=seconds && state.clockSeconds-seconds<=SIM_DT);
  assert.deepEqual(result,{ready:true,clock:state.clockSeconds,requested:seconds,seed:3,reachedEnd:false,ticks:state.tickCount});
  return state;
}

check('360초 후반 캡처',()=>{
  const state=at(360,2);
  for(const type of ['HALFTIME','SECOND_HALF']) assert.equal(state.eventLog.filter(e=>e.type===type).length,1);
});
check('120초 캡처 후 재생하면 하프타임 대기',()=>{
  const state=at(120,1);
  assert.ok(tickUntil(state,s=>s.phase==='HALFTIME'));
  tick(state);assert.equal(state.phase,'HALFTIME');
});
check('경기 끝 이후 캡처',()=>{
  const state=game(), result=seekCapture(state,900);
  assert.equal(state.phase,'FULLTIME');assert.ok(result.ready && result.reachedEnd);
});
check('잘못된 목표와 틱 상한',()=>{
  for(const seconds of [NaN,Infinity,-1,120]){
    const result=seekCapture(game(),seconds,1);
    assert.equal(result.ready,false);assert.ok(result.error);
    assert.equal(result.ticks,seconds===120?1:0);
  }
});

import { selectStance,acceptAdvice,playSub } from '../js/game/stance.js';
import { test } from 'node:test';
const ended=game();
tickUntil(ended,s=>s.phase==='HALFTIME');
const halfLines=()=>ended.feed.filter(line=>line.text.includes('전반 종료')).map(line=>line.half);
const atBreak=halfLines();
ended.resumeRequested=true;
tickUntil(ended,s=>s.half===2 && s._comm.lastIdx===s.eventLog.length);
const afterBreak=halfLines();
tickUntil(ended,s=>s.phase==='FULLTIME');
assert.equal(ended.phase,'FULLTIME');
test('전반 종료 중계는 쉬는 시간에 이미 있고 후반에 반복되지 않는다',()=>{
  assert.deepEqual(atBreak,[1]);
  assert.deepEqual(afterBreak,[1]);
});
test('최종 점수 중계 한 번, 모든 사건 소비',()=>{
  const {A,B}=configs[1].teams;
  const final=ended.feed.filter(line=>line.text.includes('경기 종료! 최종'));
  assert.equal(final.length,1);
  assert.ok(final[0].text.includes(`${A} ${ended.score.A} : ${ended.score.B} ${B}`));
  assert.equal(ended._comm.lastIdx,ended.eventLog.length);
});
test('종료 후 지시·참모 수락·교체 거절 및 상태 보존',()=>{
  const C=configs[2];
  ended.advice={text:'측면 수비',suggest:{group:'defend_zone',option:'wing'}};
  const before=JSON.stringify(ended);
  const results=[selectStance(ended,'A','mentality','counter',C),acceptAdvice(ended,C),playSub(ended,'fw',C)];
  assert.deepEqual(results,Array(3).fill({ok:false,reason:'경기가 끝났습니다'}));
  assert.ok(JSON.stringify(ended)===before);
});

// viewer.html의 스크립트를 최소 DOM에서 그대로 실행한다.
async function viewer(search){
  const ids=new Map();
  class Element{
    constructor(){
      this.children=[];this.style={};this.dataset={};this.disabled=false;this.textContent='';this.classes=new Set();
      this.classList={add:c=>this.classes.add(c),remove:c=>this.classes.delete(c),toggle:(c,on=!this.classes.has(c))=>{if(on)this.classes.add(c);else this.classes.delete(c);}};
    }
    set innerHTML(html){this.children=[];this.html=html;}
    get innerHTML(){return this.html??'';}
    get firstChild(){return this.children[0];}
    appendChild(child){this.children.push(child);return child;}
    removeChild(child){this.children.splice(this.children.indexOf(child),1);}
    addEventListener(){}
    getBoundingClientRect(){return {width:800,height:500};}
    querySelectorAll(selector){return this.children.flatMap(row=>row.children??[]).filter(e=>'.'+e.className===selector);}
    getContext(){return new Proxy({},{get:(target,key)=>target[key]??(()=>({width:0,addColorStop(){}})),set:(target,key,value)=>{target[key]=value;return true;}});}
  }
  const $=id=>{if(!ids.has(id))ids.set(id,new Element());return ids.get(id);};
  const html=await readFile(new URL('../viewer.html',import.meta.url),'utf8');
  const script=html.match(/<script type="module">([\s\S]*?)<\/script>/)[1];
  const names=[],values=[];
  for(const [,list,path] of script.matchAll(/^\s*import \{([^}]*)\} from '([^']+)';/gm)){
    const module=await import(new URL('.'+path,import.meta.url));
    for(const name of list.split(',').map(x=>x.trim()).filter(Boolean)){names.push(name);values.push(module[name]);}
  }
  let next,time=0;const window={addEventListener(){},devicePixelRatio:1};
  const context={window,location:{search},URLSearchParams,performance:{now:()=>time},setTimeout:()=>0,clearTimeout(){},console,
    document:{getElementById:$,createElement:()=>new Element(),createTextNode:text=>({textContent:text}),addEventListener(){},querySelectorAll:()=>[],body:{insertAdjacentHTML(_,text){throw Error(text);}}},
    requestAnimationFrame:fn=>{next=fn;},
    fetch:async path=>({json:async()=>JSON.parse(await readFile(new URL('.'+path,import.meta.url),'utf8'))})};
  const body=script.replace(/^\s*import .*$/gm,'');
  new Function(...names,...Object.keys(context),body)(...values,...Object.values(context));
  for(let i=0;i<500&&!next;i++)await new Promise(resolve=>setTimeout(resolve,10));
  assert.ok(next,'뷰어가 첫 화면을 그리지 않음');
  return {$,window,frame(ms=0){time+=ms;const fn=next;fn(time);}};
}

const ui=await viewer('?seed=3&pauseAt=600');
const cards=()=>ui.$('stance').querySelectorAll('.scard'),subs=()=>ui.$('subrow').children;
ui.frame();
test('종료한 뒤 시작한 새 경기는 멈춰 있어도 전술과 교체를 고를 수 있다',()=>{
  assert.equal(ui.window.__dbg.state().phase,'FULLTIME');
  assert.ok([...cards(),...subs()].every(b=>b.disabled));
  ui.$('restart').onclick();ui.frame();
  const state=ui.window.__dbg.state();
  assert.equal(state.clockSeconds,0);
  assert.equal(cards().length,15);assert.equal(subs().length,3);
  assert.ok([...cards(),...subs()].every(b=>!b.disabled));
  assert.ok(cards().filter(b=>b.classes.has('on')).every(b=>b.dataset.o==='balance'));
  cards().find(b=>b.dataset.o==='counter').onclick();ui.frame();
  assert.equal(state.pending.A.option,'counter');
});
test('새 경기에는 앞 경기의 지시 성공 문구가 남지 않고 더 이른 성공도 보인다',()=>{
  const succeed=(t,text)=>{ui.window.__dbg.state().eventLog.push({type:'DIRECTIVE_SUCCESS',t,text});ui.frame(16);};
  succeed(275,'앞 경기 성공');assert.ok(ui.$('succ').classes.has('show'));
  ui.$('restart').onclick();ui.frame(16);
  assert.ok(!ui.$('succ').classes.has('show'));assert.equal(ui.$('succt').textContent,'');
  succeed(74,'새 경기 성공');
  assert.ok(ui.$('succ').classes.has('show'));assert.equal(ui.$('succt').textContent,'새 경기 성공');
});
