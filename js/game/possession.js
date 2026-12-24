import { dist2, penaltyBoxOf } from './field.js';

export function log(state, type, data) {
  state.eventLog.push({ t: Math.round(state.clockSeconds * 100) / 100, half: state.half, type, ...data });
}

// 시퀀스 목표 패스 수(디자이너 목표 분포: 1패스 10% · 3-5 40% · 6-8 30% · 나머지 20%).
// 소유 획득 시 뽑아, 이 수만큼 빌드업한 뒤 마무리(슛/크로스)하도록 캐리어 결정을 편향한다.
function drawSeqTarget(rng) {
  // draw%는 측정%와 1:1이 아니다(긴 시퀀스가 턴오버로 잘려 하향) → 6-8을 과공급해 측정치를 목표(10/40/30)에 맞춤.
  const r = rng.float();
  if (r < 0.11) return 1;
  if (r < 0.18) return 2;
  if (r < 0.55) return 3 + Math.floor(rng.float() * 3);   // 3-5 (draw 37% → 측정 ~42)
  if (r < 0.94) return 6 + Math.floor(rng.float() * 3);   // 6-8 (draw 39% → 측정 ~31, 턴오버 보정)
  return 9 + Math.floor(rng.float() * 4);                 // 9-12
}

export function gainControl(state, p, note) {
  const b = state.ball, previous = state.players[b.carrierId];
  if (previous) previous.hasBall = false;   // 반칙 재개처럼 소유자가 있는 채로 넘어올 때
  b.mode = 'CONTROLLED'; b.carrierId = p.id; b.ownerId = p.id;
  b.velocity = { x: 0, y: 0, z: 0 }; b.intendedTargetPlayerId = null; b._offside = null;
  if (b._cross && penaltyBoxOf(p.position.x, p.position.z, state.attackDirection[p.teamId]) === 'opp') p._crossFinish = true;  // 박스서 크로스 받음 → 원터치
  b._cross = false;
  b.lastTouchPlayerId = p.id; b.lastTouchTeamId = p.teamId;
  const changed = state.possessionTeamId !== p.teamId;
  if (changed) { state._seqPasses = 0; state._seqTarget = drawSeqTarget(state.rng); state._possChangedAt = state.clockSeconds; }   // 새 시퀀스 → 목표 패스 수 + 전환 타이밍 기록
  state.possessionTeamId = p.teamId;
  p.hasBall = true;
  state._carryStart = state.clockSeconds;
  state._decideAt = state.clockSeconds + state.cfg.action.minCarry;
  p._dribbleTarget = null;
  if (changed && note) log(state, note, { team: p.teamId, by: p.id });
}

// 재개 공을 team 에게 확정 지급(경합·순서편향 제거). pos 최근접 필드 플레이어가 그 자리에서 소유.
export function giveRestart(state, team, pos) {
  state.ball._offside = null;
  let taker = null, bd = Infinity;
  for (const p of Object.values(state.players)) {
    if (p.teamId !== team || p.role === 'GK' || p.sentOff) continue;
    const d = dist2(p.position, pos); if (d < bd) { bd = d; taker = p; }
  }
  if (!taker) return;
  taker.position = { x: pos.x, z: pos.z }; taker.velocity = { x: 0, z: 0 };
  state.ball.position = { x: pos.x, y: 0, z: pos.z }; state.ball.velocity = { x: 0, y: 0, z: 0 };
  gainControl(state, taker, null);
}

export function deflectShot(b) {
  b.mode = 'LOOSE'; b._offside = null;
}
