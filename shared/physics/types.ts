/**
 * Core physics primitives. Pure data — no DOM, no rendering.
 * Units: world units (≈ pixels at zoom 1), velocities in units per tick (60 Hz),
 * exactly like HaxBall so its well-known constants translate 1:1.
 */

export const CollisionGroup = {
  BALL: 1 << 0,
  PLAYER: 1 << 1,
} as const;

export interface Disc {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  /** 0 = immovable (posts). */
  invMass: number;
  /** Velocity multiplier applied every tick (1 = no friction). */
  damping: number;
  /** Bounciness coefficient. Effective restitution = a.bCoef * b.bCoef. */
  bCoef: number;
  /** Which collision group this disc belongs to. */
  group: number;
}

/**
 * One-sided wall segment. `nx, ny` is the unit normal pointing to the side
 * where discs are allowed to be. Treating walls as one-sided half-planes
 * clipped to the segment extent makes them tunnelling-proof for fast balls.
 */
export interface Segment {
  ax: number;
  ay: number;
  bx: number;
  by: number;
  nx: number;
  ny: number;
  bCoef: number;
  /** Bitmask of groups this wall collides with. */
  mask: number;
  kind: 'wall' | 'net';
}

/** Infinite half-plane: allowed region is dot(p, n) >= dist. */
export interface Plane {
  nx: number;
  ny: number;
  dist: number;
  bCoef: number;
  mask: number;
}

/** Static point collider (segment corners). */
export interface Vertex {
  x: number;
  y: number;
  bCoef: number;
  mask: number;
}

export interface StaticDisc {
  x: number;
  y: number;
  radius: number;
  bCoef: number;
}

/**
 * Quarter-circle concave corner wall in quadrant `(sx, sy)`.
 * Keeps discs within `radius` of `(cx, cy)` whenever `(x - cx)*sx >= 0 && (y - cy)*sy >= 0`.
 */
export interface ConcaveArc {
  cx: number;
  cy: number;
  radius: number;
  sx: -1 | 1;
  sy: -1 | 1;
  bCoef: number;
  mask: number;
  kind: 'wall' | 'net' | 'bound';
}

export function makeDisc(p: Partial<Disc> & Pick<Disc, 'radius' | 'invMass' | 'damping' | 'bCoef' | 'group'>): Disc {
  return { x: 0, y: 0, vx: 0, vy: 0, ...p };
}
