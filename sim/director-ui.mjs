import {playUntil} from './director-strategy.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';
import {webcrypto} from 'node:crypto';
import {DirectorMatch} from '../js/director/match.js';
import {createMatchStorage} from '../js/director/storage.js';
import {CARDS,command,cardButtonReason} from '../js/director/cards.js';
import {stats} from '../js/director/resolve.js';
import {distance,direction} from '../js/director/state.js';
import {interpolate} from '../js/ui/scene-player.js';
import {fixtureGame,fixtureStart,FIXTURES,outcomeGame,outcomeStart} from '../js/director/fixtures.js';

// Run the real main.js handlers and animation loop with a small DOM adapter.
// The match, card legality, timing, and projection are production modules.
const source=(await readFile(new URL('../js/director/main.js',import.meta.url),'utf8')).replace(/^import .*;\n/gm,'');
const rules=JSON.parse(await readFile(new URL('../data/director/rules.json',import.meta.url)));
const key='euclid-director-1';
function sharedStorage(events=true){return {data:new Map(),listeners:events?new Set():null};}
async function screen(snapshot=null,fail={},shared=sharedStorage(),search='',location={search}){
 const elements=new Map(),frames=[],{data:storage,listeners}=shared;
 if(snapshot!==null)storage.set(key,snapshot);
 let nextFrame,now=0,download,writes=0,attempts=0,reasonCalls=0,match;
 const raw=()=>storage.get(key);
 const window={addEventListener(type,fn){if(type==='storage'){this.storage=fn;listeners?.add(this);}}};
 const store={
  getItem(k){if(fail.get)throw new DOMException('blocked','SecurityError');return storage.get(k)??null;},
  setItem(k,v){
   attempts++;
   if(fail.set)throw new DOMException('full','QuotaExceededError');
   const old=storage.get(k);storage.set(k,v);writes++;
   if(old!==v&&listeners)for(const peer of listeners)if(peer!==window)peer.storage({key:k,newValue:v});
  }
 };
 class Element {
  constructor(tag='button'){this.tagName=tag.toUpperCase();this.children=[];this.dataset={};this.value='wing';this.classList={toggle(){}};}
  replaceChildren(...children){this.children=children;}
  append(child){this.children.push(child);}
  setAttribute(key,value){this[key]=value;}
  querySelector(selector){return selector==='img'&&this.innerHTML?.includes('<img')?new Element():null;}
  querySelectorAll(selector){assert.equal(selector,'.card:not([hidden])');return this.children.filter(e=>!e.hidden);}
  closest(selector){return this.tagName===selector.toUpperCase()?this:null;}
  focus(){document.activeElement=this;}
  blur(){if(document.activeElement===this)document.activeElement=null;}
  click(detail=0){if(this.disabled)return;if(detail)this.focus();this.onclick?.();document.click?.({target:this,detail});}
 }
 const document={getElementById(id){if(!elements.has(id))elements.set(id,new Element());return elements.get(id);},createElement(tag){return new Element(tag);},addEventListener(type,fn){this[type]=fn;}};
 class ScenePlayer {
  constructor(canvas,radar,onFailure){this.onFailure=onFailure;this.manifest={assets:fail.manifest?{}:new Proxy({},{get:()=>({path:'test.webp'})})};}
  async load(){if(fail.manifest)this.onFailure('manifest');}
  draw(frame,reduced){frames.push({kind:frame.kind,cut:frame.cut,text:frame.text});return interpolate(frame,reduced);}
 }
 await runInNewContext(`(async()=>{${source}\n})()`,{
  DirectorMatch,createMatchStorage,CARDS,command,cardButtonReason(snapshot,cmd,game){reasonCalls++;match=game;return cardButtonReason(snapshot,cmd,game);},stats,distance,direction,ScenePlayer,fixtureGame,fixtureStart,FIXTURES,outcomeGame,outcomeStart,
  window,document,location,URLSearchParams,crypto:webcrypto,structuredClone,console,
  fetch:async()=>({ok:true,json:async()=>rules}),get localStorage(){if(fail.access)throw new DOMException('blocked','SecurityError');return store;},
  Blob,URL:{createObjectURL(blob){download=blob;return 'blob:test';},revokeObjectURL(){}},
  performance:{now:()=>now},matchMedia:()=>({matches:false}),requestAnimationFrame:fn=>{nextFrame=fn;}
 });
 function press(key,options={}){
  const target=document.activeElement??document;
  let prevented=false;
  document.keydown({key,code:key===' '?'Space':key,target,preventDefault(){prevented=true;},...options});
  if(!prevented&&key==='Enter'&&target!==document)target.click();
 }
 return {elements,frames,raw,press,document,get reasonCalls(){return reasonCalls;},get match(){return match;},get writes(){return writes;},storageEvent(newValue){window.storage({key,newValue});},hide(){document.hidden=true;document.visibilitychange();},
  get attempts(){return attempts;},
  record:()=>JSON.parse(raw()),download:()=>download.text(),step(ms=10){now+=ms;const fn=nextFrame;nextFrame=null;assert(fn,'animation loop must schedule its next frame');fn(now);}};
}

