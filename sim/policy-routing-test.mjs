import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createMatch } from '../js/game/match.js';
import { stepPositioning } from '../js/game/ai.js';
import { placeKickoff, stepPlay } from '../js/game/decide.js';

const cfg = JSON.parse(readFileSync(new URL('../data/engine.json', import.meta.url)));

// 실제로 점수를 계산한 정책만 기록한다. A가 공을 갖고 B가 경합한다.
function check(name, makePolicy, expected) {
  const used = new Set();
  function net(id) {
    return { arch: [1, 1], get weights() { used.add(id); return [0, 0]; } };
  }
  function policy(id) {
    return Object.assign(net(id), { def: net(id+'.def'), carrier: net(id+'.carrier'), gk: net(id+'.gk'), duel: net(id+'.duel') });
  }
  const s = createMatch(1, cfg, null, null, makePolicy(policy, net));
  placeKickoff(s, 'A');
  stepPositioning(s, 0);
  const def = Object.values(s.players).find(p => p.teamId === 'B' && p.role !== 'GK');
  def.position = { x: 1, z: 0 };
  s.clockSeconds = cfg.action.minCarry;
  s._carryStart = s._decideAt = 0;
  stepPlay(s, 0);
  assert.deepEqual(used, new Set(expected), name);
}

check('단일', p => p('root'), ['root', 'root.def', 'root.carrier', 'root.gk', 'root.duel']);
check('팀별', p => Object.assign(p('root'), { A: p('A'), B: p('B') }), ['A', 'B.def', 'A.carrier', 'B.gk', 'B.duel']);
check('팀별 하위 키 없음', (p, net) => Object.assign(p('root'), { A: net('A'), B: net('B') }), ['A', 'root.def', 'root.carrier', 'root.gk', 'root.duel']);
check('정책 없음', () => null, []);
console.log('PASS policy routing');
