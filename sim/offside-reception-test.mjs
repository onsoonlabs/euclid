import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createMatch, SIM_DT, tick } from '../js/game/match.js';
import { launchCross, launchPass, launchShot, stepBallPhysics } from '../js/game/ball.js';
import { isOffside, stepPlay } from '../js/game/decide.js';

const cfg = JSON.parse(readFileSync(new URL('../data/engine.json', import.meta.url)));
const from = { x: 0, z: 0 }, to = { x: 40, z: 0 };
function scene(kick = launchCross) {
  const s = createMatch(1, cfg), b = s.ball;
  const players = Object.values(s.players);
  for (const p of players) p.position = { x: -45, z: 30 };
  const [, passer, off, mate] = players.filter(p => p.teamId === 'A');
  const [gk, def] = players.filter(p => p.teamId === 'B');
  gk.position = { x: 51, z: 0 }; def.position = { x: 35, z: 12 };
  off.position = { x: 38, z: 4 }; mate.position = { x: 30, z: 6 };
  kick(b, from, to, mate.id, 'A', passer.id, cfg.ball);
  // AI의 패스 선택과 분리해 출발 시점의 기록을 구성한다.
  const ids = {};
  for (const p of [off, mate]) if (isOffside(s, p, 'A')) ids[p.id] = { ...p.position };
  b._offside = { team: 'A', ids };
  return { s, b, off, mate, def, passer };
}

function receive(s, player, foul = false) {
  const b = s.ball;
  for (let i = 0; i < 90 && b.mode !== 'LOOSE'; i++) assert.equal(stepBallPhysics(b, SIM_DT, cfg), null);
  assert.equal(b.mode, 'LOOSE');
  player.position = { x: b.position.x, z: b.position.z };
  stepPlay(s, 0);  // 재개 선수가 움직이기 전 위치를 확인한다.
  assert.deepEqual(s.eventLog.filter(e => e.type === 'OFFSIDE').map(e => e.team), foul ? ['A'] : []);
  assert.equal(b.mode, 'CONTROLLED');
  assert.equal(b._offside, null);
  if (foul) {
    assert.equal(s.players[b.carrierId].teamId, 'B');
    assert.deepEqual(s.players[b.carrierId].position, { x: 38, z: 4 });
  } else assert.equal(b.carrierId, player.id);
}

for (const kick of [launchCross, launchPass]) {
  const { s, off } = scene(kick);
  receive(s, off, true);
}
for (const key of ['mate', 'def']) {
  const play = scene();
  receive(play.s, play[key]);  // 출발 때 온사이드였던 동료가 라인을 넘어 받거나 수비수가 먼저 잡는다.
}
for (const kick of [launchPass, launchCross, launchShot]) {
  const { s, b, off, passer } = scene();
  if (kick === launchShot) kick(b, from, to, 'A', passer.id, cfg.ball);
  else kick(b, from, to, off.id, 'A', passer.id, cfg.ball);
  assert.equal(b._offside, null);
  b.mode = 'LOOSE'; b.velocity = { x: 0, y: 0, z: 0 };
  receive(s, off);
}
{
  const { s, b, off } = scene();
  b.position.z = 35;
  stepPlay(s, SIM_DT);
  assert.equal(s.eventLog.at(-1).kind, 'throw');
  assert.equal(b._offside, null);
  b.mode = 'LOOSE'; b.carrierId = b.ownerId = null;
  b.position = { x: 20, y: 0, z: 0 };
  receive(s, off);
}
{
  const { s, b } = scene();
  s.phase = 'IN_PLAY'; s.halfSeconds = SIM_DT;
  tick(s);
  assert.equal(s.phase, 'HALFTIME');
  assert.equal(b._offside, null);
}
console.log('PASS offside reception');
