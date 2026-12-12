import { segmentFacing } from '../physics/collision';
import {
  CollisionGroup,
  type ConcaveArc,
  type Plane,
  type Segment,
  type StaticDisc,
  type Vertex,
} from '../physics/types';

export type StadiumId = 'classic' | 'big' | 'rounded' | 'rounded_big' | 'futsal' | 'futsal_big';

export interface BallParams {
  radius: number;
  invMass: number;
  damping: number;
  bCoef: number;
}

export interface PlayerParams {
  radius: number;
  invMass: number;
  damping: number;
  bCoef: number;
  acceleration: number;
  kickingAcceleration: number;
  kickingDamping: number;
  kickStrength: number;
  /** Extra distance (beyond touching) at which a kick still connects. */
  kickRange: number;
}

export interface StadiumDef {
  id: StadiumId;
  name: string;
  description: string;
  maxPerTeam: number;
  /** Half width / half height of the playing field (lines). */
  width: number;
  height: number;
  /** Half size of the goal mouth. */
  goalHalf: number;
  goalDepth: number;
  /** Radius of rounded pitch corners (0 = sharp 90° corners). */
  cornerRadius: number;
  /** Radius of rounded back-of-goal corners (0 = rectangular goals). */
  goalCornerRadius: number;
  /** Half extents of the area players may roam (incl. outer margin). */
  boundsX: number;
  boundsY: number;
  centerRadius: number;
  postRadius: number;
  postBCoef: number;
  wallBCoef: number;
  ball: BallParams;
  player: PlayerParams;
}

export interface Goal {
  /** Team that DEFENDS this goal. */
  team: 'red' | 'blue';
  x: number;
  y0: number;
  y1: number;
  /** -1 for left goal, +1 for right goal. */
  side: -1 | 1;
}

export interface Stadium extends StadiumDef {
  segments: Segment[];
  arcs: ConcaveArc[];
  planes: Plane[];
  vertices: Vertex[];
  posts: StaticDisc[];
  goals: [Goal, Goal];
}

const HAX_PLAYER: PlayerParams = {
  radius: 15,
  invMass: 0.5,
  damping: 0.96,
  bCoef: 0.5,
  acceleration: 0.1,
  kickingAcceleration: 0.07,
  kickingDamping: 0.96,
  kickStrength: 5,
  kickRange: 4,
};

const HAX_BALL: BallParams = { radius: 10, invMass: 1, damping: 0.99, bCoef: 0.5 };
const FUTSAL_BALL: BallParams = { radius: 9, invMass: 1.1, damping: 0.992, bCoef: 0.55 };
const FUTSAL_PLAYER: PlayerParams = { ...HAX_PLAYER, kickStrength: 5.4, acceleration: 0.105 };

export const STADIUM_DEFS: Record<StadiumId, StadiumDef> = {
  classic: {
    id: 'classic',
    name: 'Classic',
    description: 'Legendarne wymiary HaxBalla. Idealne na 1v1 i 2v2.',
    maxPerTeam: 3,
    width: 370,
    height: 170,
    goalHalf: 64,
    goalDepth: 30,
    cornerRadius: 0,
    goalCornerRadius: 0,
    boundsX: 420,
    boundsY: 200,
    centerRadius: 75,
    postRadius: 8,
    postBCoef: 0.5,
    wallBCoef: 1,
    ball: HAX_BALL,
    player: HAX_PLAYER,
  },
  big: {
    id: 'big',
    name: 'Classic Big',
    description: 'Duże klasyczne boisko pod rozgrywki 3v3 i większe składy.',
    maxPerTeam: 4,
    width: 550,
    height: 240,
    goalHalf: 80,
    goalDepth: 40,
    cornerRadius: 0,
    goalCornerRadius: 0,
    boundsX: 610,
    boundsY: 275,
    centerRadius: 90,
    postRadius: 8,
    postBCoef: 0.5,
    wallBCoef: 1,
    ball: HAX_BALL,
    player: HAX_PLAYER,
  },
  rounded: {
    id: 'rounded',
    name: 'Rounded',
    description: 'Zaokrąglona arena bez ostrych rogów — płynne odbicia z narożników.',
    maxPerTeam: 3,
    width: 380,
    height: 175,
    goalHalf: 64,
    goalDepth: 32,
    cornerRadius: 80,
    goalCornerRadius: 20,
    boundsX: 424,
    boundsY: 219,
    centerRadius: 75,
    postRadius: 8,
    postBCoef: 0.5,
    wallBCoef: 1,
    ball: HAX_BALL,
    player: HAX_PLAYER,
  },
  rounded_big: {
    id: 'rounded_big',
    name: 'Rounded Big',
    description: 'Duża zaokrąglona arena pod 3v3+ — szybkie wrzutki po łuku bandy.',
    maxPerTeam: 4,
    width: 550,
    height: 245,
    goalHalf: 80,
    goalDepth: 40,
    cornerRadius: 115,
    goalCornerRadius: 24,
    boundsX: 602,
    boundsY: 297,
    centerRadius: 90,
    postRadius: 8,
    postBCoef: 0.5,
    wallBCoef: 1,
    ball: HAX_BALL,
    player: HAX_PLAYER,
  },
  futsal: {
    id: 'futsal',
    name: 'Futsal',
    description: 'Kompaktowy parkiet: mniejsze bramki, szybsza piłka, mocny strzał.',
    maxPerTeam: 3,
    width: 360,
    height: 165,
    goalHalf: 50,
    goalDepth: 26,
    cornerRadius: 0,
    goalCornerRadius: 0,
    boundsX: 400,
    boundsY: 192,
    centerRadius: 70,
    postRadius: 7,
    postBCoef: 0.6,
    wallBCoef: 1,
    ball: FUTSAL_BALL,
    player: FUTSAL_PLAYER,
  },
  futsal_big: {
    id: 'futsal_big',
    name: 'Futsal Big',
    description: 'Duża hala futsalowa — fizyka szybkiej piłki i mniejszych bramek na dużym placu.',
    maxPerTeam: 4,
    width: 540,
    height: 235,
    goalHalf: 62,
    goalDepth: 32,
    cornerRadius: 0,
    goalCornerRadius: 0,
    boundsX: 588,
    boundsY: 268,
    centerRadius: 85,
    postRadius: 7,
    postBCoef: 0.6,
    wallBCoef: 1,
    ball: FUTSAL_BALL,
    player: FUTSAL_PLAYER,
  },
};

