/** 동점 구간의 평균 순위를 쓰고 중앙을 0으로 맞춘다. */
export function centeredRanks(vals) {
  const idx = vals.map((v, i) => [v, i]).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
  const u = new Array(vals.length);
  for (let start = 0; start < idx.length;) {
    let end = start + 1;
    while (end < idx.length && idx[end][0] === idx[start][0]) end++;
    const rank = (start + end - 1) / 2;
    const weight = idx.length === 1 ? 0 : rank / (idx.length - 1) - 0.5;
    for (let r = start; r < end; r++) u[idx[r][1]] = weight;
    start = end;
  }
  return u;
}
