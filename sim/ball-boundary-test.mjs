import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stepBallPhysics } from '../js/game/ball.js';
import { SIM_DT } from '../js/game/match.js';

const cfg = JSON.parse(readFileSync(new URL('../data/engine.json', import.meta.url)));
function shot(x, z, vx, vz, y = 0, vy = 0) {
  return stepBallPhysics({ mode: 'SHOT', position: { x, y, z }, velocity: { x: vx, y: vy, z: vz } }, SIM_DT, cfg);
}
function out(ev, edge, x, z) {
  assert.equal(ev.type, 'OUT');
  assert.equal(ev.edge, edge);
  assert.ok(Math.abs(ev.x - x) < 1e-9 && Math.abs(ev.z - z) < 1e-9, JSON.stringify(ev));
}

for (const side of [1, -1]) {
  assert.deepEqual(shot(side * 52.4, 3.4, side * 24, 6), { type: 'GOAL', side });
  out(shot(side * 52.4, 3.9, side * 24, -6), 'goalline', side * 52.5, 3.875);
}
assert.equal(shot(52.4, 0, 24, 0, 2.4, 6).type, 'GOAL');
out(shot(52.4, 0, 24, 0, 2.5, -6), 'goalline', 52.5, 0);
// 같은 틱에 착지해도 골라인을 지날 때의 높이는 착지 처리 전 궤적으로 계산한다.
out(shot(52.4, 0, 24, 0, 3, -60), 'goalline', 52.5, 0);
assert.equal(shot(52.25, 0, 24, 0, 3, -60).type, 'GOAL');
out(shot(52, 33.9, 12, 6), 'touch', 52.2, 34);
out(shot(52.4, -33.9, 12, -6), 'goalline', 52.5, -33.95);
assert.equal(shot(50, 0, 24, 0), null);
out(shot(0, -34.1, 12, 6), 'touch', 0, -34.1);
console.log('PASS ball boundary');
