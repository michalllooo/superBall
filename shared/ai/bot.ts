import type { Stadium } from '../game/stadiums';
import { FREEZE_RANGE } from '../game/superpowers';
import type { GameState, PlayerInput, PlayerState, Team } from '../game/types';

/**
 * Lightweight steering-based bot. Each tick:
 *  1. Roles are assigned per team (attacker = best positioned to play the
 *     ball, defender = closest to own goal, others = support).
 *  2. A target point is chosen for the role.
 *  3. Steering converts "where I want to be" into an input direction,
 *     compensating for current velocity (so bots brake and don't overshoot).
 *  4. Kicks are only released when the ball would travel towards the
 *     opponent goal (or at least away from our own) — no self-sabotage.
 */

export type BotDifficulty = 'easy' | 'normal' | 'hard';

interface DifficultyProfile {
  thinkEvery: number;
  aimNoise: number;
  speed: number;
  shotCone: number;
  predict: number;
}

const DIFFICULTY: Record<BotDifficulty, DifficultyProfile> = {
  easy: { thinkEvery: 7, aimNoise: 30, speed: 0.8, shotCone: 0.55, predict: 0.5 },
  normal: { thinkEvery: 3, aimNoise: 14, speed: 0.95, shotCone: 0.72, predict: 0.85 },
  hard: { thinkEvery: 1, aimNoise: 5, speed: 1, shotCone: 0.82, predict: 1 },
};

type Role = 'attacker' | 'defender' | 'support';

const MAX_SPEED = 2.4; // terminal velocity for HaxBall acceleration/damping

export class BotBrain {
  private readonly prof: DifficultyProfile;
  private tx = 0;
  private ty = 0;
  private wantRun = false;
  private aimY = 0;
  private aimTimer = 0;
  private thinkTimer = 0;

  constructor(
    public readonly playerId: number,
    difficulty: BotDifficulty = 'normal',
  ) {
    this.prof = DIFFICULTY[difficulty];
    this.thinkTimer = Math.floor(Math.random() * this.prof.thinkEvery);
  }

  think(state: GameState, st: Stadium): PlayerInput {
    const me = state.players.find((p) => p.id === this.playerId);
    if (!me) return { x: 0, y: 0, kick: false };
    if (state.phase === 'goal' || state.phase === 'ended') {
      return this.steer(me, me.disc.x * 0.98, me.disc.y * 0.98, false, false);
    }

    const ball = state.ball;
    const d = me.disc;
    const attackSide = me.team === 'red' ? 1 : -1; // +x for red
    const rSum = d.radius + ball.radius;

    if (--this.aimTimer <= 0) this.pickAim(state, st, me.team);

    if (--this.thinkTimer <= 0) {
      this.thinkTimer = this.prof.thinkEvery;
      const role = roleOf(state, st, me);
      if (role === 'attacker') this.planAttack(state, st, me);
      else if (role === 'defender') this.planDefend(state, st, me);
      else this.planSupport(state, st, me);
      if (state.settings.gameMode === 'powers') {
        this.maybeDetourForOrb(state, st, me, role);
      }
      this.separate(state, me);
    }

    // Kick decision runs every tick for crisp timing.
    let kick = false;
    const dx = ball.x - d.x;
    const dy = ball.y - d.y;
    const dist = Math.hypot(dx, dy);
    if (dist - rSum < st.player.kickRange - 0.5 && dist > 0) {
      const nx = dx / dist;
      const ny = dy / dist;
      // Direction from ball to the aim point in the opponent goal.
      const gx = attackSide * st.width - ball.x;
      const gy = this.aimY - ball.y;
      const gl = Math.hypot(gx, gy) || 1;
      const shotAlign = (nx * gx + ny * gy) / gl;
      // Direction from ball to own goal (must never kick towards it).
      const ox = -attackSide * st.width - ball.x;
      const oy = -ball.y;
      const ol = Math.hypot(ox, oy) || 1;
      const ownAlign = (nx * ox + ny * oy) / ol;
      const forward = nx * attackSide;
      const inOwnHalf = ball.x * attackSide < 0;
      const pressure = nearestOpponentDist(state, me) < 70;

      if (ownAlign < 0.2) {
        if (shotAlign > this.prof.shotCone) kick = true;
        else if (inOwnHalf && forward > 0.15) kick = true; // clearance
        else if (pressure && forward > 0.35) kick = true;
      }
    }

    const out = this.steer(me, this.tx, this.ty, this.wantRun, kick);
    if (state.settings.gameMode === 'powers' && me.heldPower && me.powerArmed && state.phase === 'playing') {
      out.power = this.shouldActivatePower(state, st, me, dist, out.x, out.y);
    }
    return out;
  }

