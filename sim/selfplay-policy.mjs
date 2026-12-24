// 벡터 순서대로 [워커 이름, 정책 키(null은 최상위), 선택 여부]
const MODULES = [
  ['off', null, false], ['car', 'carrier', false],
  ['gk', 'gk', true], ['def', 'def', true], ['duel', 'duel', true],
];

export function policyModules(pol) {
  return MODULES.filter(([, key, optional]) => !optional || Object.hasOwn(pol, key));
}

export function arches(pol) {
  return Object.fromEntries(MODULES.map(([k, key]) => [k, (key ? pol[key] : pol)?.arch || null]));
}

export function champion(pol) {
  return Object.fromEntries(MODULES.map(([k, key]) => [k, ((key ? pol[key] : pol)?.weights || []).slice()]));
}

export const flatten = (w) => MODULES.flatMap(([k]) => w[k]);
export function unflatten(v, champ) {
  const out = {}; let i = 0;
  for (const [k] of MODULES) { const n = champ[k].length; out[k] = v.slice(i, i + n); i += n; }
  return out;
}

export function teamPolicy(arch, w) {
  const team = {};
  for (const [k, key, optional] of MODULES) {
    if (optional && !arch[k]) continue;
    const part = { arch: arch[k], weights: w[k] };
    if (key) team[key] = part;
    else Object.assign(team, part);
  }
  return team;
}
