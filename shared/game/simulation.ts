import {
  collideConcaveArc,
  collideDiscs,
  collidePlane,
  collideSegment,
  collideStaticDisc,
  collideVertex,
  integrate,
} from '../physics/collision';
import { CollisionGroup, makeDisc, type Disc } from '../physics/types';
import type { Stadium } from './stadiums';
import {
  ALL_POWERS,
  DASH_IMPULSE,
  DASH_VISUAL_TICKS,
  FREEZE_DURATION_TICKS,
  FREEZE_RANGE,
  ORB_MAX_ON_PITCH,
  ORB_RADIUS,
  ORB_SPAWN_ANIM_TICKS,
  ORB_SPAWN_INTERVAL_TICKS,
  OVERCHARGE_MULTIPLIER,
  pickSafeOrbPosition,
  POWER_META,
  TURBO_MULTIPLIER,
} from './superpowers';
import {
  TICK_RATE,
  type GameEvent,
  type GameState,
  type MatchSettings,
  type PlayerProfile,
  type PlayerState,
  type Team,
} from './types';

/**
 * Authoritative, deterministic match simulation. Shared by the local game
 * and the Node server. Classic mode runs 100% unmodified HaxBall physics;
 * Superpowers mode adds orbs and the 6 ability modifiers when enabled.
 */

export const GOAL_CELEBRATION_TICKS = 2 * TICK_RATE;
const SOUND_MIN_SPEED = 0.6;

export const otherTeam = (t: Team): Team => (t === 'red' ? 'blue' : 'red');

export function createGame(settings: MatchSettings, stadium: Stadium): GameState {
  const b = stadium.ball;
  return {
    tick: 0,
    settings: { gameMode: 'classic', ...settings },
    ball: makeDisc({
      radius: b.radius,
      invMass: b.invMass,
      damping: b.damping,
      bCoef: b.bCoef,
      group: CollisionGroup.BALL,
    }),
    players: [],
    orbs: [],
    orbSpawnTicks: 0,
    nextOrbId: 1,
    ballFreezeTicks: 0,
    ballFreezeX: 0,
    ballFreezeY: 0,
    ballSpin: 0,
    ballSuperTicks: 0,
    score: { red: 0, blue: 0 },
    phase: 'kickoff',
    phaseTimer: 0,
    clockTicks: 0,
    overtime: false,
    kickoffTeam: 'red',
    lastTouch: null,
    stats: { possessionTicks: { red: 0, blue: 0 }, shots: { red: 0, blue: 0 } },
    goals: [],
    winner: null,
    events: [],
  };
}

export function addPlayer(
  state: GameState,
  stadium: Stadium,
  profile: PlayerProfile,
  team: Team,
  isBot: boolean,
): PlayerState {
  const pp = stadium.player;
  const id = state.players.reduce((m, p) => Math.max(m, p.id), 0) + 1;
  const player: PlayerState = {
    ...profile,
    id,
    team,
    isBot,
    disc: makeDisc({
      radius: pp.radius,
      invMass: pp.invMass,
      damping: pp.damping,
      bCoef: pp.bCoef,
      group: CollisionGroup.PLAYER,
    }),
    input: { x: 0, y: 0, kick: false, power: false },
    kicking: false,
    kickArmed: true,
    powerArmed: true,
    heldPower: null,
    overchargeTicks: 0,
    phaseTicks: 0,
    curveTicks: 0,
    turboTicks: 0,
    dashTicks: 0,
    lastMoveX: team === 'red' ? 1 : -1,
    lastMoveY: 0,
    lastLateralSign: 1,
  };
  state.players.push(player);
  return player;
}

export function removePlayer(state: GameState, playerId: number): void {
  const idx = state.players.findIndex((p) => p.id === playerId);
  if (idx !== -1) state.players.splice(idx, 1);
}

function maxPitchYAtX(x: number, stadium: Stadium): number {
  const r = stadium.player.radius;
  const baseMaxY = Math.max(r * 1.5, stadium.height - r - 10);
  const cr = stadium.cornerRadius;
  if (cr <= 0) return baseMaxY;
  const dx = Math.abs(x) - (stadium.width - cr);
  if (dx <= 0) return baseMaxY;
  const safeR = Math.max(0, cr - r - 8);
  const dy = Math.sqrt(Math.max(0, safeR * safeR - dx * dx));
  return Math.min(baseMaxY, Math.max(r * 1.2, stadium.height - cr + dy));
}