  private maybeDetourForOrb(state: GameState, st: Stadium, me: PlayerState, role: Role): void {
    if (me.heldPower || state.orbs.length === 0) return;
    const attackSide = me.team === 'red' ? 1 : -1;
    // Never abandon goal if ball is threatening our net.
    if (state.ball.x * -attackSide > st.width * 0.58) return;

    const maxDetour = role === 'defender' ? 95 : 155;
    let bestOrb: { x: number; y: number } | null = null;
    let bestDist = maxDetour;
    for (const orb of state.orbs) {
      if (orb.spawnTicks > 0) continue;
      const d = Math.hypot(orb.x - me.disc.x, orb.y - me.disc.y);
      if (d < bestDist) {
        bestDist = d;
        bestOrb = orb;
      }
    }
    if (bestOrb) {
      this.tx = bestOrb.x;
      this.ty = bestOrb.y;
      this.wantRun = true;
    }
  }

  private shouldActivatePower(
    state: GameState,
    st: Stadium,
    me: PlayerState,
    distToBall: number,
    ix: number,
    iy: number,
  ): boolean {
    const ball = state.ball;
    const d = me.disc;
    const attackSide = me.team === 'red' ? 1 : -1;
    const behindBall = (d.x - ball.x) * attackSide < 0;

    switch (me.heldPower) {
      case 'dash': {
        const targetDist = Math.hypot(this.tx - d.x, this.ty - d.y);
        return targetDist > 85 && Math.hypot(ix, iy) > 0.5;
      }
      case 'turbo':
        return distToBall > 95 || ball.vx * -attackSide > 2.2;
      case 'overcharge':
        return distToBall < 85 && behindBall;
      case 'curve':
        return distToBall < 85 && behindBall && ball.x * attackSide > -st.width * 0.25;
      case 'freeze': {
        if (distToBall > FREEZE_RANGE - 8) return false;
        const shotAtOurGoal = ball.vx * -attackSide > 1.9 && ball.x * -attackSide > -40;
        const oppHasBall = nearestOpponentToBall(state, me.team) < 34 && distToBall > 45;
        return shotAtOurGoal || oppHasBall;
      }
      case 'phase':
        return distToBall < 115 && nearestOpponentDist(state, me) < 50;
      default:
        return false;
    }
  }

  private pickAim(state: GameState, st: Stadium, team: Team): void {
    this.aimTimer = 40 + Math.floor(Math.random() * 40);
    const attackX = (team === 'red' ? 1 : -1) * st.width;
    // Aim away from the opponent closest to their goal (the "keeper").
    let keeperY = 0;
    let best = Infinity;
    for (const p of state.players) {
      if (p.team === team) continue;
      const dd = Math.abs(p.disc.x - attackX);
      if (dd < best) {
        best = dd;
        keeperY = p.disc.y;
      }
    }
    const g = st.goalHalf - st.ball.radius - 6;
    const base = keeperY > 0 ? -g * 0.7 : g * 0.7;
    this.aimY = clamp(base + (Math.random() * 2 - 1) * this.prof.aimNoise, -g, g);
  }

  private predictBall(state: GameState, me: PlayerState): [number, number] {
    const b = state.ball;
    const dist = Math.hypot(b.x - me.disc.x, b.y - me.disc.y);
    const t = clamp(dist / MAX_SPEED, 0, 45) * this.prof.predict;
    const k = (1 - Math.pow(b.damping, t)) / (1 - b.damping);
    return [b.x + b.vx * k, b.y + b.vy * k];
  }

  private planAttack(state: GameState, st: Stadium, me: PlayerState): void {
    const d = me.disc;
    const ball = state.ball;
    const attackSide = me.team === 'red' ? 1 : -1;
    const [bx, by] = this.predictBall(state, me);
    const rSum = d.radius + ball.radius;

    // Desired ball travel direction: towards the aim point.
    let gx = attackSide * st.width - bx;
    let gy = this.aimY - by;
    const gl = Math.hypot(gx, gy) || 1;
    gx /= gl;
    gy /= gl;
    const px = -gy;
    const py = gx;

    const rx = d.x - bx;
    const ry = d.y - by;
    const along = rx * gx + ry * gy; // < 0 means we're behind the ball (good)
    const lateral = rx * px + ry * py;

    if (along < -ball.radius && Math.abs(lateral) < rSum * 0.55) {
      // Lined up: drive through the ball.
      this.tx = bx + gx * 30;
      this.ty = by + gy * 30;
      this.wantRun = true;
    } else if (along < rSum * 0.3) {
      // Behind but off-line: get to the shooting spot.
      this.tx = bx - gx * (rSum + 4);
      this.ty = by - gy * (rSum + 4);
      this.wantRun = Math.hypot(rx, ry) > rSum * 2;
    } else {
      // In front of the ball: circle around it, never through it.
      const side = Math.abs(lateral) > 2 ? Math.sign(lateral) : by * attackSide > 0 ? -1 : 1;
      const wide = rSum + 16 + (along > rSum * 2 ? 0 : 10);
      this.tx = bx - gx * rSum * 0.9 + px * side * wide;
      this.ty = by - gy * rSum * 0.9 + py * side * wide;
      this.wantRun = true;
    }
    this.clampTarget(st);
  }

