import type { Stadium } from './stadiums';

export type GameMode = 'classic' | 'powers';

export type PowerType = 'dash' | 'overcharge' | 'freeze' | 'phase' | 'curve' | 'turbo';

export const ALL_POWERS: readonly PowerType[] = [
  'dash',
  'overcharge',
  'freeze',
  'phase',
  'curve',
  'turbo',
];

export interface PowerMeta {
  id: PowerType;
  name: string;
  subtitle: string;
  color: string;
  glow: string;
  /** Duration in 60 Hz ticks (0 = instant). */
  durationTicks: number;
}

export const POWER_META: Record<PowerType, PowerMeta> = {
  dash: {
    id: 'dash',
    name: 'Dash',
    subtitle: 'Zryw',
    color: '#38bdf8',
    glow: 'rgba(56, 189, 248, 0.45)',
    durationTicks: 0,
  },
  overcharge: {
    id: 'overcharge',
    name: 'Overcharge',
    subtitle: 'Super Strzał',
    color: '#f59e0b',
    glow: 'rgba(245, 158, 11, 0.45)',
    durationTicks: 4 * 60, // 4.0 s
  },
  freeze: {
    id: 'freeze',
    name: 'Freeze',
    subtitle: 'Stop-klatka',
    color: '#67e8f9',
    glow: 'rgba(103, 232, 249, 0.48)',
    durationTicks: 0,
  },
  phase: {
    id: 'phase',
    name: 'Phase',
    subtitle: 'Duch',
    color: '#a78bfa',
    glow: 'rgba(167, 139, 250, 0.45)',
    durationTicks: Math.round(2.5 * 60), // 2.5 s = 150 ticks
  },
  curve: {
    id: 'curve',
    name: 'Curve',
    subtitle: 'Podkręcenie',
    color: '#f472b6',
    glow: 'rgba(244, 114, 182, 0.45)',
    durationTicks: 4 * 60, // 4.0 s
  },
  turbo: {
    id: 'turbo',
    name: 'Turbo',
    subtitle: 'Przyspieszenie',
    color: '#34d399',
    glow: 'rgba(52, 211, 153, 0.45)',
    durationTicks: Math.round(3.5 * 60), // 3.5 s = 210 ticks
  },
};

export const ORB_SPAWN_INTERVAL_TICKS = 15 * 60; // 15.0 s of active play
export const ORB_MAX_ON_PITCH = 3;
export const ORB_RADIUS = 14;
export const ORB_SPAWN_ANIM_TICKS = Math.round(0.6 * 60); // 0.6 s = 36 ticks

export const FREEZE_RANGE = 200;
export const FREEZE_DURATION_TICKS = Math.round(0.75 * 60); // 0.75 s = 45 ticks
export const OVERCHARGE_MULTIPLIER = 1.65;
export const TURBO_MULTIPLIER = 1.28; // +28% acceleration & +28% terminal speed
export const DASH_IMPULSE = 4.35;
export const DASH_VISUAL_TICKS = 16;

export interface PowerOrb {
  id: number;
  type: PowerType;
  x: number;
  y: number;
  /** Counts down from ORB_SPAWN_ANIM_TICKS (36) to 0; collectable only once 0. */
  spawnTicks: number;
}

export interface ActivePlayerEffect {
  type: PowerType;
  progress: number; // 0..1 remaining
}

export function getPrimaryPlayerEffect(p: {
  phaseTicks: number;
  turboTicks: number;
  overchargeTicks: number;
  curveTicks: number;
}): ActivePlayerEffect | null {
  if (p.phaseTicks > 0) {
    return { type: 'phase', progress: p.phaseTicks / POWER_META.phase.durationTicks };
  }
  if (p.turboTicks > 0) {
    return { type: 'turbo', progress: p.turboTicks / POWER_META.turbo.durationTicks };
  }
  if (p.overchargeTicks > 0) {
    return { type: 'overcharge', progress: p.overchargeTicks / POWER_META.overcharge.durationTicks };
  }
  if (p.curveTicks > 0) {
    return { type: 'curve', progress: p.curveTicks / POWER_META.curve.durationTicks };
  }
  return null;
}

/**
 * Picks a random safe location on the pitch for a new orb:
 * - inside pitch lines (including rounded corner arcs) with margin,
 * - away from goal mouths,
 * - away from current player positions and other orbs.
 */
export function pickSafeOrbPosition(
  stadium: Stadium,
  players: ReadonlyArray<{ x: number; y: number }>,
  orbs: ReadonlyArray<{ x: number; y: number }>,
  rng: () => number = Math.random,
): { x: number; y: number } {
  const wallMargin = 40;
  const maxX = Math.max(40, stadium.width - wallMargin);
  const maxY = Math.max(40, stadium.height - wallMargin);
  const cr = stadium.cornerRadius;

  let bestX = 0;
  let bestY = 0;
  let bestScore = -Infinity;

  for (let i = 0; i < 48; i++) {
    const x = (rng() * 2 - 1) * maxX;
    const y = (rng() * 2 - 1) * maxY;

    // Respect rounded stadium corners.
    if (cr > 0) {
      const cx = stadium.width - cr;
      const cy = stadium.height - cr;
      if (Math.abs(x) > cx && Math.abs(y) > cy) {
        const dc = Math.hypot(Math.abs(x) - cx, Math.abs(y) - cy);
        if (dc > cr - wallMargin) continue;
      }
    }

    // Keep clear of goal mouths.
    if (Math.abs(x) > stadium.width - 95 && Math.abs(y) < stadium.goalHalf + 32) {
      continue;
    }

    let minPlayerDist = Infinity;
    for (const p of players) {
      const d = Math.hypot(x - p.x, y - p.y);
      if (d < minPlayerDist) minPlayerDist = d;
    }

    let minOrbDist = Infinity;
    for (const o of orbs) {
      const d = Math.hypot(x - o.x, y - o.y);
      if (d < minOrbDist) minOrbDist = d;
    }

    if (minPlayerDist >= 75 && minOrbDist >= 95) {
      return { x: Math.round(x), y: Math.round(y) };
    }

    const score = Math.min(minPlayerDist, minOrbDist * 0.9);
    if (score > bestScore) {
      bestScore = score;
      bestX = Math.round(x);
      bestY = Math.round(y);
    }
  }

  return { x: bestX, y: bestY };
}
