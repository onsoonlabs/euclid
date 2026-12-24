import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createMatch, SIM_DT } from '../js/game/match.js';
import { stepPlay } from '../js/game/decide.js';
import { ensureStance, stepStance } from '../js/game/stance.js';
import { stepCommentary } from '../js/game/commentary.js';

const load = name => JSON.parse(readFileSync(new URL('../data/' + name + '.json', import.meta.url)));
const cfg = load('engine'), stance = load('stance'), com = load('commentary');
com.event.tackle = ['태클 탈취'];
function scene(x = 0, dir = 1) {
  const s = createMatch(1, cfg);
  s.attackDirection = { A: dir, B: -dir };
  for (const p of Object.values(s.players)) p.position = { x: -45, z: 30 };
  s.players.B2.position = { x, z: 0 }; s.players.B2.hasBall = true;
  s.players.A2.position = { x, z: 0.5 }; s.players.A3.position = { x, z: 1 };
  s.possessionTeamId = 'B';
  Object.assign(s.ball, { mode: 'CONTROLLED', carrierId: 'B2', ownerId: 'B2', position: { x, y: 0, z: 0 } });
  return s;
}

function tackle(s, outcome) {
  // 경합, 반칙 없음, 탈취 판정. 실패 때만 굴절 판정, 탈취·굴절 때만 추가 난수 1회.
  const rolls = [0, 0.99, outcome === 'won' ? 0 : 0.99];
  if (outcome !== 'won') rolls.push(outcome === 'loose' ? 0 : 0.99);
  let chances = 0, floats = 0;
  s.rng = { chance: p => rolls[chances++] < p, float: () => { assert.equal(chances, rolls.length); floats++; return 0.1; } };
  const start = s.eventLog.length;
  stepPlay(s, SIM_DT);
  const events = s.eventLog.slice(start);
  assert.deepEqual(events.map(e => e.type), outcome === 'beaten' ? ['TACKLE', 'BEATEN'] : ['TACKLE']);
  assert.equal(chances, rolls.length);
  assert.equal(floats, outcome === 'beaten' ? 0 : 1);
  return events[0];
}

{
  const s = scene();
  assert.equal(tackle(s, 'beaten').by, 'A2');
  s.clockSeconds = SIM_DT;
  assert.equal(tackle(s, 'beaten').by, 'A3');
  s.clockSeconds = cfg.duel.beatenSec;
  assert.equal(tackle(s, 'won').by, 'A2');
}

function success(s, group) {
  ensureStance(s, stance);
  s.stance.A[group] = group === 'press' ? 'high' : 'central';
  s.resolved = { A: { press: s.stance.A.press, defendZone: s.stance.A.defend_zone } };
  stepStance(s, SIM_DT, stance);
  return s.eventLog.find(e => e.type === 'DIRECTIVE_SUCCESS');
}

for (const [outcome, owner] of [['won', 'A2'], ['beaten', 'B2'], ['loose', null]]) {
  for (const group of ['defend_zone', 'press']) {
    const s = scene();
    assert.equal(tackle(s, outcome).outcome, outcome);
    assert.equal(s.ball.mode, owner ? 'CONTROLLED' : 'LOOSE');
    assert.equal(s.ball.carrierId, owner);
    assert.equal(s.ball.ownerId, owner);
    assert.equal(!!success(s, group), outcome === 'won', group + ' ' + outcome);
    s.seq.mode = 'HIGHLIGHT';
    stepCommentary(s, SIM_DT, com);
    assert.equal(s.feed.some(e => e.text === '태클 탈취'), outcome === 'won');
  }
}
for (const dir of [1, -1]) for (const x of [-10, 0, 10]) {
  const s = scene(x, dir);
  assert.equal(tackle(s, 'won').x, x);
  assert.equal(success(s, 'press').text, x * dir > 0
    ? '높은 압박이 통했습니다 — 높은 위치에서 볼을 뺏어냅니다.' : '높은 압박이 통했습니다 — 볼을 뺏어냅니다.');
}
console.log('PASS 태클 회복·소유·지시 성공·탈취 중계·압박 위치');