/**
 * Dynamically lays out any number of players (1, 5, 12, 30+) on their half
 * of the pitch in balanced columns without overlapping or crossing lines.
 */
export function computeTeamSpawnPositions(
  count: number,
  stadium: Stadium,
  team: Team,
): Array<{ x: number; y: number }> {
  if (count <= 0) return [];
  const dir = team === 'red' ? -1 : 1;
  const r = stadium.player.radius;
  const minDistX = Math.min(stadium.width * 0.45, stadium.centerRadius + r + 8);
  const maxDistX = Math.max(minDistX + r * 2, stadium.width - stadium.postRadius - r - 12);
  const maxY = Math.max(r * 1.5, stadium.height - r - 10);

  const maxCols = Math.max(1, Math.floor((maxDistX - minDistX) / (r * 2.25)) + 1);
  let cols = 1;
  if (count === 1) cols = 1;
  else if (count <= 3) cols = 2;
  else if (count <= 8) cols = Math.min(3, Math.ceil(count / 2));
  else {
    const aspect = (maxDistX - minDistX) / (maxY * 2);
    cols = Math.max(3, Math.ceil(Math.sqrt(count * aspect)) + 1);
  }
  cols = Math.min(cols, count, maxCols);

  const base = Math.floor(count / cols);
  const rem = count % cols;
  const out: Array<{ x: number; y: number }> = [];

  for (let c = 0; c < cols; c++) {
    const rows = base + (c >= cols - rem ? 1 : 0);
    const tx =
      cols === 1
        ? 0.42
        : cols === 2
          ? c === 0
            ? 0.16
            : 0.68
          : c / (cols - 1);
    const x = dir * (minDistX + tx * (maxDistX - minDistX));
    const colMaxY = maxPitchYAtX(x, stadium);

    if (rows === 1) {
      out.push({ x, y: 0 });
    } else {
      const spanY = Math.min(colMaxY, Math.max(r * 2.55 * ((rows - 1) / 2), colMaxY * 0.42));
      for (let row = 0; row < rows; row++) {
        const y = -spanY + (row / (rows - 1)) * (spanY * 2);
        out.push({ x, y });
      }
    }
  }
  return out;
}

/**
 * Picks a non-overlapping spawn position on `team`'s half when a spectator is
 * moved onto the pitch mid-match.
 */
export function findSafeSpawnPosition(
  state: GameState,
  stadium: Stadium,
  team: Team,
): { x: number; y: number } {
  const dir = team === 'red' ? -1 : 1;
  const r = stadium.player.radius;
  const minDistX = Math.min(stadium.width * 0.45, stadium.centerRadius + r + 10);
  const maxDistX = Math.max(minDistX + r * 2, stadium.width - stadium.postRadius - r - 14);

  let bestX = dir * (minDistX + (maxDistX - minDistX) * 0.55);
  let bestY = 0;
  let bestClearance = -Infinity;

  const cols = 6;
  const rows = 7;
  for (let c = 0; c < cols; c++) {
    const x = dir * (minDistX + ((c + 0.5) / cols) * (maxDistX - minDistX));
    const colMaxY = maxPitchYAtX(x, stadium);
    for (let row = 0; row < rows; row++) {
      const ry = ((row / (rows - 1)) * 2 - 1) * colMaxY;
      let minClear = Math.hypot(x - state.ball.x, ry - state.ball.y) - (r + state.ball.radius);
      for (const p of state.players) {
        const d = Math.hypot(x - p.disc.x, ry - p.disc.y) - (r + p.disc.radius);
        if (d < minClear) minClear = d;
      }
      if (minClear > bestClearance) {
        bestClearance = minClear;
        bestX = x;
        bestY = ry;
      }
    }
  }
  return { x: bestX, y: bestY };
}

function clearActivePowerEffects(state: GameState): void {
  state.ballFreezeTicks = 0;
  state.ballSpin = 0;
  state.ballSuperTicks = 0;
  for (const p of state.players) {
    p.overchargeTicks = 0;
    p.phaseTicks = 0;
    p.curveTicks = 0;
    p.turboTicks = 0;
    p.dashTicks = 0;
    p.powerArmed = false;
  }
}

