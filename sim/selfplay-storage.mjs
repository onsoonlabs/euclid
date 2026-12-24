import fs from 'node:fs';
import { availableParallelism } from 'node:os';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { paramCount } from '../js/game/policy.js';

export function parseArgs(argv, cores = availableParallelism()) {
  const opts = { gens: 10, pop: 8, matches: 6, half: 300, sigma: 0.15, lr: 0.6, workers: undefined,
    policy: fileURLToPath(new URL('../data/policy.json', import.meta.url)),
    log: fileURLToPath(new URL('../.claude/loop/selfplay.log.jsonl', import.meta.url)) };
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
  if (fs.existsSync(opts.log) && fs.existsSync(opts.policy) && fs.realpathSync(opts.log) === fs.realpathSync(opts.policy))
    throw Error('--log 경로는 --policy 경로와 달라야 합니다');
  return opts;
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
  checkVector('off', pol.arch, pol.weights);
  for (const key of ['carrier', 'gk', 'def', 'duel']) {
    if (key !== 'carrier' && !Object.hasOwn(pol, key)) continue;
    checkVector(key, pol[key]?.arch, pol[key]?.weights);
  }
  return pol;
}

export function savePolicy(path, pol, generation, champ) {
  if (champ === null) return writePolicy(path, { ...pol, generation });
  function rounded(name, arch, weights) {
    checkVector(name, arch, weights);
    return weights.map(x => +x.toFixed(4));
  }
  const next = { ...pol, generation, weights: rounded('off', pol.arch, champ.off),
    carrier: { arch: pol.carrier.arch, weights: rounded('carrier', pol.carrier.arch, champ.car) } };
  for (const key of ['gk', 'def', 'duel']) {
    if (!Object.hasOwn(pol, key)) continue;
    const { arch, features } = pol[key];
    next[key] = { arch, ...(key === 'duel' ? { features } : {}), weights: rounded(key, arch, champ[key]) };
  }
  return writePolicy(path, next);
}

function writePolicy(path, next) {
  const tmp = `${path}.${randomUUID()}.tmp`;
  const fd = fs.openSync(tmp, 'wx');
  try {
    try { fs.writeFileSync(fd, JSON.stringify(next, null, 2) + '\n'); }
    finally { fs.closeSync(fd); }
    loadPolicy(tmp);
    fs.renameSync(tmp, path);
    return next;
  } catch (err) {
    fs.rmSync(tmp, { force: true });
    throw err;
  }
}