const stadiumCache = new Map<StadiumId, Stadium>();

export function getStadium(id: StadiumId): Stadium {
  let s = stadiumCache.get(id);
  if (!s) {
    s = buildStadium(STADIUM_DEFS[id]);
    stadiumCache.set(id, s);
  }
  return s;
}

export function buildStadium(def: StadiumDef): Stadium {
  const {
    width: W,
    height: H,
    goalHalf: G,
    goalDepth: D,
    cornerRadius: CR,
    goalCornerRadius: GR,
    boundsX: BX,
    boundsY: BY,
  } = def;
  const B = CollisionGroup.BALL;
  const P = CollisionGroup.PLAYER;
  const wb = def.wallBCoef;
  const segments: Segment[] = [];
  const arcs: ConcaveArc[] = [];
  const vertices: Vertex[] = [];

  // Side lines (shortened by cornerRadius when rounded).
  const sideSpanX = W - CR;
  segments.push(segmentFacing(-sideSpanX, -H, sideSpanX, -H, 0, 0, wb, B));
  segments.push(segmentFacing(-sideSpanX, H, sideSpanX, H, 0, 0, wb, B));

  // End lines + Goals.
  const endSpanY = H - CR;
  for (const s of [-1, 1] as const) {
    const x = s * W;
    if (endSpanY > G) {
      segments.push(segmentFacing(x, -endSpanY, x, -G, 0, 0, wb, B));
      segments.push(segmentFacing(x, G, x, endSpanY, 0, 0, wb, B));
    }

    // Goal net (rectangular or smoothly rounded at the back).
    const netStraightEnd = s * (W + D - GR);
    const backX = s * (W + D);
    const goalInsideX = s * (W + D / 2);

    segments.push(segmentFacing(x, -G, netStraightEnd, -G, goalInsideX, 0, 0.1, B, 'net'));
    segments.push(segmentFacing(netStraightEnd, G, x, G, goalInsideX, 0, 0.1, B, 'net'));
    if (G - GR > 0) {
      segments.push(segmentFacing(backX, -(G - GR), backX, G - GR, x, 0, 0.1, B, 'net'));
    }

    if (GR > 0) {
      for (const sy of [-1, 1] as const) {
        arcs.push({
          cx: netStraightEnd,
          cy: sy * (G - GR),
          radius: GR,
          sx: s,
          sy,
          bCoef: 0.1,
          mask: B,
          kind: 'net',
        });
      }
    } else {
      for (const sy of [-1, 1]) {
        vertices.push({ x: backX, y: sy * G, bCoef: 0.1, mask: B });
      }
    }
  }

  // Pitch corners & outer player roaming corners.
  if (CR > 0) {
    const outerMargin = Math.min(BX - W, BY - H);
    const outerRadius = CR + Math.max(0, outerMargin);
    for (const sx of [-1, 1] as const) {
      for (const sy of [-1, 1] as const) {
        const cx = sx * (W - CR);
        const cy = sy * (H - CR);
        arcs.push({ cx, cy, radius: CR, sx, sy, bCoef: wb, mask: B, kind: 'wall' });
        arcs.push({ cx, cy, radius: outerRadius, sx, sy, bCoef: 0, mask: P, kind: 'bound' });
      }
    }
  } else {
    for (const sx of [-1, 1]) {
      for (const sy of [-1, 1]) {
        vertices.push({ x: sx * W, y: sy * H, bCoef: wb, mask: B });
      }
    }
  }

  const planes: Plane[] = [];
  const addBounds = (bx: number, by: number, mask: number, bCoef: number) => {
    planes.push({ nx: 1, ny: 0, dist: -bx, bCoef, mask });
    planes.push({ nx: -1, ny: 0, dist: -bx, bCoef, mask });
    planes.push({ nx: 0, ny: 1, dist: -by, bCoef, mask });
    planes.push({ nx: 0, ny: -1, dist: -by, bCoef, mask });
  };
  addBounds(BX, BY, P, 0);
  addBounds(BX, BY, B, 0.5);

  const posts: StaticDisc[] = [];
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      posts.push({ x: sx * W, y: sy * G, radius: def.postRadius, bCoef: def.postBCoef });
    }
  }

  return {
    ...def,
    segments,
    arcs,
    planes,
    vertices,
    posts,
    goals: [
      { team: 'red', x: -W, y0: -G, y1: G, side: -1 },
      { team: 'blue', x: W, y0: -G, y1: G, side: 1 },
    ],
  };
}