/**
 * Resets positions for kickoff (called after a goal and at match start).
 * Clears active timed effects while preserving unactivated held powers.
 */
export function resetPositions(state: GameState, stadium: Stadium): void {
  const ball = state.ball;
  ball.x = ball.y = ball.vx = ball.vy = 0;
  clearActivePowerEffects(state);
  for (const team of ['red', 'blue'] as Team[]) {
    const members = state.players.filter((p) => p.team === team);
    const slots = computeTeamSpawnPositions(members.length, stadium, team);
    members.forEach((p, i) => {
      const slot = slots[i] ?? { x: (team === 'red' ? -0.5 : 0.5) * stadium.width, y: 0 };
      p.disc.x = slot.x;
      p.disc.y = slot.y;
      p.disc.vx = p.disc.vy = 0;
      p.kickArmed = false;
      p.lastMoveX = team === 'red' ? 1 : -1;
      p.lastMoveY = 0;
    });
  }
  state.lastTouch = null;
  state.events.push({ type: 'reset' });
}

/**
 * Starts a brand-new match or Rematch: clears all held powers, removes all
 * orbs on the pitch, and resets the 15-second orb spawn timer.
 */
export function startMatch(state: GameState, stadium: Stadium, firstKickoff: Team = 'red'): void {
  state.score = { red: 0, blue: 0 };
  state.clockTicks = 0;
  state.overtime = false;
  state.stats = { possessionTicks: { red: 0, blue: 0 }, shots: { red: 0, blue: 0 } };
  state.goals = [];
  state.winner = null;
  state.kickoffTeam = firstKickoff;
  state.phase = 'kickoff';
  state.orbs = [];
  state.orbSpawnTicks = 0;
  state.nextOrbId = 1;
  for (const p of state.players) {
    p.heldPower = null;
  }
  resetPositions(state, stadium);
  state.events.push({ type: 'kickoff', team: firstKickoff, first: true });
}

function registerTouch(state: GameState, p: PlayerState): void {
  state.lastTouch = { playerId: p.id, team: p.team, tick: state.tick, shotCounted: false };
}

function maybeCountKickShot(state: GameState, stadium: Stadium, p: PlayerState): void {
  if (state.phase !== 'kickoff' && state.phase !== 'playing') return;
  const ball = state.ball;
  const attackSide = p.team === 'red' ? 1 : -1;
  const vxFwd = ball.vx * attackSide;
  if (vxFwd <= 1.2) return;
  const distToGoalX = Math.max(0, stadium.width - ball.x * attackSide);
  const predY = ball.y + ball.vy * Math.min(distToGoalX / vxFwd, 140);
  const aimedNearGoal = Math.abs(predY) <= stadium.goalHalf * 1.65;
  const attackingHalfShot = ball.x * attackSide >= -stadium.width * 0.15 && Math.abs(predY) <= stadium.height * 0.95;
  if (aimedNearGoal || attackingHalfShot) {
    state.stats.shots[p.team]++;
    if (state.lastTouch) state.lastTouch.shotCounted = true;
  }
}

