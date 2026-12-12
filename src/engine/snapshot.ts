import type { GameState } from '@shared/game/types';

/** Positions captured before a physics step, used for render interpolation. */
export interface PositionSnapshot {
  bx: number;
  by: number;
  players: Map<number, { x: number; y: number }>;
}

export function capturePositions(state: GameState, into?: PositionSnapshot): PositionSnapshot {
  const snap = into ?? { bx: 0, by: 0, players: new Map() };
  snap.bx = state.ball.x;
  snap.by = state.ball.y;
  for (const p of state.players) {
    const e = snap.players.get(p.id);
    if (e) {
      e.x = p.disc.x;
      e.y = p.disc.y;
    } else {
      snap.players.set(p.id, { x: p.disc.x, y: p.disc.y });
    }
  }
  return snap;
}
