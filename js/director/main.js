import { DirectorMatch } from './match.js';
import { createMatchStorage } from './storage.js';
import { CARDS,command,cardButtonReason } from './cards.js';
import { stats } from './resolve.js';
import {distance} from './state.js';
import { ScenePlayer } from '../ui/scene-player.js';
import { fixtureGame,fixtureStart,FIXTURES,outcomeGame,outcomeStart } from './fixtures.js';
const fixture=new URLSearchParams(location.search).get('fixture');
const $=id=>document.getElementById(id), storageKey='euclid-director-1'+(fixture?'-'+fixture:'');
const phases={READY:'경기 준비',FLOW:'상황 관찰',COMMAND:'지시 선택',PRESENT:'경기 진행',ADVANCE:'다음 전개',HALFTIME:'하프타임',REVIEW:'경기 종료'};
try {
 const response=await fetch('data/director/rules.json');if(!response.ok)throw new Error('경기 규칙을 불러오지 못했습니다.');const rules=await response.json();
 let game=new DirectorMatch(rules,42),cardKey='',lastPhase='',lastTime=performance.now(),lastSave=0,notice='',pauseNotice='',assetNotice='',incompatibleRecord=null,sceneStart=null;
 const outcome=new URLSearchParams(location.search).get('outcome');
 const storage=createMatchStorage(()=>localStorage,storageKey,()=>{game.paused=true;}),stored=storage.read();
 if(!outcome)window.addEventListener('storage',event=>{if(event.key===storageKey)storage.recheck();});
 function showOutcome(kind){game=outcomeGame(rules,kind);sceneStart=seed=>outcomeStart(rules,kind,seed);pauseNotice='고정 시드의 판정 장면입니다. 재개 또는 결과 스킵으로 계속하세요.';}
 if(outcome)showOutcome(outcome);
 else if(fixture&&FIXTURES[fixture]){game=fixtureGame(rules,fixture);sceneStart=seed=>fixtureStart(rules,fixture,seed);pauseNotice=FIXTURES[fixture].title;}
 else if(stored!==null){try{game=DirectorMatch.restore(stored,rules);pauseNotice='저장된 경기입니다. 재개하면 이어집니다.';}catch(error){notice=error.message;incompatibleRecord=stored;game.paused=true;}}
 function syncProfile(){$('profile').value=game.state.profile;}
 syncProfile();
 if(!outcome&&!FIXTURES[fixture]&&stored!==null&&incompatibleRecord===null)storage.restored(game.snapshot());
 function missingArt(){assetNotice='일부 그림을 불러오지 못해 기본 표시로 진행합니다.';}
 const scene=new ScenePlayer($('scene'),$('radar'),missingArt);await scene.load();
 $('reduced').checked=matchMedia('(prefers-reduced-motion: reduce)').matches;
 if(outcome){$('inspection').hidden=false;for(const [id,name] of Object.entries({PASS:'패스 연결',INTERCEPT:'패스 차단',CARRY:'돌파 성공',TACKLE:'돌파 실패',GOAL:'골',SAVE:'선방',MISS:'빗나감'})){const o=document.createElement('option');o.value=id;o.textContent=name;$('outcome-select').append(o);}$('outcome-select').value=outcome;$('outcome-select').onchange=()=>{showOutcome($('outcome-select').value);syncProfile();lastPhase='';};}
 let savedPhase='';
 function save(claim=false){
   if(outcome||incompatibleRecord!==null||storage.conflicted&&!claim)return;
   if(storage.write(game.snapshot(),claim))savedPhase=game.phase;
 }
 function restart(seed,profile=$('profile').value,replayInputs=null,slice=false){game=sceneStart?.(seed)??new DirectorMatch(rules,seed,profile);game.replayInputs=replayInputs;syncProfile();cardKey='';lastPhase='';notice=pauseNotice='';game.view.slice=slice;incompatibleRecord=null;save(true);}
 function queue(id,selectedSide=game.view.side){if(game.replayInputs||storage.conflicted)return;const error=game.decide(command(id,selectedSide),crypto.randomUUID());pauseNotice='';notice=error??`${CARDS[id].name} 확정. 결과를 확인하세요.`;save();return error;}
 // Keep both sets mounted: no-store must not turn possession changes into image downloads.
 $('cards').replaceChildren(...rules.enabledCards.map(id=>{const c=CARDS[id],path=scene.manifest.assets[c.art]?.path,button=document.createElement('button'),i=rules.enabledCards.filter(key=>CARDS[key].kind===c.kind).indexOf(id);button.className='card';button.dataset.card=id;button.setAttribute('aria-label',c.name);button.setAttribute('aria-describedby',`card-detail-${id}`);if(c.art&&!path)missingArt();button.innerHTML=`${path?`<img class="art" src="${path}" alt="">`:'<div class="symbol">↗</div>'}<span class="key">${i+1}</span><span class="copy"><strong>${c.name}</strong><small id="card-detail-${id}">${c.detail}</small></span>`;const image=button.querySelector('img');if(image)image.onerror=()=>{const symbol=document.createElement('div');symbol.className='symbol';symbol.textContent='↗';image.replaceWith(symbol);missingArt();};button.onclick=()=>queue(id);return button;}));
 function resumeBlocked(){return storage.conflicted||incompatibleRecord!==null;}
 $('pause').onclick=()=>{if(resumeBlocked())return;game.paused=!game.paused;pauseNotice='';save();};
 $('speed').onclick=()=>{game.speed=game.speed===4?1:game.speed*2;save();};
 $('skip').onclick=()=>{if(game.skip())pauseNotice='';save();};
 if(sceneStart)$('new').textContent='일반 경기로';
 $('new').onclick=()=>{if(sceneStart)location.href='director.html';else restart((Date.now()>>>0)||1);};
 $('begin').onclick=()=>{if(game.phase!=='READY')return;incompatibleRecord=null;game.state.profile=$('profile').value;game.paused=false;game.advancePhase();save(true);};
 $('profile').onchange=()=>{if(game.phase==='READY'){game.state.profile=$('profile').value;save();}};
 $('slice').onclick=()=>{restart(42,$('profile').value,null,true);};
 function canHold(){return ['FLOW','COMMAND','HALFTIME'].includes(game.phase)&&!game.replayInputs&&!storage.conflicted;}
 $('hold').onclick=()=>{if(canHold())queue('hold');};
 $('continue').onclick=()=>{if(game.phase==='HALFTIME'){game.advancePhase();game.paused=false;save();}};
 function setSide(value){if(game.replayInputs)return;if(game.pending.id!=='hold'&&['FLOW','COMMAND','HALFTIME'].includes(game.phase))queue(game.pending.id,value);else{if(game.view.side===value&&!storage.notice)return;game.view.side=value;save();}}
 $('left').onclick=()=>setSide('left');$('right').onclick=()=>setSide('right');
 $('retry').onclick=()=>{if(game.phase!=='REVIEW')return;restart(game.state.seed,game.state.profile);if(sceneStart)game.advancePhase();};
 $('replay').onclick=()=>{
   if(game.phase!=='REVIEW')return;
   restart(game.state.seed,game.state.profile,structuredClone(game.inputLog));game.advancePhase();save();
 };
 function downloadRecord(raw){const url=URL.createObjectURL(new Blob([raw],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download=`euclid-${game.state.seed}.json`;a.click();URL.revokeObjectURL(url);}
 $('export').onclick=()=>downloadRecord(game.snapshot());$('export-prior').onclick=()=>downloadRecord(incompatibleRecord);
 document.addEventListener('visibilitychange',()=>{if(document.hidden){game.paused=true;save();}lastTime=performance.now();});
 document.addEventListener('click',event=>{if(event.detail>0)event.target.closest('button')?.blur();});
 document.addEventListener('keydown',event=>{
   if(['INPUT','SELECT','TEXTAREA'].includes(event.target.tagName))return;
   if(event.repeat){if(event.key==='Enter'||event.code==='Space')event.preventDefault();return;}
   if(event.ctrlKey||event.metaKey||event.altKey)return;
   if(event.key==='Enter'&&['BUTTON','A'].includes(event.target.tagName))return;
   if(event.code==='Space'){event.preventDefault();$('pause').click();}
   if(event.key==='Enter'||event.key==='Escape')$('hold').click();
   if(event.key==='ArrowLeft')setSide('left');if(event.key==='ArrowRight')setSide('right');
   const n=Number(event.key);if(n>=1&&n<=3)$('cards').querySelectorAll('.card:not([hidden])')[n-1]?.click();
 });
 function advanceTime(now) {
   const elapsed=Math.min(.1,(now-lastTime)/1000);lastTime=now;if(resumeBlocked())game.paused=true;game.tick(elapsed);
   if(game.view.slice&&game.state.encounterIndex===3&&game.phase==='FLOW'){game.paused=true;game.view.slice=false;pauseNotice='첫 세 국면이 끝났습니다. 재개하면 한 경기를 계속합니다.';save();}
 }
 function preparePhase() {
   if(game.phase==='COMMAND'&&game.replayInputs)game.replayStep();
   if(game.phase==='HALFTIME')game.prepareHalftimeFlow();
 }
 function finishPhaseEntry() {
   lastPhase=game.phase;
   if(game.phase==='FLOW'){notice='';if(!game.paused)pauseNotice='';}
   if(game.phase==='PRESENT')notice=`${CARDS[game.resolution.committedCommand.id].name} 전달됨. 결과를 확인하세요.`;
   // Inputs may have saved this phase already. HALFTIME also needs its prepared flow.
   if(savedPhase!==game.phase||game.phase==='HALFTIME')save();
   if(['HALFTIME','REVIEW'].includes(game.phase))renderReview();
 }
 let cardReasons;
 function render(snapshot) {
   const {side}=game.view,projection=game.projection();
   $('caption').setAttribute('style','');
   if(projection.cut==='movement')$('caption').textContent=projection.text;
   const shown=scene.draw(projection,$('reduced').checked);
   $('game').dataset.phase=game.phase;$('game').dataset.encounter=String(game.state.encounterIndex);$('game').classList.toggle('paused',game.paused);
   $('score').textContent=`${shown.score.A} : ${shown.score.B}`;
   const sec=Math.floor(shown.matchSeconds);$('clock').textContent=`${shown.half===1?'전반':'후반'} ${String(Math.floor(sec/60)).padStart(2,'0')}:${String(sec%60).padStart(2,'0')}`;
   $('phase').textContent=game.paused?'일시정지':phases[game.phase];$('pause').textContent=game.paused?'재개':'일시정지';$('speed').textContent=game.speed+'×';$('skip').disabled=storage.conflicted||game.phase!=='PRESENT';
   $('pause').disabled=resumeBlocked();
   for(const id of ['speed','continue'])$(id).disabled=storage.conflicted;
   const revealed=game.phase!=='PRESENT'||projection.cut==='result',attacking=revealed?shown.possessionTeam:projection.from.possessionTeam;
   $('possession').textContent=revealed&&shown.ball.mode==='LOOSE'&&!game.state.restart?'공 경합 중':`${attacking==='A'?'청해':'홍림'} 공격`;
   const owner=shown.players.find(p=>p.id===shown.ball.ownerId),nearest=owner?shown.players.filter(p=>p.team!==owner.team&&p.role!=='GK').sort((a,b)=>distance(a.position,owner.position)-distance(b.position,owner.position))[0]:null;
   const live=owner&&nearest?`${Math.abs(owner.position.z)>14?'측면':'중앙'}에서 ${owner.team==='A'?'청해':'홍림'} ${owner.number}번 소유. 수비수까지 ${Math.round(distance(owner.position,nearest.position))}m.`:'';
   $('caption').textContent=game.phase==='FLOW'?live:projection.text;
   $('directive').hidden=projection.cut!=='directive';$('directive').textContent=projection.cut==='directive'?projection.text:'';
   $('export-prior').hidden=incompatibleRecord===null;
   $('welcome').hidden=game.phase!=='READY';$('review').hidden=game.phase!=='REVIEW'&&game.phase!=='HALFTIME';
   $('observation').textContent=game.phase==='FLOW'?live+' 상대의 준비 동작을 살펴보세요.':game.flow?.observation.text??'선수와 공의 위치를 여기에서 함께 확인합니다.';
   $('turn-label').textContent=game.phase==='COMMAND'?'누르면 바로 확정':game.phase==='FLOW'?'달리며 상황 확인':'지시 도착과 결과';
   $('timer').textContent=game.phase==='COMMAND'?`${Math.ceil(game.remaining)}초`:'';
   $('countdown').hidden=game.phase!=='COMMAND';$('countdown').value=game.phase==='COMMAND'?game.remaining:0;
   $('left').disabled=!!game.replayInputs;$('right').disabled=!!game.replayInputs;$('left').setAttribute('aria-pressed',side==='left');$('right').setAttribute('aria-pressed',side==='right');
   const displayed=['PRESENT','ADVANCE'].includes(game.phase)?game.resolution.committedCommand:game.pending;
   $('pending').textContent=CARDS[displayed.id].name;$('consequence').textContent=CARDS[displayed.id].cost;
   const selectable=canHold();$('hold').disabled=!selectable;
   const attack=snapshot.possessionTeam==='A',ids=rules.enabledCards.filter(id=>CARDS[id].kind===(attack?'attack':'defence'));
   const key=ids.join(',');if(cardKey!==key){cardKey=key;for(const button of $('cards').children)button.hidden=!ids.includes(button.dataset.card);}
   const intent=(game.halftimeFlow??game.flow)?.opponentIntent;
   if(selectable&&(cardReasons?.game!==game||cardReasons.snapshot!==snapshot||cardReasons.intent!==intent||cardReasons.side!==side)){
     const reasons=new Map(ids.map(id=>[id,cardButtonReason(snapshot,command(id,side),game)]));
     cardReasons={game,snapshot,intent,side,reasons};
   }
   const advice=game.flow&&['FLOW','COMMAND'].includes(game.phase)?game.flow.advice.id:null;
   $('advice').textContent=advice?`참모 제안 · ${CARDS[selectable&&cardReasons.reasons.get(advice)?'hold':advice].name}`:'';
   for(const button of $('cards').children){const id=button.dataset.card,reason=selectable&&!button.hidden?cardReasons.reasons.get(id):null;button.disabled=button.hidden||!!reason||!selectable;button.title=reason??CARDS[id].cost;button.setAttribute('aria-pressed',displayed.id===id);}
   $('seed-label').textContent=`경기 ${game.state.seed} · ${game.state.encounterIndex}국면`;
 }
 function renderReview() {
   const a=stats(game.state.eventLog,'A'),b=stats(game.state.eventLog,'B');$('result-title').textContent=game.phase==='HALFTIME'?'전반을 돌아봅니다.':`경기 종료 · ${game.state.score.A} : ${game.state.score.B}`;
   $('result-stats').textContent=`슛 ${a.shots}–${b.shots} · 유효슈팅 ${a.onTarget}–${b.onTarget} · 선방 ${a.saves}–${b.saves}`;
   $('review-events').replaceChildren(...game.records.slice(-6).map(r=>{const p=document.createElement('p');p.dataset.evidence=r.beats.at(-1).eventIds.join(',');p.textContent=`${r.encounterId}. ${CARDS[r.committedCommand.id].name} · ${r.appliedChanges.filter(c=>c.team==='A').length}명 이동. 관측: ${r.beats.at(-1).text}`;return p;}));
   $('continue').hidden=game.phase!=='HALFTIME';
   for(const id of ['replay','retry','export'])$(id).hidden=game.phase==='HALFTIME';
 }
 function renderNotice() {
   $('notice').textContent=storage.conflicted?'다른 탭에서 이 경기를 진행했습니다. 새로고침하면 최신 기록을 이어서 합니다.':[pauseNotice||notice,assetNotice,storage.notice].filter(Boolean).join(' ');
 }
 function loop(now) {
   advanceTime(now);
   if(lastPhase!==game.phase)preparePhase();
   render(game.commandSnapshot());
   // A save conflict can pause the match after the cards have been updated.
   if(lastPhase!==game.phase)finishPhaseEntry();
   renderNotice();
   if(!game.paused&&game.phase!=='REVIEW'&&now-lastSave>3000){save();lastSave=now;}requestAnimationFrame(loop);
 }
 requestAnimationFrame(loop);
} catch(error){$('caption').textContent=error.message;$('welcome').hidden=true;console.error(error);}