function activatePlayerPower(state: GameState, p: PlayerState): void {
  const power = p.heldPower;
  if (!power) return;
  if (state.phase !== 'kickoff' && state.phase !== 'playing') return;

  const d = p.disc;
  const ball = state.ball;
  const ev = state.events;

  switch (power) {
    case 'dash': {
      d.vx += p.lastMoveX * DASH_IMPULSE;
      d.vy += p.lastMoveY * DASH_IMPULSE;
      p.dashTicks = DASH_VISUAL_TICKS;
      p.heldPower = null;
      ev.push({ type: 'power_use', playerId: p.id, power: 'dash', x: d.x, y: d.y });
      break;
    }
    case 'overcharge': {
      p.overchargeTicks = POWER_META.overcharge.durationTicks;
      p.heldPower = null;
      ev.push({ type: 'power_use', playerId: p.id, power: 'overcharge', x: d.x, y: d.y });
      break;
    }
    case 'freeze': {
      const dist = Math.hypot(ball.x - d.x, ball.y - d.y);
      if (dist > FREEZE_RANGE) {
        // Out of range: do NOT consume the power, only emit range-ring feedback.
        ev.push({ type: 'freeze_miss', playerId: p.id, x: d.x, y: d.y, range: FREEZE_RANGE });
        return;
      }
      state.ballFreezeTicks = FREEZE_DURATION_TICKS;
      state.ballFreezeX = ball.x;
      state.ballFreezeY = ball.y;
      ball.vx = 0;
      ball.vy = 0;
      state.ballSpin = 0;
      p.heldPower = null;
      ev.push({ type: 'power_use', playerId: p.id, power: 'freeze', x: ball.x, y: ball.y });
      break;
    }
    case 'phase': {
      p.phaseTicks = POWER_META.phase.durationTicks;
      p.heldPower = null;
      ev.push({ type: 'power_use', playerId: p.id, power: 'phase', x: d.x, y: d.y });
      break;
    }
    case 'curve': {
      p.curveTicks = POWER_META.curve.durationTicks;
      p.heldPower = null;
      ev.push({ type: 'power_use', playerId: p.id, power: 'curve', x: d.x, y: d.y });
      break;
    }
    case 'turbo': {
      p.turboTicks = POWER_META.turbo.durationTicks;
      p.heldPower = null;
      ev.push({ type: 'power_use', playerId: p.id, power: 'turbo', x: d.x, y: d.y });
      break;
    }
  }
}

