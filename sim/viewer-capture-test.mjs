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
