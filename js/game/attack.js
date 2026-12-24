// 소유팀에서 공을 갖고 있지 않은 선수의 공격 목표를 배정한다.

import { policyFor } from './policy.js';
import { dBallOwn } from './shape.js';
import { oppGoalX } from './field.js';
import { assignByPolicy } from './offball.js';

/** 오프사이드 라인 world x = 세컨드-라스트 수비수 위치. 러너는 이 라인 안쪽(온사이드)에 묶인다. */
export function offsideLineX(state, team) {
  const dir = state.attackDirection[team];
  const xs = [];
  for (const p of Object.values(state.players)) if (p.teamId !== team && !p.sentOff) xs.push(p.position.x);
  if (xs.length < 2) return oppGoalX(dir);
  xs.sort((a, b) => dir * (b - a));   // 골문 쪽(전방)부터: dir+1 내림차순, dir-1 오름차순
  return xs[1];                        // [0]=최후방(보통 GK) 다음, 세컨드-라스트 수비
}

/** 역습에 대비해 뒤에 남길 선수를 제외하고 정책으로 목표를 고른다. */
export function assignAttackTargets(state, team) {
  const dir = state.attackDirection[team];
  const ball = state.ball.position;
  const carrierId = state.ball.carrierId;
  const olX = offsideLineX(state, team);
  const finalThird = dBallOwn(dir, ball.x) > 62;
  const players = Object.values(state.players).filter(
    (p) => p.teamId === team && p.role !== 'GK' && !p.sentOff && p.id !== carrierId);

  // 역습 대비(rest-defence)로 뒤에 남기는 인원. 2명이면 공격 시 자기 진영에 팀의 14% 밖에 안 남아
  // (실축 ~25%) 골키퍼 앞 40m 가 텅 빈다. 실제 팀은 백4 + 홀딩 미드를 남긴다.
  const restDefence = state.cfg?.shape?.restDefence ?? 3;
  const balance = new Set([...players].sort((a, b) => a.homeAnchor.ax - b.homeAnchor.ax)
    .slice(0, finalThird ? restDefence + 1 : restDefence).map((p) => p.id));

  // 역할별 좌표 공식을 쓰지 않는다. 각 지점의 득점 기대값으로 고르고, 폭·간격·라인은 그 결과로 생긴다
  // (docs/first_principle.md).
  // 팀별 정책망(자기대국) → 없으면 단일 정책
  const NET = policyFor(state.policy, team, 'attack');
  return assignByPolicy(state, team, players, balance, olX, state.cfg, NET);
}
