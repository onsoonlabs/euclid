import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createMatch, tick, tickUntil } from '../js/game/match.js';

const load = name => JSON.parse(readFileSync(new URL('../data/' + name + '.json', import.meta.url), 'utf8'));
const cfg = load('engine'), com = load('commentary');
// 박스 안에서 바로 태클을 시도하게 하고 반칙과 PK 결과는 엔진에 맡긴다.
cfg.action.turnoverBase = 30;
com.event.save = ['PK 선방'];   // PK 선언도 kind가 save이므로 선방 문구만 구분한다.
let saved, scored;
for (let seed = 1; seed <= 200 && !(saved && scored); seed++) {
  const s = createMatch(seed, cfg, com);
  tickUntil(s, m => m.phase === 'IN_PLAY');
  const team = s.possessionTeamId, x = s.attackDirection[team] * 40;
  const defender = Object.values(s.players).find(p => p.teamId !== team && p.role !== 'GK');
  s.players[s.ball.carrierId].position = { x, z: 0 };
  defender.position = { x, z: 0 };
  s.ball.position = { x, y: 0, z: 0 };
  tick(s);
  const shot = s.eventLog.find(e => e.type === 'SHOT' && e.pk);
  if (!shot) continue;
  const saves = s.eventLog.filter(e => e.type === 'SAVE');
  if (saves.length) saved = { s, saves, team };
  if (s.eventLog.some(e => e.type === 'GOAL')) scored = s.stats.xg[team];
}
assert.ok(saved && scored !== undefined, 'PK 선방·득점 모두 발생');
const { s, saves, team } = saved;
assert.equal(saves.length, 1);
const gk = s.players[saves[0].by];
assert.ok(saves[0].pk && saves[0].team === gk.teamId && gk.role === 'GK');
assert.equal(s.ball.carrierId, gk.id);
assert.equal(s.possessionTeamId, gk.teamId);
assert.equal(s.stats.onTarget[team], 1);
assert.equal(s.feed.filter(e => e.text === 'PK 선방').length, 1);
assert.equal(s.stats.xg[team], scored);
assert.ok(Math.abs(scored - 0.51446) < 0.00001);
console.log('PASS PK 선방 1건·GK 소유·유효슈팅 1회·중계 1건·선방과 득점의 xG 일치');