/** Advance the simulation by exactly one fixed tick. */
export function step(state: GameState, stadium: Stadium): void {
  state.tick++;
  const pp = stadium.player;
  const ball = state.ball;
  const ev = state.events;
  const isPowers = state.settings.gameMode === 'powers';

  if (isPowers) {
    for (const orb of state.orbs) {
      if (orb.spawnTicks > 0) orb.spawnTicks--;
    }
    for (const p of state.players) {
      if (p.overchargeTicks > 0) p.overchargeTicks--;
      if (p.phaseTicks > 0) p.phaseTicks--;
      if (p.curveTicks > 0) p.curveTicks--;
      if (p.turboTicks > 0) p.turboTicks--;
      if (p.dashTicks > 0) p.dashTicks--;
    }
    if (state.ballSuperTicks > 0) state.ballSuperTicks--;
  }

  // 1) Player input: acceleration, superpower activation & kick.
  for (const p of state.players) {
    const d = p.disc;
    const inp = p.input;
    if (!inp.kick) p.kickArmed = true;
    p.kicking = inp.kick;

    let ix = inp.x;
    let iy = inp.y;
    const len = Math.hypot(ix, iy);
    if (len > 1) {
      ix /= len;
      iy /= len;
    }

    if (isPowers) {
      if (len > 0.05) {
        const inv = 1 / Math.max(len, 1e-6);
        p.lastMoveX = inp.x * inv;
        p.lastMoveY = inp.y * inv;
        if (Math.abs(iy) > 0.15) p.lastLateralSign = iy > 0 ? 1 : -1;
      }
      const wantPower = !!inp.power;
      if (!wantPower) p.powerArmed = true;
      if (wantPower && p.powerArmed && p.heldPower) {
        p.powerArmed = false;
        activatePlayerPower(state, p);
      }
    }

    const baseAcc = p.kicking ? pp.kickingAcceleration : pp.acceleration;
    const acc = isPowers && p.turboTicks > 0 ? baseAcc * TURBO_MULTIPLIER : baseAcc;
    d.vx += ix * acc;
    d.vy += iy * acc;
    d.damping = p.kicking ? pp.kickingDamping : pp.damping;

    if (p.kicking && p.kickArmed) {
      const dx = ball.x - d.x;
      const dy = ball.y - d.y;
      const dist = Math.hypot(dx, dy);
      if (dist > 0 && dist - d.radius - ball.radius < pp.kickRange) {
        const nx = dx / dist;
        const ny = dy / dist;

        let kickMult = 1;
        if (isPowers) {
          // A kick breaks Freeze early.
          if (state.ballFreezeTicks > 0) {
            state.ballFreezeTicks = 0;
          }
          if (p.overchargeTicks > 0) {
            kickMult = OVERCHARGE_MULTIPLIER;
            p.overchargeTicks = 0;
            state.ballSuperTicks = 48;
            ev.push({
              type: 'power_kick',
              playerId: p.id,
              power: 'overcharge',
              x: ball.x,
              y: ball.y,
              dirX: nx,
              dirY: ny,
            });
          } else {
            state.ballSpin *= 0.25;
          }
        }

        ball.vx += nx * pp.kickStrength * kickMult * ball.invMass;
        ball.vy += ny * pp.kickStrength * kickMult * ball.invMass;

        if (isPowers && p.curveTicks > 0) {
          // Perpendicular unit vector relative to the kick direction.
          const px = -ny;
          const py = nx;
          const vPerp = d.vx * px + d.vy * py;
          if (Math.abs(vPerp) > 0.18) {
            state.ballSpin = Math.max(-1.35, Math.min(1.35, vPerp * 0.65));
          } else {
            state.ballSpin = p.lastLateralSign * 0.85;
          }
          p.curveTicks = 0;
          ev.push({
            type: 'power_kick',
            playerId: p.id,
            power: 'curve',
            x: ball.x,
            y: ball.y,
            dirX: nx,
            dirY: ny,
          });
        }

        p.kickArmed = false;
        registerTouch(state, p);
        maybeCountKickShot(state, stadium, p);
        ev.push({
          type: 'kick',
          playerId: p.id,
          x: ball.x,
          y: ball.y,
          power: Math.hypot(ball.vx, ball.vy),
          dirX: nx,
          dirY: ny,
        });
      }
    }
  }

  // 2) Integrate (with Freeze lock & Magnus curve in Superpowers mode).
  if (isPowers && state.ballFreezeTicks > 0) {
    state.ballFreezeTicks--;
    ball.x = state.ballFreezeX;
    ball.y = state.ballFreezeY;
    ball.vx = 0;
    ball.vy = 0;
  } else {
    if (isPowers && Math.abs(state.ballSpin) > 0.005) {
      const spd = Math.hypot(ball.vx, ball.vy);
      if (spd > 0.15) {
        const dTheta = state.ballSpin * 0.038 * Math.min(1.25, Math.max(0.25, spd / 4.2));
        const cos = Math.cos(dTheta);
        const sin = Math.sin(dTheta);
        const nvx = ball.vx * cos - ball.vy * sin;
        const nvy = ball.vx * sin + ball.vy * cos;
        ball.vx = nvx;
        ball.vy = nvy;
      }
      state.ballSpin *= 0.984;
      if (Math.abs(state.ballSpin) <= 0.005) state.ballSpin = 0;
    }
    integrate(ball);
  }
  for (const p of state.players) integrate(p.disc);

  // 3) Collisions: dynamic pairs.
  const players = state.players;
  const frozenBall = isPowers && state.ballFreezeTicks > 0;
  for (let i = 0; i < players.length; i++) {
    const a = players[i];
    if (frozenBall) {
      const s = collideStaticDisc(a.disc, {
        x: state.ballFreezeX,
        y: state.ballFreezeY,
        radius: ball.radius,
        bCoef: ball.bCoef,
      });
      if (s > SOUND_MIN_SPEED) ev.push({ type: 'touch', playerId: a.id, x: ball.x, y: ball.y, speed: s });
    } else {
      const s = collideDiscs(a.disc, ball);
      if (s > 0) {
        registerTouch(state, a);
        if (s > SOUND_MIN_SPEED) ev.push({ type: 'touch', playerId: a.id, x: ball.x, y: ball.y, speed: s });
      }
    }

    for (let j = i + 1; j < players.length; j++) {
      const b = players[j];
      if (isPowers && (a.phaseTicks > 0 || b.phaseTicks > 0)) {
        continue; // Ghost through other players while Phase is active.
      }
      if (isPowers && smoothSeparateAfterPhase(a.disc, b.disc)) {
        continue;
      }
      const bs = collideDiscs(a.disc, b.disc);
      if (bs > 1.2) ev.push({ type: 'bump', x: (a.disc.x + b.disc.x) / 2, y: (a.disc.y + b.disc.y) / 2, speed: bs });
    }
  }

  // Static geometry.
  const prevEventsLen = ev.length;
  collideStatic(ball, stadium, ev, true);
  if (isPowers && ev.length > prevEventsLen && Math.abs(state.ballSpin) > 0) {
    state.ballSpin *= 0.6;
  }
  for (const p of players) collideStatic(p.disc, stadium, ev, false);

  // Orb trigger pickup (never blocks players or the ball).
  if (isPowers && (state.phase === 'kickoff' || state.phase === 'playing') && state.orbs.length > 0) {
    for (let oi = state.orbs.length - 1; oi >= 0; oi--) {
      const orb = state.orbs[oi];
      if (orb.spawnTicks > 0) continue;
      let winner: PlayerState | null = null;
      let bestDist = Infinity;
      for (const p of players) {
        const dist = Math.hypot(p.disc.x - orb.x, p.disc.y - orb.y);
        if (dist <= p.disc.radius + ORB_RADIUS && dist < bestDist) {
          bestDist = dist;
          winner = p;
        }
      }
      if (winner) {
        winner.heldPower = orb.type;
        state.orbs.splice(oi, 1);
        ev.push({ type: 'power_pickup', playerId: winner.id, power: orb.type, x: orb.x, y: orb.y });
      }
    }
  }

  // 4) Phase logic.
  switch (state.phase) {
    case 'kickoff':
      applyKickoffBarrier(state, stadium);
      if (ball.vx !== 0 || ball.vy !== 0 || ball.x !== 0 || ball.y !== 0) state.phase = 'playing';
      break;
    case 'playing':
      state.clockTicks++;
      if (state.lastTouch) state.stats.possessionTicks[state.lastTouch.team]++;
      if (isPowers && state.orbs.length < ORB_MAX_ON_PITCH) {
        state.orbSpawnTicks++;
        if (state.orbSpawnTicks >= ORB_SPAWN_INTERVAL_TICKS) {
          state.orbSpawnTicks = 0;
          const pos = pickSafeOrbPosition(
            stadium,
            players.map((p) => p.disc),
            state.orbs,
          );
          const power = ALL_POWERS[(Math.random() * ALL_POWERS.length) | 0];
          const orb = {
            id: state.nextOrbId++,
            type: power,
            x: pos.x,
            y: pos.y,
            spawnTicks: ORB_SPAWN_ANIM_TICKS,
          };
          state.orbs.push(orb);
          ev.push({ type: 'orb_spawn', orbId: orb.id, power, x: orb.x, y: orb.y });
        }
      }
      checkGoal(state, stadium);
      if (state.phase === 'playing') checkTime(state);
      break;
    case 'goal':
      if (--state.phaseTimer <= 0) afterCelebration(state, stadium);
      break;
    case 'ended':
      break;
  }

  sanitizePhysicsState(state, stadium);
}

