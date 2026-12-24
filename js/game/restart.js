import { gainControl, giveRestart, log } from './possession.js';
import { dist2, FIELD, other, resetFormation, penaltyBoxOf } from './field.js';
import { clamp } from './movement.js';

// ── 득점/재개 ──────────────────────────────────────────────
export function placeKickoff(state, team) { giveRestart(state, team, { x: 0, z: 0 }); }

export function goalRestart(state, scorer) {
  state.score[scorer] += 1;
  log(state, 'GOAL', { team: scorer, score: { ...state.score } });
  resetFormation(state);
  state._carryStart = null; state._decideAt = null;
  placeKickoff(state, other(scorer));               // 실점팀이 센터에서 킥오프
}

export function offsideRestart(state, os) {
  log(state, 'OFFSIDE', { team: os.team });
  giveRestart(state, other(os.team), { x: clamp(os.x, -FIELD.halfLength + 3, FIELD.halfLength - 3), z: clamp(os.z, -FIELD.halfWidth + 2, FIELD.halfWidth - 2) });
  state._carryStart = null; state._decideAt = null;
}

function goalKickSpot(state, team) {
  return { x: state.attackDirection[team] * (9 - FIELD.halfLength), z: 0 };
}

// 정식 재개: 터치라인=스로인, 골라인은 마지막 터치에 따라 골킥/코너 (마스터 §11).
export function outRestart(state, ev) {
  const lastTeam = state.ball.lastTouchTeamId;
  let team, type, spot;
  if (ev.edge === 'touch') {
    team = lastTeam ? other(lastTeam) : (state.possessionTeamId || 'A');
    type = 'throw';
    spot = { x: clamp(ev.x, -FIELD.halfLength + 1, FIELD.halfLength - 1), z: ev.z > 0 ? FIELD.halfWidth - 0.5 : -(FIELD.halfWidth - 0.5) };
  } else {
    const side = ev.x > 0 ? 1 : -1;
    const attacker = state.attackDirection.A === side ? 'A' : 'B';   // 그 골문을 향해 공격하는 팀
    if (lastTeam === attacker) {                                       // 공격팀 아웃 → 골킥(수비팀)
      team = other(attacker); type = 'goalkick';
      spot = goalKickSpot(state, team);  // 수비팀 골에어리어
    } else {                                                           // 수비팀 아웃(또는 미상) → 코너(공격팀)
      team = attacker; type = 'corner';
      spot = { x: side * (FIELD.halfLength - 1), z: ev.z > 0 ? FIELD.halfWidth - 1 : -(FIELD.halfWidth - 1) };
    }
  }
  state._carryStart = null; state._decideAt = null;
  giveRestart(state, team, spot);
  log(state, 'RESTART', { kind: type, team });   // kind (type 는 이벤트타입과 충돌하므로)
}

// ── 반칙·프리킥·PK·경고/퇴장 (마스터 §11) ──────────────────
/** 퇴장: §4 불변조건 "퇴장 선수는 경기장에 존재하지 않는다" → 피치 밖으로 내보낸다(clamp/reset 이 건너뜀). */
function sendOff(state, p, reason) {
  p.sentOff = true; p.hasBall = false;
  if (state.ball.carrierId === p.id) { state.ball.carrierId = null; state.ball.ownerId = null; state.ball.mode = 'LOOSE'; }
  p.position = { x: 0, z: -(FIELD.halfWidth + 6) };
  p.velocity = { x: 0, z: 0 };
  log(state, 'SENT_OFF', { by: p.id, team: p.teamId, reason });
}

/** 경고 누적. 옐로 2장 = 레드(§11). */
function bookPlayer(state, p, card) {
  if (card === 'yellow') {
    p.yellowCards = (p.yellowCards || 0) + 1;
    const second = p.yellowCards >= 2;
    log(state, 'CARD', { by: p.id, team: p.teamId, card: 'yellow', second });
    if (second) sendOff(state, p, 'second_yellow');
  } else if (card === 'red') {
    log(state, 'CARD', { by: p.id, team: p.teamId, card: 'red' });
    sendOff(state, p, 'red');
  }
}

// 상대를 공에서 dist(m) 밖으로 물린다(§11 9.15m). rng 미소비 — 겹치면 고정 방향 폴백(결정론).
function pushBack(state, team, spot, dist, exceptId) {
  for (const p of Object.values(state.players)) {
    if (p.teamId !== team || p.sentOff || p.id === exceptId) continue;
    const dx = p.position.x - spot.x, dz = p.position.z - spot.z;
    const d = Math.hypot(dx, dz);
    if (d >= dist) continue;
    const ux = d > 0.01 ? dx / d : 1, uz = d > 0.01 ? dz / d : 0;
    p.position = {
      x: clamp(spot.x + ux * dist, -FIELD.halfLength + 1, FIELD.halfLength - 1),
      z: clamp(spot.z + uz * dist, -FIELD.halfWidth + 1, FIELD.halfWidth - 1),
    };
    p.velocity = { x: 0, z: 0 };
  }
}