  private planDefend(state: GameState, st: Stadium, me: PlayerState): void {
    const d = me.disc;
    const ball = state.ball;
    const attackSide = me.team === 'red' ? 1 : -1;
    const goalX = -attackSide * st.width;
    const [bx, by] = this.predictBall(state, me);

    const vx = bx - goalX;
    const vy = by;
    const L = Math.hypot(vx, vy) || 1;
    const ballDist = Math.hypot(ball.x - d.x, ball.y - d.y);
    const goalSide = (d.x - ball.x) * -attackSide > 0; // between ball and our goal
    const inOwnThird = (ball.x * attackSide) < -st.width * 0.35;

    if (inOwnThird && goalSide && ballDist < 90) {
      // Step up and clear: approach from our goal side so the kick goes out.
      const nx = vx / L;
      const ny = vy / L;
      this.tx = bx - nx * (d.radius + ball.radius);
      this.ty = by - ny * (d.radius + ball.radius);
      this.wantRun = true;
    } else {
      const k = clamp(L * 0.38, d.radius + st.postRadius + 14, 160);
      this.tx = goalX + (vx / L) * k;
      this.ty = clamp((vy / L) * k, -st.goalHalf - 10, st.goalHalf + 10);
      this.wantRun = false;
    }
    this.clampTarget(st);
  }

  private planSupport(state: GameState, st: Stadium, me: PlayerState): void {
    const ball = state.ball;
    const attackSide = me.team === 'red' ? 1 : -1;
    this.tx = clamp(ball.x - attackSide * 140, -st.width * 0.8, st.width * 0.8);
    this.ty = clamp(-ball.y * 0.55 + (me.id % 2 ? 60 : -60), -st.height * 0.8, st.height * 0.8);
    this.wantRun = false;
  }

  private separate(state: GameState, me: PlayerState): void {
    for (const p of state.players) {
      if (p === me || p.team !== me.team) continue;
      const dx = this.tx - p.disc.x;
      const dy = this.ty - p.disc.y;
      const dd = Math.hypot(dx, dy);
      if (dd < 45 && dd > 0) {
        this.tx += (dx / dd) * (45 - dd);
        this.ty += (dy / dd) * (45 - dd);
      }
    }
  }

  private clampTarget(st: Stadium): void {
    this.tx = clamp(this.tx, -st.boundsX + 16, st.boundsX - 16);
    this.ty = clamp(this.ty, -st.boundsY + 16, st.boundsY - 16);
  }

  private steer(me: PlayerState, tx: number, ty: number, run: boolean, kick: boolean): PlayerInput {
    const d = me.disc;
    const dx = tx - d.x;
    const dy = ty - d.y;
    const dist = Math.hypot(dx, dy);
    const maxV = MAX_SPEED * this.prof.speed;
    const speed = run ? maxV : Math.min(maxV, dist * 0.09);
    let ix = 0;
    let iy = 0;
    if (dist > 0.5) {
      const desX = (dx / dist) * speed;
      const desY = (dy / dist) * speed;
      ix = desX - d.vx;
      iy = desY - d.vy;
      const l = Math.hypot(ix, iy);
      if (l < 0.04) {
        ix = iy = 0;
      } else {
        ix = (ix / l) * this.prof.speed;
        iy = (iy / l) * this.prof.speed;
      }
    } else {
      // Brake.
      const l = Math.hypot(d.vx, d.vy);
      if (l > 0.08) {
        ix = -d.vx / l;
        iy = -d.vy / l;
      }
    }
    return { x: ix, y: iy, kick: kick && me.kickArmed };
  }
}

function roleOf(state: GameState, st: Stadium, me: PlayerState): Role {
  const team = state.players.filter((p) => p.team === me.team);
  if (team.length === 1) return 'attacker';
  const ball = state.ball;
  const attackSide = me.team === 'red' ? 1 : -1;
  const goalX = -attackSide * st.width;

  // Attacker: cheapest to reach the ball, penalising being on the wrong side.
  let attacker = team[0];
  let bestCost = Infinity;
  for (const p of team) {
    const dist = Math.hypot(ball.x - p.disc.x, ball.y - p.disc.y);
    const wrongSide = (p.disc.x - ball.x) * attackSide > 0 ? 50 : 0;
    const cost = dist + wrongSide + (p.isBot ? 0 : -40); // humans tend to go for the ball
    if (cost < bestCost) {
      bestCost = cost;
      attacker = p;
    }
  }
  if (attacker === me) return 'attacker';

  let defender: PlayerState | null = null;
  let bestD = Infinity;
  for (const p of team) {
    if (p === attacker) continue;
    const dd = Math.hypot(p.disc.x - goalX, p.disc.y);
    if (dd < bestD) {
      bestD = dd;
      defender = p;
    }
  }
  return defender === me ? 'defender' : 'support';
}

function nearestOpponentDist(state: GameState, me: PlayerState): number {
  let best = Infinity;
  for (const p of state.players) {
    if (p.team === me.team) continue;
    best = Math.min(best, Math.hypot(p.disc.x - me.disc.x, p.disc.y - me.disc.y));
  }
  return best;
}

function nearestOpponentToBall(state: GameState, myTeam: Team): number {
  let best = Infinity;
  for (const p of state.players) {
    if (p.team === myTeam) continue;
    best = Math.min(best, Math.hypot(p.disc.x - state.ball.x, p.disc.y - state.ball.y));
  }
  return best;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}
