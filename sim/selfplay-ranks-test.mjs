import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { centeredRanks } from './selfplay-ranks.mjs';

assert.deepEqual(centeredRanks([3, -Infinity, 0, -2]), [3, 0, 2, 1].map(r => r / 3 - 0.5));
console.log('PASS legacy ranks without ties');
assert.deepEqual(centeredRanks([2, 2, 2]), [0, 0, 0]);
assert.deepEqual(centeredRanks([-Infinity, -Infinity]), [0, 0]);
console.log('PASS tied and rejected populations');
const scores = [4, -Infinity, 1, -Infinity, 4], ranks = centeredRanks(scores);
assert.deepEqual(ranks, [0.375, -0.375, 0, -0.375, 0.375]);
const order = [3, 2, 4, 0, 1];
assert.deepEqual(centeredRanks(order.map(i => scores[i])), order.map(i => ranks[i]));
console.log('PASS partial ties and permutation');

const dir = fs.mkdtempSync(join(tmpdir(), 'selfplay-ranks-'));
try {
  const pol = JSON.parse(fs.readFileSync(new URL('./fixtures/selfplay-912.json', import.meta.url)));
  pol.weights[0] = 0.123456;
  const results = [1, 2].map(workers => {
    const path = join(dir, workers + '.json'), log = path + '.log';
    fs.writeFileSync(path, JSON.stringify(pol, null, 2) + '\n');
    const out = execFileSync(process.execPath, [fileURLToPath(new URL('./selfplay.mjs', import.meta.url)),
      '--policy', path, '--log', log, '--gens', '1', '--pop', '2', '--matches', '1', '--half', '1',
      '--workers', String(workers)], { encoding: 'utf8', timeout: 10000 });
    assert.match(out, /갱신하지 않음/);
    const saved = fs.readFileSync(path, 'utf8'), entry = JSON.parse(fs.readFileSync(log));
    assert.equal(saved, JSON.stringify({ ...pol, generation: pol.generation + 1 }, null, 2) + '\n');
    assert.equal(entry.adopted, false);
    assert.equal(entry.step, 0);
    assert.equal(entry.rejected, 2);
    return entry;
  });
  assert.deepEqual(results[0], results[1]);
  console.log('PASS tied generation with one and two workers');
  pol.generation = 917;
  const path = join(dir, 'pairs.json'), log = path + '.log';
  fs.writeFileSync(path, JSON.stringify(pol));
  const out = execFileSync(process.execPath, [fileURLToPath(new URL('./selfplay.mjs', import.meta.url)),
    '--policy', path, '--log', log, '--gens', '1', '--pop', '4', '--matches', '1', '--half', '24',
    '--workers', '1', '--sigma', '1'], { encoding: 'utf8', timeout: 10000 });
  const entry = JSON.parse(fs.readFileSync(log));
  assert.equal(entry.rejected, 2);
  assert.equal(entry.step, 0);
  assert.equal(entry.adopted, false);
  assert.match(out, /갱신하지 않음/);
  assert.doesNotMatch(out, /전원 동점/);
  assert.equal(fs.readFileSync(path, 'utf8'), JSON.stringify({ ...pol, generation: 918 }, null, 2) + '\n');
  console.log('PASS equal ranks within each pair preserve weights');
} finally { fs.rmSync(dir, { recursive: true, force: true }); }
