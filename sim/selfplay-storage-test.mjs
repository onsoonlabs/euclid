import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { savePolicy, parseArgs, lockPolicy, DEFAULT_POLICY } from './selfplay-storage.mjs';
import { arches, champion, flatten, unflatten, teamPolicy } from './selfplay-policy.mjs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = fs.mkdtempSync(join(tmpdir(), 'selfplay-'));
const path = join(dir, 'policy.json'), log = join(dir, 'run.log');
const script = fileURLToPath(new URL('./selfplay.mjs', import.meta.url));
const run = (...args) => spawnSync(process.execPath, [script, '--policy', path, '--log', log,
  '--gens', '1', '--pop', '2', '--matches', '1', '--half', '1', '--workers', '1', ...args], { cwd: dir, encoding: 'utf8', timeout: 10000 });
function unchanged(bytes) {
  assert.equal(fs.readFileSync(path, 'utf8'), bytes);
  assert.deepEqual(fs.readdirSync(dir), ['policy.json']);
}
try {
  const original = fs.readFileSync(new URL('./fixtures/selfplay-912.json', import.meta.url), 'utf8');
  const root = join(dir, '유클리드 QA');
  const source = fileURLToPath(new URL('..', import.meta.url));
  fs.mkdirSync(join(root, 'sim'), { recursive: true });
  fs.mkdirSync(join(root, 'data'));
  fs.cpSync(join(source, 'js/game'), join(root, 'js/game'), { recursive: true });
  fs.copyFileSync(join(source, 'package.json'), join(root, 'package.json'));
  for (const name of fs.readdirSync(join(source, 'sim'))) {
    if (name.startsWith('selfplay') && name.endsWith('.mjs') && !name.endsWith('-test.mjs'))
      fs.copyFileSync(join(source, 'sim', name), join(root, 'sim', name));
  }
  for (const name of ['engine.json', 'commentary.json'])
    fs.copyFileSync(join(source, 'data', name), join(root, 'data', name));
  const copy = join(root, 'data/policy.json');
  fs.writeFileSync(copy, original);
  fs.copyFileSync(join(source, 'sim/diagnose.mjs'), join(root, 'sim/diagnose.mjs'));
  const diagnosis = spawnSync(process.execPath, ['sim/diagnose.mjs', '0', '--policy', copy],
    { cwd: root, encoding: 'utf8', timeout: 10000 });
  assert.equal(diagnosis.status, 0, diagnosis.stderr);
  assert.match(diagnosis.stdout, /정책 세대 912/);
  const local = spawnSync(process.execPath, ['sim/selfplay.mjs', '--gens', '1', '--pop', '2',
    '--matches', '1', '--half', '1', '--workers', '1'], { cwd: root, encoding: 'utf8', timeout: 10000 });
  assert.equal(local.status, 0, local.stderr);
  assert.equal(JSON.parse(fs.readFileSync(copy)).generation, 913);
  assert.match(local.stdout, /npm run sim:realism/);
  assert.equal(local.stderr, '');
  fs.rmSync(root, { recursive: true });
  console.log('PASS selfplay in Korean path with spaces');

  fs.writeFileSync(path, original);
  const tooLong = join(dir, 'x'.repeat(2000));
  assert.doesNotThrow(() => parseArgs(['--policy', path, '--log', tooLong]));
  const missing = join(dir, 'missing', 'run.log');
  const failedLog = run('--gens', '2', '--log', missing);
  assert.equal(failedLog.status, 0, failedLog.stderr);
  assert.equal(JSON.parse(fs.readFileSync(path)).generation, 914);
  assert.equal(failedLog.stderr.trim().split('\n').filter(Boolean).length, 1, failedLog.stdout);
  assert.ok(failedLog.stderr.includes(missing) && failedLog.stderr.includes('ENOENT'), failedLog.stderr);
  assert.match(failedLog.stdout, /로그 2줄 누락/);
  assert.doesNotMatch(failedLog.stdout, /sim:realism/);
  assert.ok(failedLog.stdout.includes(`node sim/diagnose.mjs --policy '${fs.realpathSync(path)}'`));
  console.log('PASS custom policy guidance and nonfatal log failure');
  fs.writeFileSync(path, original);
  const lock = fs.realpathSync(path) + '.lock';
  const owner = JSON.stringify({ pid: process.pid, token: 'other' });
  fs.writeFileSync(lock, owner);
  const blocked = run();
  assert.equal(blocked.status, 1);
  assert.ok(blocked.stderr.includes(lock) && blocked.stderr.includes(String(process.pid)), blocked.stderr);
  assert.equal(fs.readFileSync(lock, 'utf8'), owner);
  fs.unlinkSync(lock);
  unchanged(original);
  console.log('PASS locked selfplay leaves policy and log untouched');
  const alias = join(dir, 'alias'), other = join(dir, 'other');
  function rejectLog(target) {
    const result = run('--log', target);
    assert.equal(result.status, 1, target);
    assert.match(result.stderr, /--log/);
    assert.doesNotMatch(result.stdout, /자기대국 시작/);
    assert.equal(fs.readFileSync(path, 'utf8'), original);
    assert.ok(!fs.existsSync(lock));
  }
  fs.linkSync(path, alias);
  rejectLog(alias);
  assert.equal(fs.readFileSync(alias, 'utf8'), original);
  fs.unlinkSync(alias);
  const upper = join(dir, 'POLICY.JSON');
  if (fs.existsSync(upper)) {
    rejectLog(upper);
    rejectLog(upper + '.LOCK');
  } else console.log('SKIP case aliases on case-sensitive filesystem');
  fs.symlinkSync(path, alias);
  fs.copyFileSync(path, other);
  assert.doesNotThrow(() => parseArgs(['--policy', path, '--log', other]));
  const release = lockPolicy(path);
  assert.throws(() => lockPolicy(path), /PID/);
  assert.throws(() => lockPolicy(alias), /PID/);
  lockPolicy(other)();
  fs.writeFileSync(lock, owner);
  release();
  assert.equal(fs.readFileSync(lock, 'utf8'), owner);
  fs.unlinkSync(alias);
  fs.unlinkSync(other);
  fs.writeFileSync(lock, '{');
  assert.throws(() => lockPolicy(path), /잠금/);
  assert.equal(fs.readFileSync(lock, 'utf8'), '{');
  const dead = JSON.stringify({ pid: blocked.pid, token: 'dead' });
  fs.writeFileSync(lock, dead);
  const move = fs.renameSync;
  try {
    fs.renameSync = (from, to) => { fs.writeFileSync(from, owner); move(from, to); };
    assert.throws(() => lockPolicy(path), /잠금/);
  } finally { fs.renameSync = move; }
  assert.equal(fs.readFileSync(lock, 'utf8'), owner);
  fs.writeFileSync(lock, dead);
  lockPolicy(path)();
  unchanged(original);
  console.log('PASS selfplay policy locks and stale owner recovery');
  for (const args of [['--lr','oops'], ['--gens','0'], ['--matches','1.5'], ['--workers','0'], ['--pop','3'],
    ['--pop','0'], ['--half','Infinity'], ['--sigma','-1'], ['--lr','0'], ['--unknown'], ['--log',path], ['--log',lock], ['--half'], ['--log','--lr','1']]) {
    const result = run(...args);
    assert.equal(result.status, 1, args.join(' '));
    assert.ok(result.stderr.includes(args[0]), result.stderr);
    unchanged(original);
  }
  console.log('PASS invalid selfplay arguments');
  const pol = JSON.parse(original);
  const champ = { off: pol.weights, car: pol.carrier.weights, gk: pol.gk.weights, def: pol.def.weights, duel: pol.duel.weights };
  const next = { ...champ, off: champ.off.map(() => 1.23456) };
  const expected = JSON.stringify({ ...pol, generation: 42, weights: champ.off.map(() => 1.2346),
    carrier: { arch: pol.carrier.arch, weights: champ.car }, gk: { arch: pol.gk.arch, weights: champ.gk },
    def: { arch: pol.def.arch, weights: champ.def }, duel: { arch: pol.duel.arch, features: pol.duel.features, weights: champ.duel } }, null, 2) + '\n';
  savePolicy(path, pol, 42, next);
  unchanged(expected);
  console.log('PASS legacy policy bytes');
  const rename = fs.renameSync;
  try {
    fs.renameSync = () => { throw Error('rename failed'); };
    assert.throws(() => savePolicy(path, pol, 43, champ), /rename failed/);
  } finally { fs.renameSync = rename; }
  unchanged(expected);
  assert.throws(() => savePolicy(path, pol, 43, { ...champ, car: champ.car.map(() => NaN) }), /carrier/);
  unchanged(expected);
  const overflow = run('--lr', '1e308', '--sigma', '2');
  assert.equal(overflow.status, 1);
  assert.match(overflow.stderr, /off 가중치/);
  unchanged(expected);
  console.log('PASS failed saves preserve policy');
  assert.equal(parseArgs([], 1).workers, 1);
  const shared = fileURLToPath(new URL('../.claude/loop/selfplay.log.jsonl', import.meta.url));
  assert.equal(parseArgs([]).log, shared);
  fs.symlinkSync(DEFAULT_POLICY, alias);
  assert.equal(parseArgs(['--policy', alias]).log, shared);
  fs.unlinkSync(alias);
  fs.symlinkSync(path, alias);
  assert.equal(parseArgs(['--policy', alias]).log, fs.realpathSync(path) + '.log.jsonl');
  assert.equal(parseArgs(['--log', log, '--policy', alias]).log, log);
  fs.unlinkSync(alias);
  console.log('PASS a policy copy keeps its own log');
  if (process.platform !== 'win32') {
    for (const mode of [0o600, 0o664]) for (const weights of [next, null]) {
      fs.chmodSync(path, mode);
      savePolicy(path, pol, 42, weights);
      assert.equal(fs.statSync(path).mode & 0o777, mode);
    }
    fs.chmodSync(path, 0o644);
    console.log('PASS saving keeps the policy file mode');
  }
  const bad = JSON.stringify({ ...pol, duel: { ...pol.duel, weights: [] } });
  fs.writeFileSync(path, bad);
  assert.equal(run().status, 1);
  unchanged(bad);
  const { gk, def, duel, ...legacy } = pol;
  const base = { arch: pol.arch, weights: pol.weights, carrier: pol.carrier };
  for (const team of [base, { ...base, gk, def, duel: { arch: duel.arch, weights: duel.weights } }]) {
    const weights = champion(team);
    assert.deepEqual(teamPolicy(arches(team), unflatten(flatten(weights), weights)), team);
  }
  console.log('PASS selfplay policy round trip with and without optional modules');
  fs.writeFileSync(path, JSON.stringify(legacy));
  const result = run();
  assert.equal(result.status, 0, result.stderr);
  const saved = JSON.parse(fs.readFileSync(path));
  assert.equal(saved.generation, pol.generation + 1);
  assert.ok(!saved.gk && !saved.def && !saved.duel);
  assert.equal(JSON.parse(fs.readFileSync(log)).gen, saved.generation);
  console.log('PASS policy loading and optional modules');
} finally { fs.rmSync(dir, { recursive: true, force: true }); }