const MAX_PLAYER_SPEED = 24;
const MAX_BALL_SPEED = 32;

/**
 * Physics safety watchdog: recovers from any NaN / Infinity values, caps
 * impossible runaway velocities, and pulls discs back inside valid arena
 * boundaries if extreme multi-player pileups ever tunnel through a wall.
 */
export function sanitizePhysicsState(state: GameState, st: Stadium): void {
  const ball = state.ball;
  const br = ball.radius;

  if (
    !Number.isFinite(ball.x) ||
    !Number.isFinite(ball.y) ||
    !Number.isFinite(ball.vx) ||
    !Number.isFinite(ball.vy)
  ) {
    ball.x = 0;
    ball.y = 0;
    ball.vx = 0;
    ball.vy = 0;
    state.ballSpin = 0;
    state.ballFreezeTicks = 0;
  } else {
    const bSpd = Math.hypot(ball.vx, ball.vy);
    if (bSpd > MAX_BALL_SPEED) {
      const k = MAX_BALL_SPEED / bSpd;
      ball.vx *= k;
      ball.vy *= k;
    }
    if (!Number.isFinite(state.ballSpin)) state.ballSpin = 0;

    // Prevent ball from ever being trapped outside pitch / goal net walls.
    if (Math.abs(ball.y) > st.height + br * 1.5) {
      ball.y = Math.sign(ball.y) * (st.height - br);
      if (ball.vy * ball.y > 0) ball.vy = -ball.vy * 0.5;
    }
    const inGoalMouthY = Math.abs(ball.y) <= st.goalHalf + br;
    const maxBallX = inGoalMouthY ? st.width + st.goalDepth : st.width;
    if (Math.abs(ball.x) > maxBallX + br * 1.5) {
      ball.x = Math.sign(ball.x) * (maxBallX - br);
      if (ball.vx * ball.x > 0) ball.vx = -ball.vx * 0.5;
    }
  }

  for (const p of state.players) {
    const d = p.disc;
    const pr = d.radius;
    if (!Number.isFinite(d.x) || !Number.isFinite(d.y) || !Number.isFinite(d.vx) || !Number.isFinite(d.vy)) {
      d.x = (p.team === 'red' ? -0.5 : 0.5) * st.width;
      d.y = 0;
      d.vx = 0;
      d.vy = 0;
      continue;
    }
    const spd = Math.hypot(d.vx, d.vy);
    if (spd > MAX_PLAYER_SPEED) {
      const k = MAX_PLAYER_SPEED / spd;
      d.vx *= k;
      d.vy *= k;
    }
    const limX = st.boundsX - pr;
    const limY = st.boundsY - pr;
    if (d.x < -limX) {
      d.x = -limX;
      if (d.vx < 0) d.vx = 0;
    } else if (d.x > limX) {
      d.x = limX;
      if (d.vx > 0) d.vx = 0;
    }
    if (d.y < -limY) {
      d.y = -limY;
      if (d.vy < 0) d.vy = 0;
    } else if (d.y > limY) {
      d.y = limY;
      if (d.vy > 0) d.vy = 0;
    }
  }
}