/** 페널티킥 배치(§11): 키커=페널티 마크, 수비 GK=골라인, 나머지=박스 밖·마크 뒤·공에서 9.15m. */
function penaltyRestart(state, attTeam, defTeam, F) {
  const dir = state.attackDirection[attTeam];
  const spot = { x: dir * (FIELD.halfLength - FIELD.penaltySpot), z: 0 };
  giveRestart(state, attTeam, spot);                       // 마크 최근접 필드 플레이어가 키커
  const kickerId = state.ball.carrierId;
  const gk = Object.values(state.players).find((p) => p.teamId === defTeam && p.role === 'GK' && !p.sentOff);
  if (gk) { gk.position = { x: dir * (FIELD.halfLength - 0.4), z: 0 }; gk.velocity = { x: 0, z: 0 }; }
  const backX = spot.x - dir * F.pkClearBack;              // 마크 뒤 & 박스 밖(11+10=21m > 16.5m)
  for (const p of Object.values(state.players)) {
    if (p.sentOff || p.id === kickerId || (gk && p.id === gk.id)) continue;
    const inBox = penaltyBoxOf(p.position.x, p.position.z, state.attackDirection[defTeam]) === 'own';
    if (inBox || dist2(p.position, spot) < F.wallDist) {
      p.position = { x: backX, z: clamp(p.position.z, -FIELD.halfWidth + 2, FIELD.halfWidth - 2) };
      p.velocity = { x: 0, z: 0 };
    }
  }
  log(state, 'RESTART', { kind: 'penalty', team: attTeam });
  resolvePenalty(state, attTeam, defTeam, F);
}

/**
 * 페널티킥은 프리킥이 아니다 — 규칙이 정한 별개의 세트피스다(Law 14).
 *
 * 예전에는 공을 마크에 놓고 **평범한 플레이를 재개**할 뿐이었다. 그래서 11m 에서 일반 GK
 * 모델이 각을 덮어 전환율이 45% 였다(실축 76%). 즉 박스 안에서 달려드는 값이 실제보다 쌌다.
 * 2026-08-26 실측이 그걸 그대로 보여줬다 — boxCaution 을 걷어낸 뒤 68세대 동안 PK 가
 * 17 → 32회로 **늘었다.** 탐색은 "박스에서 반칙하는 게 이득"을 옳게 찾아낸 것이고,
 * 틀린 쪽은 정책이 아니라 규칙이었다.
 *
 * 전환율을 상수로 박지 않는다. 기제로 만든다: 키커는 한쪽 구석을 노리고(빗나갈 수 있다),
 * GK 는 한쪽을 찍는다. **맞게 찍어야만** 막을 기회가 생긴다.
 */
function resolvePenalty(state, attTeam, defTeam, F) {
  const P = F.pk || {};
  const b = state.ball;
  const kicker = state.players[b.carrierId];
  const gk = Object.values(state.players).find((p) => p.teamId === defTeam && p.role === 'GK' && !p.sentOff);
  if (kicker) kicker.hasBall = false;
  b.carrierId = null; b.ownerId = null; b.mode = 'LOOSE'; b.velocity = { x: 0, y: 0, z: 0 };
  if (kicker) { b.lastTouchPlayerId = kicker.id; b.lastTouchTeamId = attTeam; }
  state._carryStart = null; state._decideAt = null;

  log(state, 'SHOT', { x: b.position.x, z: b.position.z, by: kicker ? kicker.id : null, team: attTeam, pk: true, seq: 0 });

  if (state.rng.chance(P.missProb ?? 0.06)) {          // 골문 밖 — 골킥
    log(state, 'PK_MISS', { team: attTeam });
    giveRestart(state, defTeam, goalKickSpot(state, defTeam));
    log(state, 'RESTART', { kind: 'goalkick', team: defTeam });
    return;
  }
  const kickSide = state.rng.chance(0.5) ? 1 : -1;
  const gkSide = state.rng.chance(0.5) ? 1 : -1;       // GK 는 도박을 한다 — 공보다 사람이 느리다
  if (gk && gkSide === kickSide && state.rng.chance(P.saveIfGuessed ?? 0.38)) {
    log(state, 'SAVE', { team: defTeam, by: gk.id, pk: true });
    gainControl(state, gk, null);
    return;
  }
  goalRestart(state, attTeam);
}

/** 반칙 → 직접 프리킥. 반칙한 팀의 자기 페널티 박스 안이면 페널티킥(§11). */
export function foulRestart(state, offender, victim, res) {
  const F = state.cfg.foul;
  const defTeam = offender.teamId, attTeam = victim.teamId;
  const spot = {
    x: clamp(victim.position.x, -FIELD.halfLength + 2, FIELD.halfLength - 2),
    z: clamp(victim.position.z, -FIELD.halfWidth + 2, FIELD.halfWidth - 2),
  };
  const isPk = penaltyBoxOf(spot.x, spot.z, state.attackDirection[defTeam]) === 'own';
  log(state, 'FOUL', { by: offender.id, team: defTeam, on: victim.id, sev: Math.round(res.severity * 100) / 100, pk: isPk, card: res.card || null });
  if (res.card) bookPlayer(state, offender, res.card);
  state._carryStart = null; state._decideAt = null;
  state.ball.mode = 'DEAD_BALL'; state.ball.velocity = { x: 0, y: 0, z: 0 }; state.ball._offside = null;
  if (isPk) { penaltyRestart(state, attTeam, defTeam, F); return; }
  giveRestart(state, attTeam, spot);
  pushBack(state, defTeam, spot, F.wallDist, null);
  log(state, 'RESTART', { kind: 'freekick', team: attTeam });
}