{
 const fail={manifest:true},ui=await screen(null,fail),el=id=>ui.elements.get(id);
 el('begin').click();ui.step();assert.equal(ui.record().phase,'FLOW');
 assert.match(el('notice').textContent,/일부 그림을 불러오지 못해 기본 표시로 진행합니다/);
 for(const card of el('cards').children){assert.match(card.innerHTML,/class="symbol">↗/);assert.equal(card.querySelector('img'),null);}
 el('cards').children.find(e=>e.dataset.card==='support_flank').click();
 assert.equal(ui.record().phase,'PRESENT');assert.equal(ui.record().inputLog[0].command.id,'support_flank');
 const restored=await screen(ui.raw(),fail);restored.step();
 assert.equal(restored.elements.get('game').dataset.phase,'PRESENT');
 restored.elements.get('pause').click();restored.step();assert.equal(restored.record().paused,false);
 const prior=JSON.stringify({...ui.record(),version:'old'}),old=await screen(prior,fail);old.step();
 old.elements.get('export-prior').click();assert.equal(await old.download(),prior);
 console.log('PASS main.js without manifest: symbols, start, commit, restore, resume and prior export');
}

for(const [snapshot,message] of [[JSON.stringify({...JSON.parse(new DirectorMatch(rules).snapshot()),version:'old'}),/규칙이 바뀌/],['{oops',/손상/]]){
 const ui=await screen(snapshot),el=id=>ui.elements.get(id);
 ui.step();const notice=el('notice').textContent;assert.match(notice,message);
 for(const resume of [()=>el('pause').click(),()=>ui.press(' ')]){
  resume();for(let i=0;i<21;i++)ui.step(100);
  assert.equal(el('game').dataset.phase,'READY');assert.equal(el('pause').disabled,true);
  assert.equal(ui.raw(),snapshot);assert.equal(el('notice').textContent,notice);
 }
 el('begin').click();ui.step();assert.equal(ui.record().phase,'FLOW');assert.equal(el('pause').disabled,false);
 console.log(`PASS main.js rejected record ${message} blocks resume until start`);
}