/**
 * If two player discs are deeply overlapping right after Phase ends, glide
 * them smoothly apart over a few ticks instead of snapping 15 px in 1 frame.
 */
function smoothSeparateAfterPhase(a: Disc, b: Disc): boolean {
  let dx = b.x - a.x;
  let dy = b.y - a.y;
  const r = a.radius + b.radius;
  let d2 = dx * dx + dy * dy;
  if (d2 >= r * r) return false;
  if (d2 < 1e-4) {
    dx = 0.1;
    dy = 0;
    d2 = 0.01;
  }
  const d = Math.sqrt(d2);
  const pen = r - d;
  const nx = dx / d;
  const ny = dy / d;
  const rv = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
  if (pen <= 5.5 || rv < -1.8) return false; // normal collision
  const stepPen = Math.min(pen, 2.6) * 0.5;
  a.x -= nx * stepPen;
  a.y -= ny * stepPen;
  b.x += nx * stepPen;
  b.y += ny * stepPen;
  if (rv < 0.35) {
    const push = (0.35 - rv) * 0.5;
    a.vx -= nx * push;
    a.vy -= ny * push;
    b.vx += nx * push;
    b.vy += ny * push;
  }
  return true;
}

function collideStatic(d: Disc, st: Stadium, ev: GameEvent[], isBall: boolean): void {
  const g = d.group;
  for (const post of st.posts) {
    const s = collideStaticDisc(d, post);
    if (isBall && s > SOUND_MIN_SPEED * 0.5) ev.push({ type: 'post', x: post.x, y: post.y, speed: s });
  }
  for (const seg of st.segments) {
    if (!(seg.mask & g)) continue;
    const s = collideSegment(d, seg);
    if (isBall && s > SOUND_MIN_SPEED) ev.push({ type: seg.kind === 'net' ? 'net' : 'wall', x: d.x, y: d.y, speed: s });
  }
  for (const arc of st.arcs) {
    if (!(arc.mask & g)) continue;
    const s = collideConcaveArc(d, arc);
    if (isBall && s > SOUND_MIN_SPEED) {
      ev.push({ type: arc.kind === 'net' ? 'net' : 'wall', x: d.x, y: d.y, speed: s });
    }
  }
  for (const v of st.vertices) {
    if (!(v.mask & g)) continue;
    const s = collideVertex(d, v);
    if (isBall && s > SOUND_MIN_SPEED) ev.push({ type: 'wall', x: d.x, y: d.y, speed: s });
  }
  for (const pl of st.planes) {
    if (pl.mask & g) collidePlane(d, pl);
  }
}

