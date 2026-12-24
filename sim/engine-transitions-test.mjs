import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createMatch, tick, SIM_DT } from '../js/game/match.js';
import { stepPlay } from '../js/game/decide.js';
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

const goal = playing();
goal.clockSeconds = 20;
Object.assign(goal.ball, { mode: 'SHOT', carrierId: null, position: { x: -52.4, y: 0, z: 0 }, velocity: { x: -24, y: 0, z: 0 } });
stepPlay(goal, SIM_DT);
assert.deepEqual(goal.score, { A: 0, B: 1 });
formation(goal, { A: 1, B: -1 }, 'A6');
assert.deepEqual(possession(goal), ['IN_PLAY', 'A', 'CONTROLLED', 'A6', 'A6', 1199730185]);
assert.deepEqual([goal._carryStart, goal._decideAt], [20, 20.85]);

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
