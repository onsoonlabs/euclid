import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';
import {FIXTURES,fixtureGame} from '../js/director/fixtures.js';
import {CARDS,command} from '../js/director/cards.js';

const source=(await readFile(new URL('../js/director/lab.js',import.meta.url),'utf8')).replace(/^import .*;\n/gm,'');
const rules=JSON.parse(await readFile(new URL('../data/director/rules.json',import.meta.url)));
class Element {
 children=new Map();
 append(child){this.value??=child.value;}
 querySelector(key){if(!this.children.has(key))this.children.set(key,new Element());return this.children.get(key);}
}
class ScenePlayer {
 constructor(stage){this.stage=stage;}
 async load(){}
 draw(frame){this.stage.cut=frame.cut;}
}
const root=new Element(),$=id=>root.querySelector(id),frameMs=20;
let now=0,nextFrame;
const panels=await runInNewContext(`(async()=>{${source}\nreturn panels;})()`,{
 FIXTURES,fixtureGame,CARDS,command,ScenePlayer,document:{getElementById:$,createElement:()=>new Element()},
 fetch:async()=>({json:async()=>rules}),performance:{now:()=>now},requestAnimationFrame:fn=>{nextFrame=fn;}
});
function step(ms=frameMs){now+=ms;const draw=nextFrame;nextFrame=null;draw(now);}
function facts(p){return p.el.querySelector('.facts').textContent;}
function checkNext(){
 $('next').onclick();$('next').onclick();step();
 for(const p of panels){assert.equal(p.game.phase,'FLOW');assert.equal(facts(p),p.game.flow.observation.text);}
}
for(const key of Object.keys(FIXTURES)){
 $('case').value=key;$('case').onchange();$('play').onclick();
 const tracks=Array.from(panels,p=>{
  const g=p.game,r=g.resolution,moves=r.appliedChanges.filter(c=>c.team==='A').map(c=>`${c.playerId.slice(1)}번 ${c.reason}`).join(' · ');
  const movement=`관측: ${moves||'추가 지시 이동 없음'}.`;
  const result=`${movement} 다음 소유 ${g.state.possessionTeam==='A'?'청해':'홍림'}, 경기시간 +${r.deltaMatchSeconds}초.`;
  return {p,movement,result,cuts:[],durations:[]};
 });
 for(let elapsed=0;elapsed<=14100;elapsed+=frameMs){
  step(elapsed?frameMs:0);
  for(const {p,movement,result,cuts,durations} of tracks){
   const cut=p.el.querySelector('.stage').cut;
   if(cut!==cuts.at(-1)){cuts.push(cut);durations.push(0);}
   durations[durations.length-1]+=frameMs;
   assert.equal(facts(p),cut==='directive'?p.game.flow.observation.text:cut==='result'||cut==='ADVANCE'?result:movement,`${key} ${cut} ${elapsed}ms`);
  }
 }
 for(const {cuts,durations} of tracks){
  assert.deepEqual(cuts,['directive','movement','opponent','ours',cuts[4]==='ball'?'ball':'face','result','ADVANCE']);
  [2400,3200,2000,2200,1800,2400].forEach((ms,i)=>assert(Math.abs(durations[i]-ms)<=frameMs,`${key} ${cuts[i]} ${durations[i]}ms`));
 }
 checkNext();
 $('play').onclick();step();checkNext();
}
console.log('PASS director lab: five comparisons, facts, cut timing and next phase');
