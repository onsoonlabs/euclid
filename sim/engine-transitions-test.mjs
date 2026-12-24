import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createMatch, tick, SIM_DT } from '../js/game/match.js';
import { placeKickoff, stepPlay } from '../js/game/decide.js';
import { createRng } from '../js/game/rng.js';
import { anchorToWorld } from '../js/game/field.js';

const cfg = JSON.parse(readFileSync(new URL('../data/engine.json', import.meta.url)));
function playing() {
  const s = createMatch(42, cfg);
  tick(s); tick(s);   // 전반 B6 킥오프
  s._press = { A: 'A2' };
  s.players.B11.sentOff = true;
  for (const p of Object.values(s.players)) {
    p.position = { x: 3, z: 4 }; p.velocity = { x: 1, z: 2 };
    p._shape = { x: 5, z: 6 };
  }
  return s;
}

function formation(s, directions, taker) {
  assert.deepEqual(s.attackDirection, directions);
  assert.equal(s._press, null);
  for (const p of Object.values(s.players)) {
    const home = anchorToWorld(p.homeAnchor, directions[p.teamId]);
    const off = p.id === 'B11';
    assert.deepEqual(p.position, off ? { x: 3, z: 4 } : p.id === taker ? { x: 0, z: 0 } : home, p.id);
    assert.deepEqual(p.velocity, off ? { x: 1, z: 2 } : { x: 0, z: 0 }, p.id);
    assert.deepEqual(p._shape, off ? { x: 5, z: 6 } : null, p.id);
    assert.equal(p.hasBall, p.id === taker, p.id);
  }
}
function possession(s) {
  return [s.phase, s.possessionTeamId, s.ball.mode, s.ball.ownerId, s.ball.carrierId, s.rng.state];
}

for (const id of ['A2', 'B2']) {
  const s = playing(), changed = id === 'A2';
  s.clockSeconds = 12; s._seqPasses = 4; s._seqTarget = 8; s._possChangedAt = 2;
  s.players[id].position = { x: 0, z: 0 };
  Object.assign(s.ball, { mode: 'LOOSE', carrierId: null, position: { x: 0, y: 0, z: 0 }, _offside: { team: 'B', ids: {} } });
  const before = s.eventLog.length;
  stepPlay(s, SIM_DT);
  assert.deepEqual(possession(s), ['IN_PLAY', id[0], 'CONTROLLED', id, id, changed ? 1199730185 : 1831565855]);
  assert.deepEqual([s._seqPasses, s._seqTarget, s._possChangedAt], changed ? [0, 5, 12] : [4, 8, 2]);
  assert.deepEqual([s.players[id].hasBall, s.ball.lastTouchPlayerId, s.ball._offside], [true, id, null]);
  assert.deepEqual(s.eventLog.slice(before), changed ? [{ t: 12, half: 1, type: 'COLLECT', team: 'A', by: id }] : []);
}