function applyKickoffBarrier(state: GameState, st: Stadium): void {
  const R = st.centerRadius;
  for (const p of state.players) {
    const d = p.disc;
    const r = d.radius;
    const side = p.team === 'red' ? -1 : 1;
    const inOwnHalf = side * d.x >= r;
    if (p.team === state.kickoffTeam) {
      const dist = Math.hypot(d.x, d.y);
      if (!inOwnHalf && dist > R) {
        const costMid = r - side * d.x;
        const costCircle = dist - R;
        if (costMid <= costCircle) {
          d.x = side * r;
          if (side * d.vx < 0) d.vx = 0;
        } else {
          const nx = d.x / dist;
          const ny = d.y / dist;
          d.x = nx * R;
          d.y = ny * R;
          const vn = d.vx * nx + d.vy * ny;
          if (vn > 0) {
            d.vx -= nx * vn;
            d.vy -= ny * vn;
          }
        }
      }
    } else {
      if (!inOwnHalf) {
        d.x = side * r;
        if (side * d.vx < 0) d.vx = 0;
      }
      const minD = R + r;
      const dist = Math.hypot(d.x, d.y);
      if (dist < minD) {
        const nx = dist > 0 ? d.x / dist : side;
        const ny = dist > 0 ? d.y / dist : 0;
        d.x = nx * minD;
        d.y = ny * minD;
        const vn = d.vx * nx + d.vy * ny;
        if (vn < 0) {
          d.vx -= nx * vn;
          d.vy -= ny * vn;
        }
      }
    }
  }
}

function checkGoal(state: GameState, st: Stadium): void {
  const ball = state.ball;
  for (const g of st.goals) {
    const crossed = g.side < 0 ? ball.x < g.x : ball.x > g.x;
    if (!crossed || ball.y <= g.y0 || ball.y >= g.y1) continue;
    const scoringTeam = otherTeam(g.team);
    const touch = state.lastTouch;
    const scorer = touch ? state.players.find((p) => p.id === touch.playerId) ?? null : null;
    const ownGoal = !!scorer && scorer.team === g.team;
    if (!ownGoal && (!touch || !touch.shotCounted)) {
      state.stats.shots[scoringTeam]++;
      if (touch) touch.shotCounted = true;
    }
    state.score[scoringTeam]++;
    state.goals.push({
      team: scoringTeam,
      scorerId: scorer?.id ?? null,
      scorerName: scorer?.name ?? '—',
      ownGoal,
      time: state.clockTicks / TICK_RATE,
    });
    state.phase = 'goal';
    state.phaseTimer = GOAL_CELEBRATION_TICKS;
    state.kickoffTeam = g.team;
    state.events.push({
      type: 'goal',
      team: scoringTeam,
      scorerId: scorer?.id ?? null,
      ownGoal,
      x: ball.x,
      y: ball.y,
    });
    return;
  }
}

function checkTime(state: GameState): void {
  const limit = state.settings.timeLimit;
  if (limit <= 0 || state.overtime) return;
  if (state.clockTicks < limit * TICK_RATE) return;
  if (state.score.red === state.score.blue) {
    state.overtime = true;
    state.events.push({ type: 'overtime' });
  } else {
    endMatch(state, state.score.red > state.score.blue ? 'red' : 'blue');
  }
}

function afterCelebration(state: GameState, st: Stadium): void {
  const { scoreLimit } = state.settings;
  const leader: Team | null =
    state.score.red > state.score.blue ? 'red' : state.score.blue > state.score.red ? 'blue' : null;
  const limitReached = scoreLimit > 0 && (state.score.red >= scoreLimit || state.score.blue >= scoreLimit);
  if (leader && (state.overtime || limitReached)) {
    endMatch(state, leader);
    return;
  }
  const timeUp = state.settings.timeLimit > 0 && state.clockTicks >= state.settings.timeLimit * TICK_RATE;
  if (timeUp && leader && !state.overtime) {
    endMatch(state, leader);
    return;
  }
  state.phase = 'kickoff';
  resetPositions(state, st);
  state.events.push({ type: 'kickoff', team: state.kickoffTeam, first: false });
}

function endMatch(state: GameState, winner: Team | null): void {
  state.phase = 'ended';
  state.winner = winner;
  state.events.push({ type: 'end', winner });
}
