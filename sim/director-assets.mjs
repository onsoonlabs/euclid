import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {ScenePlayer} from '../js/ui/scene-player.js';
import {DirectorMatch,presentationCuts} from '../js/director/match.js';
import {outcomeGame} from '../js/director/fixtures.js';
import {CARDS} from '../js/director/cards.js';
const root=new URL('../',import.meta.url),manifest=JSON.parse(await readFile(new URL('assets/director/manifest.json',root))),rules=JSON.parse(await readFile(new URL('data/director/rules.json',root)));
const actual=(await readdir(new URL('assets/director/',root))).filter(x=>x.endsWith('.webp'));
assert.equal(Object.keys(manifest.assets).length,25);assert.equal(actual.length,25);
function webpSize(raw){assert.equal(raw.toString('ascii',0,4),'RIFF');assert.equal(raw.toString('ascii',8,12),'WEBP');const type=raw.toString('ascii',12,16);if(type==='VP8X')return [1+raw.readUIntLE(24,3),1+raw.readUIntLE(27,3)];if(type==='VP8L'){assert.equal(raw[20],0x2f);const bits=raw.readUInt32LE(21);return [1+(bits&0x3fff),1+((bits>>>14)&0x3fff)];}assert.equal(type,'VP8 ');assert.equal(raw.toString('hex',23,26),'9d012a');return [raw.readUInt16LE(26)&0x3fff,raw.readUInt16LE(28)&0x3fff];}
for(const [id,a] of Object.entries(manifest.assets)){const raw=await readFile(new URL(a.path,root));assert.equal(createHash('sha256').update(raw).digest('hex'),a.sha256,id);assert.deepEqual(webpSize(raw),[a.width,a.height],id);assert.equal(raw.length,a.bytes);}
const originals=new Set();
for(const [id,{original:o}] of Object.entries(manifest.assets)){
  assert(o?.path,`${id}: missing original PNG`);assert(!originals.has(o.path),`${o.path}: duplicate original`);originals.add(o.path);
  const raw=await readFile(new URL(o.path,root));
  assert(raw.length>=24&&raw.toString('hex',0,16)==='89504e470d0a1a0a0000000d49484452',`${o.path}: PNG IHDR`);
  assert.deepEqual([raw.readUInt32BE(16),raw.readUInt32BE(20)],[o.width,o.height],`${o.path}: dimensions`);
  if(o.bytes!==undefined)assert.equal(raw.length,o.bytes,`${o.path}: bytes`);
  assert.equal(createHash('sha256').update(raw).digest('hex'),o.sha256,`${o.path}: SHA-256`);
}
for(const id of rules.enabledCards){assert(CARDS[id]);assert(manifest.assets[CARDS[id].art]);}
const sources=await Promise.all(['match','presentation','cards','passing','resolve','scenario'].map(x=>readFile(new URL(`js/director/${x}.js`,root),'utf8')));
for(const key of Object.keys(rules))assert(sources.some(x=>x.includes(`rules.${key}`)),`unused rules key ${key}`);
for(const file of ['director.html','director-lab.html']){const html=await readFile(new URL(file,root),'utf8');for(const m of html.matchAll(/(?:src|href)="([^"#?:]+)"/g))await readFile(new URL(m[1],root));}
console.log('PASS 25 original PNG and 25 WebP hashes/dimensions, 6 card images, rules consumers, HTML entries');

const originalFetch=globalThis.fetch;
try{
 for(const fetch of [async()=>{throw new TypeError('offline');},async()=>new Response('{"assets":{}}',{status:404}),async()=>new Response('{'),async()=>new Response('{}')]){
  globalThis.fetch=fetch;
  let failures=0;
  const scene=new ScenePlayer(null,null,()=>failures++);
  await scene.load();assert.deepEqual(scene.manifest,{assets:{}});assert.equal(failures,1);
 }
}finally{globalThis.fetch=originalFetch;}
console.log('PASS ScenePlayer handles offline, HTTP error, invalid JSON and missing assets once');

const requested=[],originalImage=globalThis.Image;
try{
 globalThis.fetch=async()=>new Response(JSON.stringify(manifest));
 globalThis.Image=class{set src(path){requested.push(path);this.onload();}};
 await new ScenePlayer(null,null,assert.fail).load();
}finally{globalThis.fetch=originalFetch;if(originalImage)globalThis.Image=originalImage;else delete globalThis.Image;}
const scenePaths=Object.values(manifest.assets).filter(a=>a.kind!=='card').map(a=>a.path);
assert.equal(new Set(requested).size,requested.length);
assert.deepEqual(scenePaths.filter(path=>!requested.includes(path)).sort(),
 ['striker-recover','defender-recover','coach-blue-command','coach-red-command'].map(name=>manifest.assets[name].path).sort());
const wanted=new Set();

const ctx=new Proxy({},{get:()=>()=>{}}),canvas={dataset:{},parentElement:{querySelector:()=>null},getContext:()=>ctx};
const scene=new ScenePlayer(canvas,canvas),game=new DirectorMatch(rules,42);
scene.context=()=>({ctx,w:960,h:540});scene.silhouette=canvas;
scene.images=new Proxy({},{get:(images,name)=>{wanted.add(name);}});
for(const phase of ['READY','FLOW','COMMAND']){
 assert.equal(game.phase,phase);scene.draw(game.projection());
 if(phase==='FLOW'){game.remaining=0;scene.draw(game.projection());}
 game.advancePhase();
}
for(const kind of ['PASS','INTERCEPT','CARRY','TACKLE','GOAL','SAVE','MISS']){
 const g=outcomeGame(rules,kind);
 for(const cut of presentationCuts(g.resolution))scene.draw({...cut,t:.5});
 g.advancePhase();scene.draw(g.projection());
}
for(const kind of ['HALFTIME','REVIEW'])scene.draw({...game.projection(),kind,cut:kind});
for(const team of ['A','B'])for(const id of [team+'1',team+'9'])for(const kind of ['PASS','CARRY','SAVE'])for(const cut of ['ours','opponent','result']){
 const frame=game.projection();scene.draw({...frame,kind,cut,actorIds:[id],attackingActor:true,to:{...frame.to,ball:{...frame.to.ball,ownerId:id}}});
}
assert.deepEqual([...wanted].map(name=>manifest.assets[name].path).sort(),requested.sort());
console.log('PASS ScenePlayer requests exactly the images it draws');
console.log('PASS ScenePlayer draws match phases and all seven outcome sequences without images');