const restart = playing();
for (const id of ['A2', 'B1', 'B11']) restart.players[id].position = { x: 0, z: 0 };   // 상대·GK·퇴장
restart.players.B4.position = { x: 1, z: 0 };
restart.ball._offside = { team: 'A', ids: {} };
restart.ball.position = { x: 3, y: 1, z: 4 };
placeKickoff(restart, 'B');
assert.deepEqual(possession(restart), ['IN_PLAY', 'B', 'CONTROLLED', 'B4', 'B4', 1831565855]);
assert.deepEqual([restart.players.B4.position, restart.players.B4.velocity], [{ x: 0, z: 0 }, { x: 0, z: 0 }]);
assert.deepEqual([restart.ball.position, restart.ball.velocity, restart.ball._offside], [{ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, null]);

// 물리에서 재개하면 즉시 반환하고, 소유 판정에서 재개하면 같은 틱의 캐리어 행동까지 반영한다.
function transition(s, events, x, z, draws) {
  const before = s.eventLog.length, rng = createRng(s.rng.state);
  for (let i = 0; i < draws; i++) rng.float();
  stepPlay(s, SIM_DT);
  assert.deepEqual(s.eventLog.slice(before).map(e => e.type === 'RESTART' ? e.kind : e.type), events);
  assert.deepEqual(s.ball.position, { x, y: 0, z });
  assert.equal(s.rng.state, rng.state);
}

const goal = playing();
goal.clockSeconds = 20;
Object.assign(goal.ball, { mode: 'SHOT', carrierId: null, position: { x: -52.4, y: 0, z: 0 }, velocity: { x: -24, y: 0, z: 0 } });
transition(goal, ['GOAL'], 0, 0, 2);
assert.deepEqual(goal.score, { A: 0, B: 1 });
formation(goal, { A: 1, B: -1 }, 'A6');
assert.deepEqual(possession(goal), ['IN_PLAY', 'A', 'CONTROLLED', 'A6', 'A6', 1199730185]);
assert.deepEqual([goal._carryStart, goal._decideAt], [20, 20.85]);

function checkRestart(s, events, x, z, owner, draws) {
  s.clockSeconds = 20;
  transition(s, events, x, z, draws);
  assert.deepEqual([s.possessionTeamId, s.ball.ownerId, s.ball.carrierId], [owner[0], owner, owner]);
  assert.deepEqual([s._carryStart, s._decideAt], [20, 20.85]);
}

for (const [kind, last, x, z, vx, vz, rx, rz, owner, draws] of [
  ['throw', 'B', 10, 33.9, 0, 24, 10, 33.5, 'A2', 2],
  ['goalkick', 'A', 52.4, 10, 24, 0, 43.5, 0, 'B2', 0],
  ['corner', 'B', 52.4, -10, 24, 0, 51.5, -33, 'A2', 2],
]) {
  const s = playing();
  Object.assign(s.ball, { mode: 'SHOT', carrierId: null, lastTouchTeamId: last, position: { x, y: 0, z }, velocity: { x: vx, y: 0, z: vz } });
  checkRestart(s, [kind], rx, rz, owner, draws);
}

const os = playing();
os.players.B6.position = { x: -35, z: 0 };
Object.assign(os.ball, { mode: 'LOOSE', carrierId: null, position: { x: -35, y: 0, z: 0 }, _offside: { team: 'B', ids: { B6: { x: -51, z: 0 } } } });
checkRestart(os, ['OFFSIDE'], -48.379999999999995, 0, 'A2', 2);

function tackle(seed, x) {
  const s = playing();
  s.cfg = { ...cfg, action: { ...cfg.action, turnoverBase: 100 } };
  s.rng.state = seed;
  Object.assign(s.players.B6, { position: { x, z: 0 }, velocity: { x: -2, z: 0 } });
  Object.assign(s.players.A2, { position: { x: x + 1, z: 0 }, velocity: { x: -6, z: 0 }, yellowCards: 1 });
  s.ball.position = { x, y: 0, z: 0 };
  return s;
}
const free = tackle(1, -20);
checkRestart(free, ['FOUL', 'CARD', 'SENT_OFF', 'freekick'], -21.12, 0, 'B6', 3);
assert.equal(free.eventLog.at(-2).reason, 'second_yellow');
const shared = tackle(1, -20);   // 넘어진 선수와 같은 자리의 동료가 재개를 맡는다
shared.players.B5.position = { x: -20, z: 0 };
stepPlay(shared, SIM_DT);
assert.equal(shared.ball.carrierId, 'B5');
assert.deepEqual(Object.values(shared.players).filter(p => p.hasBall).map(p => p.id), ['B5']);
const pk = ['FOUL', 'penalty', 'SHOT'];
checkRestart(tackle(2, -40), [...pk, 'GOAL'], 1.12, 0, 'A6', 9);
checkRestart(tackle(29, -40), [...pk, 'SAVE'], -51, 0, 'A1', 9);
checkRestart(tackle(13, -40), [...pk, 'PK_MISS', 'goalkick'], -42.38000624707183, -0.0004998438232040613, 'A2', 5);

const half = playing();
half.phase = 'HALFTIME';
tick(half);
formation(half, { A: -1, B: 1 }, null);
assert.deepEqual(possession(half), ['PRE_KICKOFF', null, 'CONTROLLED', 'B6', null, 1831565855]);
tick(half);
assert.deepEqual(possession(half), ['KICKOFF', 'A', 'DEAD_BALL', null, null, 1831565855]);
tick(half);
formation(half, { A: -1, B: 1 }, 'A6');
assert.deepEqual(possession(half), ['IN_PLAY', 'A', 'CONTROLLED', 'A6', 'A6', 1831565855]);
console.log('PASS engine transitions');