{
 const ui=await screen(),css=await readFile(new URL('../css/director.css',import.meta.url),'utf8');
 for(const card of ui.elements.get('cards').children){const id=card['aria-describedby'];assert.equal(id,`card-detail-${card.dataset.card}`);assert(card.innerHTML.includes(`<small id="${id}">${CARDS[card.dataset.card].detail}</small>`));}
 // Large text needs rows that grow with the card copy; a fixed height clips it.
 assert.doesNotMatch(css,/#cards\{[^}]*[;{]height:/);
 console.log('PASS card buttons expose their descriptions and the card row can grow');
}

for(const phase of ['FLOW','COMMAND']){
 const game=new DirectorMatch(rules,42);game.advancePhase();if(phase==='COMMAND')game.advancePhase();
 const ui=await screen(game.snapshot()),el=id=>ui.elements.get(id);
 ui.step();assert.equal(el('game').dataset.phase,phase);
 const support=el('cards').children.find(button=>button.dataset.card==='support_flank');
 for(const side of ['right','left']){
  el(side).click();ui.step();
  assert.equal(support.disabled,side==='right');
  const id=support.disabled?'hold':'support_flank';
  assert.equal(el('advice').textContent,`참모 제안 · ${CARDS[id].name}`);
  assert.equal((id==='hold'?el('hold'):support).disabled,false);
 }
 console.log(`PASS main.js ${phase} advice follows selectable cards on both sides`);
}

{
 const game=new DirectorMatch(rules,42);game.advancePhase();game.advancePhase();
 const ui=await screen(game.snapshot()),el=id=>ui.elements.get(id);
 function checkFrame(){
  ui.step();
  for(const button of el('cards').children){
   const id=button.dataset.card,reason=button.hidden?null:cardButtonReason(ui.match.commandSnapshot(),command(id,ui.match.view.side),ui.match);
   assert.equal(button.disabled,button.hidden||!!reason);assert.equal(button.title,reason??CARDS[id].cost);
  }
 }
 el('pause').click();
 for(let i=0;i<60;i++)checkFrame();
 assert.equal(ui.reasonCalls,3,'60 attack COMMAND frames');
 el('pause').click();for(let i=0;i<60;i++)checkFrame();assert.equal(ui.reasonCalls,3);
 el('right').click();checkFrame();assert.equal(ui.reasonCalls,6);
 el('pause').click();el('hold').click();ui.step();el('skip').click();ui.step();
 assert.equal(ui.reasonCalls,6);
 for(const button of el('cards').children){assert(button.disabled);assert.equal(button.title,CARDS[button.dataset.card].cost);}
 for(let i=0;i<3;i++)ui.step(100);
 checkFrame();assert.equal(ui.match.phase,'FLOW');assert.equal(ui.reasonCalls,9);
 const {flow}=ui.match;
 flow.opponentIntent=structuredClone(flow.opponentIntent);checkFrame();assert.equal(ui.reasonCalls,12);
 flow.snapshot=structuredClone(flow.snapshot);checkFrame();assert.equal(ui.reasonCalls,15);
 console.log('PASS main.js visible card reasons match fresh checks and refresh on side and encounter changes');
}

{
 const ui=await screen(),snapshot=DirectorMatch.prototype.snapshot;
 ui.elements.get('begin').click();ui.step();ui.step(4000);
 let calls=0;
 DirectorMatch.prototype.snapshot=function(){calls++;return snapshot.call(this);};
 try {
  ui.elements.get('cards').children.find(e=>e.dataset.card==='support_flank').click();
  assert.equal(ui.record().phase,'PRESENT');ui.step();ui.step();
  assert.equal(calls,1,'card commit and first render share one snapshot');
  ui.hide();
 } finally {DirectorMatch.prototype.snapshot=snapshot;}
 ui.elements.get('export').click();assert(ui.raw()===await ui.download(),'hiding saves the elapsed time');
 ui.elements.get('pause').click();
 for(let i=0;i<200&&ui.record().phase==='PRESENT';i++)ui.step(100);
 assert.equal(ui.record().phase,'ADVANCE','a timed phase change must save');
 console.log('PASS main.js card commit serializes once; hide and timed phases still save');
}

{
 const game=new DirectorMatch(rules);
 while(game.phase!=='REVIEW')game.advancePhase();
 const snapshot=game.snapshot();
 for(const [first,second] of [['replay','replay'],['replay','retry'],['retry','replay']]){
  const ui=await screen(snapshot);ui.step();
  ui.elements.get(first).click();
  const saved=ui.raw();
  assert.deepEqual(ui.record().replayInputs,first==='replay'?game.inputLog:null);
  ui.elements.get(second).click();
  assert(ui.raw()===saved,`${first} then ${second} must preserve the first save`);
 }
 console.log('PASS main.js consecutive review actions preserve the first save');
}

{
 const game=new DirectorMatch(rules);game.advancePhase();game.advancePhase();
 for(const persistent of [false,true]){
  const fail={set:true},ui=await screen(game.snapshot(),fail);ui.step();
  ui.elements.get('hold').click();
  assert.equal(ui.attempts,1);assert.equal(ui.record().phase,'COMMAND');
  fail.set=persistent;
  ui.step();
  assert.equal(ui.record().phase,persistent?'COMMAND':'PRESENT');
  assert.equal(ui.writes,persistent?0:1);assert.equal(ui.attempts,2);
  assert.equal(ui.elements.get('notice').textContent.includes('공간이 부족합니다'),persistent);
  for(let i=0;i<40;i++)ui.step(100);
  assert.equal(ui.attempts,2);
 }
 console.log('PASS main.js failed paused commit retries once on phase entry');
}

{
 const game=new DirectorMatch(rules);game.advancePhase();
 const flow=game.snapshot();game.decide(command());
 const present=game.snapshot(),restored='저장된 경기입니다. 재개하면 이어집니다.';
 const outcome='고정 시드의 판정 장면입니다. 재개 또는 결과 스킵으로 계속하세요.';
 const slice='첫 세 국면이 끝났습니다. 재개하면 한 경기를 계속합니다.';
 for(const [name,raw,search,message] of [
  ['FLOW',flow,'',restored],['PRESENT',present,'',restored],
  ['outcome',null,'?outcome=GOAL',outcome],['fixture',null,'?fixture=attack',FIXTURES.attack.title],
  ['slice',null,'',slice]
 ]){
  const ui=await screen(raw,{},sharedStorage(),search),el=id=>ui.elements.get(id);
  if(name==='slice'){
   el('slice').click();el('begin').click();
   for(let i=0;i<400;i++){ui.step(100);if(el('phase').textContent==='일시정지')break;}
  }else ui.step();
  assert.equal(el('phase').textContent,'일시정지');
  assert.equal(el('notice').textContent,message,name+' first frame');
  for(let i=0;i<5;i++)ui.step(100);
  assert.equal(el('notice').textContent,message,name+' paused');
  el('pause').click();ui.step();
  assert(!el('notice').textContent.includes(message),name+' resumed');
 }
 for(const [raw,action] of [[present,'skip'],[flow,'hold'],[flow,'new']]){
  const ui=await screen(raw);ui.step();ui.elements.get(action).click();ui.step();
  const notice=ui.elements.get('notice').textContent;
  assert(!notice.includes(restored),action);
  if(action==='hold')assert.match(notice,/기본 유지.*결과를 확인하세요/);
 }
 console.log('PASS main.js paused notices last until resume, skip, card or new match');
}

const conflict='다른 탭에서 이 경기를 진행했습니다. 새로고침하면 최신 기록을 이어서 합니다.';
for(const trigger of ['hide','timer','pause','storage']){
 const shared=sharedStorage(trigger==='storage'),a=await screen(null,{},shared);
 a.elements.get('begin').click();a.step();
 const b=await screen(null,{},shared);
 b.step();b.elements.get('pause').click();b.step();
 a.elements.get('cards').children.find(e=>e.dataset.card==='support_flank').click();
 assert.equal(a.record().phase,'PRESENT');
 const latest=a.raw();
 if(trigger==='hide')b.hide();
 if(trigger==='pause')b.elements.get('pause').click();
 b.step(trigger==='timer'?4000:10);
 assert(b.raw()===latest,`${trigger} must preserve the other tab's card`);
 b.step();assert.equal(b.elements.get('phase').textContent,'일시정지');
 assert.equal(b.elements.get('notice').textContent,conflict);
 const encounter=b.elements.get('game').dataset.phase;
 b.elements.get('pause').click();for(const id of ['speed','skip','hold'])b.elements.get(id).click();
 for(const card of b.elements.get('cards').children)card.click();
 b.step(4000);b.step(4000);b.hide();b.step();
 assert.equal(b.elements.get('game').dataset.phase,encounter,'a conflicted tab must not advance');
 assert.equal(b.elements.get('phase').textContent,'일시정지');
 assert(b.raw()===latest);assert.equal(b.elements.get('notice').textContent,conflict);
 b.elements.get('new').click();b.step();
 if(trigger!=='storage')a.elements.get('pause').click();
 a.step();
 assert.equal(b.record().phase,'READY');assert.doesNotMatch(b.elements.get('notice').textContent,/다른 탭/);
 assert.equal(a.elements.get('notice').textContent,conflict);
 b.elements.get('speed').click();assert.equal(b.record().speed,2);
 console.log(`PASS main.js stale tab (${trigger}) preserves card → new match takes over`);
}
{
 const shared=sharedStorage(false),a=await screen(null,{},shared);
 a.elements.get('begin').click();a.step();
 const b=await screen(null,{},shared);
 b.step();a.elements.get('speed').click();const older=a.raw();
 b.elements.get('new').click();b.storageEvent(older);b.step();
 assert.doesNotMatch(b.elements.get('notice').textContent,/다른 탭/,'a late event must not undo the takeover');
 b.elements.get('speed').click();assert.equal(b.record().speed,2);
 a.storageEvent(b.raw());a.step();assert.equal(a.elements.get('notice').textContent,conflict);
 console.log('PASS main.js late storage event keeps the new match');
}
{
 const shared=sharedStorage(),a=await screen(null,{},shared);
 a.elements.get('begin').click();a.step();
 const b=await screen(null,{},shared);
 b.step();b.hide();assert.equal(b.writes,0,'restore and hide must never write');
 a.elements.get('speed').click();assert.equal(a.record().speed,2);
 console.log('PASS main.js idle restored tab leaves the active tab saving');
}
{
 const shared=sharedStorage(),a=await screen(null,{},shared);
 a.step();shared.data.delete(key);a.elements.get('speed').click();assert.equal(a.record().speed,2);
 const fixture=await screen(null,{},shared,'?fixture=attack'),outcome=await screen(null,{},shared,'?outcome=PASS');
 fixture.step();outcome.step();outcome.hide();
 assert(shared.data.has(key+'-attack'));assert.equal(outcome.writes,0);
 a.elements.get('speed').click();assert.equal(a.record().speed,4);
 console.log('PASS main.js deleted save is writable, fixture key stays separate and outcome never saves');
}

{
 const game=fixtureGame(rules,'switch',4);game.decide(command('switch_play'));
 const beat=game.resolution.beats.at(-1);
 assert(beat.eventTypes.includes('PASS_LOOSE'));
 beat.actorIds=beat.actorIds.slice(0,2);delete game.resolution.contests;
 const raw=game.snapshot(),ui=await screen(raw);ui.step();
 assert.match(ui.elements.get('notice').textContent,/손상.*내보내/);
 const button=ui.elements.get('export-prior');assert.equal(button.hidden,false);
 button.click();assert.equal(await ui.download(),raw);
 console.log('PASS main.js damaged loose pass offers the original record for export');
}

const damaged=JSON.parse(new DirectorMatch(rules).snapshot());delete damaged.state.ball;
for(const [name,fail,snapshot] of [['getItem',{get:true},null],['localStorage',{access:true},null],['setItem',{set:true},null],['JSON',{},'{oops'],['ball',{},JSON.stringify(damaged)]]){
 const ui=await screen(snapshot,fail),el=id=>ui.elements.get(id);
 ui.step();ui.step();assert.equal(el('welcome').hidden,false);
 if(snapshot!==null){
  assert.match(el('notice').textContent,/손상.*내보내.*새 경기/);assert.equal(el('export-prior').hidden,false);
  el('profile').onchange();ui.step(4000);assert.equal(ui.raw(),snapshot);
  el('export-prior').click();assert.equal(await ui.download(),snapshot);
 }else assert.match(el('notice').textContent,/저장/);
 el('new').click();ui.step();assert.equal(el('welcome').hidden,false);assert.equal(el('export-prior').hidden,true);
 el('begin').click();ui.step();ui.step();assert.equal(el('game').dataset.phase,'FLOW');
 if(fail.set){
  el('hold').click();ui.step();ui.step();assert.match(el('notice').textContent,/전달됨.*공간/);
  fail.set=false;el('speed').click();ui.step();assert.doesNotMatch(el('notice').textContent,/공간/);assert.equal(ui.record().phase,'PRESENT');
 }else if(snapshot===null){assert.match(el('notice').textContent,/저장/);assert.equal(ui.raw(),undefined);}
 else assert.equal(ui.record().phase,'FLOW');
 console.log(`PASS main.js ${name} failure → welcome → new match → FLOW`);
}

{
 const game=new DirectorMatch(rules,42);
 while(game.phase!=='HALFTIME')game.advancePhase();
 const ui=await screen(game.snapshot());ui.step(0);
 const saved=ui.raw();assert(ui.match.halftimeFlow);
 for(let i=0;i<3;i++){
  ui.step(0);assert(ui.match.snapshot()===saved,'redrawing halftime must preserve the saved match');
 }
 assert.equal(ui.writes,1);
 console.log('PASS main.js repeated HALFTIME frames preserve the first save');
}

for(const phase of ['FLOW','COMMAND','HALFTIME']){
 const game=new DirectorMatch(rules,42);
 while(game.phase!==phase)game.advancePhase();
 const ui=await screen(game.snapshot());
 ui.elements.get('pause').click();ui.step();
 const before=ui.writes,card=phase==='HALFTIME'?'screen_middle':'support_flank';
 ui.elements.get('cards').children.find(e=>e.dataset.card===card).click();
 const state=()=>[ui.match.phase,ui.match.records.length,ui.writes-before];
 const expected=['PRESENT',game.records.length+1,1];
 assert.deepEqual(state(),expected,phase+' click');
 ui.step();assert.deepEqual(state(),expected,phase+' first frame');
 console.log(`PASS main.js ${phase} click commits and saves once before the first frame`);
}

for(const phase of ['FLOW','COMMAND','HALFTIME']){
 const game=new DirectorMatch(rules,42);
 while(game.phase!==phase)game.advancePhase();
 const ui=await screen(game.snapshot());
 ui.elements.get('pause').click(); // Restored screens start paused.
 ui.step();
 const card=phase==='HALFTIME'?'screen_middle':'support_flank';
 ui.elements.get('cards').children.find(e=>e.dataset.card===card).click();
 assert.equal(ui.record().phase,'PRESENT',`${phase} click must immediately commit`);
 assert.equal(ui.record().inputLog.at(-1).command.id,card);
 const count=ui.record().records.length;
 ui.elements.get('cards').children.find(e=>e.dataset.card===card).click();
 assert.equal(ui.record().records.length,count,'duplicate click must not resolve again');
 ui.frames.length=0;
 for(let i=0;i<400;i++){ui.step();if(ui.frames.at(-1).kind==='FLOW')break;}
 const cuts=ui.frames.map(f=>f.cut).filter((cut,i,a)=>i===0||cut!==a[i-1]);
 assert.deepEqual(cuts,['directive','movement','opponent','ours','ball','result','ADVANCE','run'],`${phase} must execute the full montage and return to running`);
 assert.match(ui.frames[0].text,new RegExp(CARDS[card].name));
 console.log(`PASS main.js ${phase} click → directive → movement → opponent → ours → ball → result → running`);
}

for(const phase of ['FLOW','COMMAND']){
 const game=new DirectorMatch(rules,42);
 while(game.phase!==phase)game.advancePhase();
 const ui=await screen(game.snapshot());ui.step();
 assert.equal(ui.elements.get('left')['aria-pressed'],true);
 ui.elements.get('right').click();
 const restored=await screen(ui.raw());restored.step();
 assert.equal(restored.elements.get('right')['aria-pressed'],true,phase+' must restore the selected side');
 restored.elements.get('pause').click();restored.elements.get('hold').click();restored.step();
 restored.elements.get('skip').click();for(let i=0;i<3;i++)restored.step(100);
 assert.equal(restored.elements.get('game').dataset.phase,'FLOW');
 assert.equal(restored.elements.get('left')['aria-pressed'],true);
 console.log(`PASS main.js ${phase} restores side until the next FLOW`);
}
{
 const ui=await screen();ui.elements.get('slice').click();ui.elements.get('begin').click();ui.step();
 const restored=await screen(ui.raw());restored.step();restored.elements.get('pause').click();
 for(let i=0;i<380;i++)restored.step(100);
 assert.equal(restored.record().state.encounterIndex,3);
 assert.equal(restored.elements.get('phase').textContent,'일시정지');
 const resumed=await screen(restored.raw());resumed.elements.get('pause').click();resumed.step();
 assert.equal(resumed.elements.get('phase').textContent,'상황 관찰');
 console.log('PASS main.js restored slice pauses once after three encounters');
}
{
 const game=fixtureGame(rules,'defence'),record=JSON.parse(game.snapshot());
 delete record.view;
 for(const snapshot of [record,{...record,view:{side:'unknown',slice:'false'}}]){
  const ui=await screen(JSON.stringify(snapshot));ui.step();
  assert.equal(ui.elements.get('right')['aria-pressed'],true);
  ui.elements.get('speed').click();assert.deepEqual(ui.record().view,{side:'right',slice:false});
 }
 console.log('PASS main.js missing or invalid view uses ball side and normal play');
}

{
 const game=fixtureGame(rules,'defence');
 assert.equal(game.queue(command('press_flank','right')),null);
 const ui=await screen(game.snapshot());ui.step();ui.elements.get('left').click();ui.step();
 assert.match(ui.elements.get('notice').textContent,/공이 있는 측면/);
 assert.deepEqual(ui.record().pending,command('press_flank','right'));
 assert.equal(ui.elements.get('right')['aria-pressed'],true);
 console.log('PASS main.js rejected side change preserves the reserved side');
}
{
 const game=new DirectorMatch(rules,42);
 game.advancePhase();game.replayInputs=[{encounterId:1,command:command('switch_play','right')}];
 const ui=await screen(game.snapshot()),el=id=>ui.elements.get(id);
 ui.step();
 assert(el('left').disabled&&el('right').disabled&&el('hold').disabled);
 ui.press('ArrowRight');ui.press('Enter');ui.press('Escape');ui.step();
 assert.equal(el('left')['aria-pressed'],true);assert.equal(ui.record().records.length,0);
 el('pause').click();const before=ui.writes;
 for(let i=0;i<27;i++)ui.step(100);
 assert.deepEqual([el('game').dataset.phase,ui.writes-before],['FLOW',0]);
 ui.step(100);
 assert.deepEqual([el('game').dataset.phase,ui.record().phase,ui.writes-before],['PRESENT','PRESENT',1]);
 console.log('PASS main.js replay commits and saves on the first COMMAND frame');
 assert.equal(ui.reasonCalls,0);
 assert.deepEqual(ui.record().inputLog,game.replayInputs);assert.equal(el('right')['aria-pressed'],true);
 console.log('PASS main.js replay locks side controls and follows the recorded side');
}
{
 const ui=await screen();ui.step();assert.equal(ui.reasonCalls,0);
 for(let i=0;i<3;i++)ui.elements.get('begin').click();
 ui.press('Enter');ui.press('Escape');
 assert.equal(ui.record().phase,'FLOW');assert.equal(ui.record().records.length,0);
 ui.step();ui.elements.get('new').click();ui.press('Escape');ui.step();
 assert.equal(ui.elements.get('notice').textContent,'','stale enabled hold must ignore READY');
 console.log('PASS main.js repeated start enters FLOW once before render');
}
for(const phase of ['FLOW','COMMAND','HALFTIME']){
 const game=new DirectorMatch(rules,42);
 while(game.phase!==phase)game.advancePhase();
 let expected;
 for(const key of ['hold','Enter','Escape']){
  const ui=await screen(game.snapshot());ui.step();
  if(key==='hold')ui.elements.get('hold').click();else ui.press(key);
  const {phase:next,inputLog,records}=ui.record();
  assert.equal(next,'PRESENT',phase+' '+key);assert.equal(inputLog.at(-1).command.id,'hold');
  expected??={inputLog,records};assert.deepEqual({inputLog,records},expected);
  ui.press('Escape');ui.press('Enter');ui.step();
  const notice=ui.elements.get('notice').textContent;
  ui.press('Escape');ui.press('Enter');ui.step();
  assert.equal(ui.elements.get('notice').textContent,notice);assert.equal(ui.record().records.length,records.length);
 }
 console.log(`PASS main.js ${phase} hold, Enter and Escape agree and PRESENT ignores shortcuts`);
}
{
 const game=new DirectorMatch(rules,42);game.advancePhase();game.advancePhase();
 const ui=await screen(game.snapshot());ui.step();
 const card=ui.elements.get('cards').children.find(e=>e.dataset.card==='support_flank');
 const link=ui.document.createElement('a');let clicks=0;link.onclick=()=>clicks++;
 link.focus();ui.press('Enter');assert.equal(clicks,1);assert.equal(ui.record().records.length,0);
 card.focus();ui.press('Enter',{repeat:true});assert.equal(ui.record().records.length,0);
 ui.press('Enter');assert.equal(ui.record().inputLog[0].command.id,'support_flank');assert.equal(ui.document.activeElement,card);
 const mouse=await screen(game.snapshot());mouse.step();
 mouse.elements.get('cards').children.find(e=>e.dataset.card==='support_flank').click(1);
 assert.equal(mouse.document.activeElement,null);
 mouse.step();mouse.elements.get('pause').click();mouse.elements.get('skip').click();
 for(let i=0;i<3;i++)mouse.step(100);
 mouse.press('Enter');assert.equal(mouse.record().inputLog[1].command.id,'hold');
 console.log('PASS main.js keyboard Enter activates only the focused card and mouse releases focus');
}
{
 const ui=await screen();ui.elements.get('begin').click();ui.step();
 const before=ui.writes;
 for(const modifier of ['repeat','ctrlKey','metaKey','altKey'])for(const key of [' ','ArrowRight','1','Enter','Escape'])ui.press(key,{[modifier]:true});
 assert.equal(ui.writes,before);
 ui.press(' ');assert(ui.record().paused);ui.press('ArrowRight');assert.equal(ui.record().view.side,'right');
 ui.press('ArrowLeft');ui.press('1');assert.deepEqual(ui.record().inputLog[0].command,command('support_flank'));
 console.log('PASS main.js ignores repeats and modifiers while Space, arrows and numbers work');
}

{
 const game=playUntil(rules,42,2,22);
 const ui=await screen(game.snapshot()),labels={};
 ui.elements.get('pause').click();
 for(let i=0;i<100;i++){
  ui.step(50);
  const frame=ui.frames.at(-1);
  if(frame.cut==='result'||frame.kind==='ADVANCE'||frame.kind==='FLOW'){
   labels[frame.kind==='FLOW'?'FLOW':frame.cut]=ui.elements.get('possession').textContent;
  }
  if(frame.kind==='FLOW')break;
 }
 const recovery=ui.record().flow.events.find(e=>e.type==='LOOSE_RECOVERY');
 assert.equal(recovery.actorId,'A9');
 assert.deepEqual(labels,{result:'공 경합 중',ADVANCE:'공 경합 중',FLOW:'청해 공격'});
 console.log('PASS loose ball stays unclaimed through ADVANCE until recovery in FLOW');
}

{
 let shown;const projection=DirectorMatch.prototype.projection;
 DirectorMatch.prototype.projection=function(){shown=this;return projection.call(this);};
 const setups=[['?outcome=GOAL',outcomeGame(rules,'GOAL')],['?outcome=TACKLE',outcomeGame(rules,'TACKLE')],['?fixture=attack',fixtureGame(rules,'attack')]];
 for(const [search,reference] of setups){
  const saved=new DirectorMatch(rules,9).snapshot(),shared=sharedStorage(),location={search};
  const ui=await screen(saved,{},shared,search,location),el=id=>ui.elements.get(id);
  const finish=()=>{for(let i=0;i<9000&&shown.phase!=='REVIEW';i++)ui.step(100);assert.equal(shown.phase,'REVIEW',search);return shown;};
  const start=JSON.stringify(reference.flow.snapshot);
  while(reference.phase!=='REVIEW')reference.advancePhase();
  ui.step();assert.equal(el('new').textContent,'일반 경기로');
  el('pause').click();let done=finish();assert.equal(done.resultHash(),reference.resultHash(),search);
  const log=JSON.stringify(done.inputLog);
  for(let i=0;i<2;i++){
   el('replay').click();ui.step();done=finish();
   assert.equal(done.resultHash(),reference.resultHash(),search+' replay');assert.equal(JSON.stringify(done.inputLog),log);
  }
  el('retry').click();ui.step();assert.equal(el('welcome').hidden,true);
  assert.equal(JSON.stringify(shown.flow.snapshot),start,search+' retry');
  el('new').click();assert.equal(location.href,'director.html');assert.equal(ui.raw(),saved);
 }
 DirectorMatch.prototype.projection=projection;
 const ui=await screen();ui.step();assert.equal(ui.elements.get('new').textContent,undefined);
 console.log('PASS a judged scene replays from its own start and leaves for the saved match');
}

{
 for(const reduced of [false,true]){
  const game=new DirectorMatch(rules,1);while(game.records.length<24)game.advancePhase();
  const team=game.resolution.beats.at(-1).from.possessionTeam;
  assert(game.resolution.beats.at(-1).eventTypes.includes('PASS_LOOSE'));
  const ui=await screen(game.snapshot()),labels={};
  ui.elements.get('reduced').checked=reduced;ui.elements.get('pause').click();
  for(let i=0;i<200&&ui.frames.at(-1)?.kind!=='ADVANCE';i++){
   ui.step(25);const frame=ui.frames.at(-1);
   if(frame.kind!=='ADVANCE')(labels[frame.cut]??=new Set()).add(ui.elements.get('possession').textContent);
  }
  const before=team==='A'?'청해 공격':'홍림 공격';
  for(const cut of ['directive','movement','opponent','ours','ball'])assert.deepEqual([...labels[cut]],[before],cut);
  assert.deepEqual([...labels.result],['공 경합 중']);
 }
 console.log('PASS possession stays with the passer until the result cut');
}

{
 const ui=await screen(),el=id=>ui.elements.get(id);
 el('begin').click();ui.step();el('left').click();
 let snapshots=0;const {match}=ui,original=match.snapshot;
 match.snapshot=function(){snapshots++;return original.call(this);};
 for(let i=0;i<5;i++){el('left').click();ui.press('ArrowLeft');}
 assert.equal(snapshots,0);
 el('right').click();assert.equal(snapshots,1);assert.equal(ui.record().view.side,'right');
 console.log('PASS choosing the selected side again does not serialize the match');
}
{
 const fail={},ui=await screen(null,fail),el=id=>ui.elements.get(id);
 el('begin').click();ui.step();fail.set=true;el('left').click();el('right').click();fail.set=false;
 el('right').click();assert.equal(ui.record().view.side,'right');
 console.log('PASS choosing the selected side again retries a failed save');
}
