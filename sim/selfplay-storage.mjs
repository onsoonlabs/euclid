import fs from 'node:fs';
import { availableParallelism } from 'node:os';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { policyModules } from './selfplay-policy.mjs';
import { paramCount } from '../js/game/policy.js';

export const DEFAULT_POLICY = fileURLToPath(new URL('../data/policy.json', import.meta.url));
const DEFAULT_LOG = fileURLToPath(new URL('../.claude/loop/selfplay.log.jsonl', import.meta.url));
export const storedWeight = x => +x.toFixed(4);

export function sameFile(a, b) {
  if (!fs.existsSync(a) || !fs.existsSync(b)) return false;
  const options = { bigint: true, throwIfNoEntry: false };
  const left = fs.statSync(a, options), right = fs.statSync(b, options);
  return !!left && !!right && left.dev === right.dev && left.ino === right.ino;
}

export function parseArgs(argv, cores = availableParallelism()) {
  const opts = { gens: 10, pop: 8, matches: 6, half: 300, sigma: 0.15, lr: 0.6, workers: undefined,
    policy: DEFAULT_POLICY, log: undefined };
  for (let i = 0; i < argv.length; i += 2) {
    const flag = argv[i], key = flag.slice(2), value = argv[i + 1];
    if (!flag.startsWith('--') || !Object.hasOwn(opts, key)) throw Error(`알 수 없는 인자 ${flag}`);
    if (!value?.trim() || value.startsWith('--')) throw Error(`${flag} 값이 빠졌습니다`);
    if (key === 'policy' || key === 'log') { opts[key] = value; continue; }
    const n = Number(value);
    if (key === 'pop') {
      if (!Number.isSafeInteger(n) || n < 2 || n % 2) throw Error(`${flag} 값은 2 이상의 짝수여야 합니다`);
    } else if (['gens', 'matches', 'workers'].includes(key)) {
      if (!Number.isSafeInteger(n) || n < 1) throw Error(`${flag} 값은 1 이상의 정수여야 합니다`);
    } else if (!Number.isFinite(n) || n <= 0) throw Error(`${flag} 값은 0보다 큰 유한수여야 합니다`);
    opts[key] = n;
  }
  opts.workers ??= Math.max(1, Math.min(opts.pop, cores - 2));
  opts.log ??= !fs.existsSync(opts.policy) || sameFile(opts.policy, DEFAULT_POLICY)
    ? DEFAULT_LOG : fs.realpathSync(opts.policy) + '.log.jsonl';
  if (sameFile(opts.log, opts.policy))
    throw Error('--log 경로는 --policy 경로와 달라야 합니다');
  return opts;
}

function readOwner(lock, missingOK = false) {
  try {
    const { pid, token } = JSON.parse(fs.readFileSync(lock, 'utf8'));
    if (Number.isSafeInteger(pid) && pid > 0 && typeof token === 'string' && token) return { pid, token };
  } catch (err) {
    if (missingOK && err.code === 'ENOENT') return null;
  }
  throw Error(`잠금 소유자를 읽을 수 없습니다. 파일을 확인하세요: ${lock}`);
}

function deadOwner(lock) {
  const owner = readOwner(lock, true);
  if (!owner) return null;
  const info = `${lock} (PID ${owner.pid})`;
  try { process.kill(owner.pid, 0); }
  catch (err) {
    if (err.code !== 'ESRCH') throw Error(`잠금 소유자 확인 실패(${err.code}). 직접 확인하세요: ${info}`);
    return owner;
  }
  throw Error(`다른 실행이 정책을 잠금: ${info}`);
}

function recoverLock(lock, token) {
  const owner = deadOwner(lock);
  if (!owner) return; // 다른 실행이 이미 회수했다.
  function verify(current) {
    if (current.pid !== owner.pid || current.token !== owner.token)
      throw Error(`잠금 소유자가 바뀌었습니다: ${lock} (PID ${current.pid})`);
  }
  // 같은 죽은 소유자를 본 두 실행이 서로의 새 잠금을 옮기지 않도록 회수만 직렬화한다.
  const release = acquire(lock + '.recover.lock');
  try {
    const current = readOwner(lock, true);
    if (!current) return;
    verify(current);
    const moved = `${lock}.${token}.stale`;
    fs.renameSync(lock, moved);
    try { verify(readOwner(moved)); }
    catch (err) {
      fs.linkSync(moved, lock);
      fs.unlinkSync(moved);
      throw err;
    }
    fs.unlinkSync(moved);
  } finally { release(); }
}

export function lockPolicy(path) {
  return acquire(fs.realpathSync(path) + '.lock');
}

function acquire(lock) {
  const token = randomUUID();
  const tmp = `${lock}.${token}.tmp`;
  try {
    fs.writeFileSync(tmp, JSON.stringify({ pid: process.pid, token }), { flag: 'wx' });
    try { fs.linkSync(tmp, lock); }
    catch (err) {
      if (err.code !== 'EEXIST') throw err;
      recoverLock(lock, token);
      try { fs.linkSync(tmp, lock); }
      catch (retry) {
        if (retry.code === 'EEXIST') throw Error(`잠금 획득 실패: ${lock} (PID ${readOwner(lock).pid})`);
        throw retry;
      }
    }
  } finally { fs.rmSync(tmp, { force: true }); }
  return () => {
    if (readOwner(lock, true)?.token === token) fs.unlinkSync(lock);
  };
}

function checkVector(name, arch, weights) {
  if (!Array.isArray(arch) || arch.length < 2 || !arch.every(n => Number.isSafeInteger(n) && n > 0))
    throw Error(`${name} 정책 구조가 잘못됐습니다`);
  const count = paramCount(arch);
  if (!Array.isArray(weights) || weights.length !== count || !weights.every(Number.isFinite))
    throw Error(`${name} 가중치는 유한수 ${count}개여야 합니다`);
}

export function loadPolicy(path) {
  const pol = JSON.parse(fs.readFileSync(path, 'utf8'));
  for (const [k, key] of policyModules(pol)) {
    const part = key ? pol[key] : pol;
    checkVector(key || k, part?.arch, part?.weights);
  }
  return pol;
}

export function savePolicy(path, pol, generation, champ) {
  if (champ === null) return writePolicy(path, { ...pol, generation });
  const next = { ...pol, generation };
  for (const [k, key] of policyModules(pol)) {
    const { arch, features } = key ? pol[key] : pol;
    checkVector(key || k, arch, champ[k]);
    const weights = champ[k].map(storedWeight);
    if (key) next[key] = { arch, ...(key === 'duel' ? { features } : {}), weights };
    else next.weights = weights;
  }
  return writePolicy(path, next);
}

function writePolicy(path, next) {
  const tmp = `${path}.${randomUUID()}.tmp`;
  const mode = fs.statSync(path).mode & 0o777;
  const fd = fs.openSync(tmp, 'wx', mode);
  try {
    try { fs.fchmodSync(fd, mode); fs.writeFileSync(fd, JSON.stringify(next, null, 2) + '\n'); }
    finally { fs.closeSync(fd); }
    loadPolicy(tmp);
    fs.renameSync(tmp, path);
    return next;
  } catch (err) {
    fs.rmSync(tmp, { force: true });
    throw err;
  }
}
