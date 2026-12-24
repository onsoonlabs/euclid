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
