import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = fs.mkdtempSync(join(tmpdir(), 'selfplay-resume-'));
const script = fileURLToPath(new URL('./selfplay.mjs', import.meta.url));
const source = new URL('../data/policy.json', import.meta.url);
const full = join(dir, 'full.json'), split = join(dir, 'split.json');
function run(path, gens) {
  const result = spawnSync(process.execPath, [script, '--policy', path, '--log', path + '.log',
    '--gens', String(gens), '--pop', '2', '--matches', '1', '--workers', '1', '--half', '35', '--sigma', '1'],
    { cwd: dir, encoding: 'utf8', timeout: 10000 });
  assert.equal(result.status, 0, result.stderr);
}
try {
  fs.copyFileSync(source, full);
  fs.copyFileSync(source, split);
  const initial = JSON.parse(fs.readFileSync(split)).weights;
  run(full, 2);
  run(split, 1);
  const first = JSON.parse(fs.readFileSync(split)).weights;
  assert.ok(first.some((x, i) => x !== initial[i]), 'first generation must update');
  run(split, 1);
  assert.ok(JSON.parse(fs.readFileSync(split)).weights.some((x, i) => x !== first[i]), 'second generation must update');
  assert.ok(fs.readFileSync(full).equals(fs.readFileSync(split)), 'resumed policy bytes differ');
  console.log('PASS resumed selfplay matches continuous policy bytes');
} finally { fs.rmSync(dir, { recursive: true, force: true }); }
