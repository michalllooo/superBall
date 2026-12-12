import type { ConcaveArc, Disc, Plane, Segment, StaticDisc, Vertex } from './types';

/**
 * Collision resolution functions. Each returns the impact speed (normal
 * relative velocity before the bounce) or 0 if nothing happened, which the
 * game layer turns into sound / particle events.
 */

/** Integrate one tick: HaxBall order — move first, then apply damping. */
export function integrate(d: Disc): void {
  d.x += d.vx;
  d.y += d.vy;
  d.vx *= d.damping;
  d.vy *= d.damping;
}

/** Dynamic disc vs dynamic disc (impulse based, mass weighted). */
export function collideDiscs(a: Disc, b: Disc): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const r = a.radius + b.radius;
  const d2 = dx * dx + dy * dy;
  if (d2 >= r * r || d2 === 0) return 0;
  const m = a.invMass + b.invMass;
  if (m === 0) return 0;
  const d = Math.sqrt(d2);
  const nx = dx / d;
  const ny = dy / d;
  const pen = r - d;
  const ka = a.invMass / m;
  const kb = b.invMass / m;
  a.x -= nx * pen * ka;
  a.y -= ny * pen * ka;
  b.x += nx * pen * kb;
  b.y += ny * pen * kb;
  const rv = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
  if (rv >= 0) return 0;
  const j = (-(1 + a.bCoef * b.bCoef) * rv) / m;
  a.vx -= nx * j * a.invMass;
  a.vy -= ny * j * a.invMass;
  b.vx += nx * j * b.invMass;
  b.vy += ny * j * b.invMass;
  return -rv;
}

/** Dynamic disc vs immovable round collider (goal posts). */
export function collideStaticDisc(d: Disc, s: StaticDisc): number {
  const dx = d.x - s.x;
  const dy = d.y - s.y;
  const r = d.radius + s.radius;
  const d2 = dx * dx + dy * dy;
  if (d2 >= r * r || d2 === 0) return 0;
  const dist = Math.sqrt(d2);
  const nx = dx / dist;
  const ny = dy / dist;
  return resolveAgainstNormal(d, nx, ny, r - dist, d.bCoef * s.bCoef);
}

/** One-sided segment (half-plane clipped to the segment's extent). */
export function collideSegment(d: Disc, s: Segment): number {
  const ex = s.bx - s.ax;
  const ey = s.by - s.ay;
  const len2 = ex * ex + ey * ey;
  const t = ((d.x - s.ax) * ex + (d.y - s.ay) * ey) / len2;
  if (t < 0 || t > 1) return 0; // corners handled by vertices
  const dist = (d.x - s.ax) * s.nx + (d.y - s.ay) * s.ny;
  // Only react when inside the "skin": slightly behind the wall is still
  // caught (fast ball), but far behind (other side of the stadium) is not.
  if (dist >= d.radius || dist < -d.radius * 2.5) return 0;
  return resolveAgainstNormal(d, s.nx, s.ny, d.radius - dist, d.bCoef * s.bCoef);
}

export function collidePlane(d: Disc, p: Plane): number {
  const dist = d.x * p.nx + d.y * p.ny - p.dist;
  if (dist >= d.radius) return 0;
  return resolveAgainstNormal(d, p.nx, p.ny, d.radius - dist, d.bCoef * p.bCoef);
}

export function collideVertex(d: Disc, v: Vertex): number {
  const dx = d.x - v.x;
  const dy = d.y - v.y;
  const d2 = dx * dx + dy * dy;
  if (d2 >= d.radius * d.radius || d2 === 0) return 0;
  const dist = Math.sqrt(d2);
  return resolveAgainstNormal(d, dx / dist, dy / dist, d.radius - dist, d.bCoef * v.bCoef);
}

/** Smooth concave quarter-circle corner collider (C1 continuous with tangent walls). */
export function collideConcaveArc(d: Disc, a: ConcaveArc): number {
  const dx = d.x - a.cx;
  const dy = d.y - a.cy;
  if (dx * a.sx < 0 || dy * a.sy < 0) return 0;
  const dist = Math.hypot(dx, dy);
  if (dist === 0) return 0;
  const maxCenterDist = a.radius - d.radius;
  if (dist <= maxCenterDist) return 0;
  if (a.kind !== 'bound' && dist > a.radius + d.radius * 2.5) return 0;
  const nx = -dx / dist;
  const ny = -dy / dist;
  return resolveAgainstNormal(d, nx, ny, dist - maxCenterDist, d.bCoef * a.bCoef);
}

function resolveAgainstNormal(d: Disc, nx: number, ny: number, pen: number, bounce: number): number {
  d.x += nx * pen;
  d.y += ny * pen;
  const vn = d.vx * nx + d.vy * ny;
  if (vn >= 0) return 0;
  d.vx -= nx * vn * (1 + bounce);
  d.vy -= ny * vn * (1 + bounce);
  return -vn;
}

/** Build a one-sided segment whose allowed side is towards `(towardX, towardY)`. */
export function segmentFacing(
  ax: number, ay: number, bx: number, by: number,
  towardX: number, towardY: number,
  bCoef: number, mask: number, kind: Segment['kind'] = 'wall',
): Segment {
  const ex = bx - ax;
  const ey = by - ay;
  const len = Math.hypot(ex, ey);
  let nx = -ey / len;
  let ny = ex / len;
  const mx = (ax + bx) / 2;
  const my = (ay + by) / 2;
  if ((towardX - mx) * nx + (towardY - my) * ny < 0) {
    nx = -nx;
    ny = -ny;
  }
  return { ax, ay, bx, by, nx, ny, bCoef, mask, kind };
}
