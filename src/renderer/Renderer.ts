import type { Stadium } from '@shared/game/stadiums';
import {
  getPrimaryPlayerEffect,
  ORB_RADIUS,
  ORB_SPAWN_ANIM_TICKS,
  POWER_META,
  type PowerOrb,
} from '@shared/game/superpowers';
import type { GameEvent, GameState, JerseyPattern, PlayerState, Team } from '@shared/game/types';
import type { PositionSnapshot } from '../engine/snapshot';
import { Camera } from './Camera';
import { drawPlayerDisc } from './drawPlayer';
import { Particles } from './Particles';
import { drawPowerGlyph } from './powerGlyphs';
import { TEAM_COLORS, THEME } from './theme';

export interface RenderFrame {
  state: GameState;
  stadium: Stadium;
  prev: PositionSnapshot;
  /** Interpolation factor between prev and current physics state. */
  alpha: number;
  localPlayerId: number | null;
  /** Real elapsed seconds since last frame. */
  dt: number;
  /** Game-time seconds (slowed during slow-mo). */
  gameDt: number;
}

interface TrailPoint {
  x: number;
  y: number;
  s: number;
}

interface DashGhost {
  x: number;
  y: number;
  r: number;
  team: Team;
  pattern: JerseyPattern;
  avatar: string;
  life: number;
  maxLife: number;
}

interface RangeIndicator {
  playerId: number;
  range: number;
  life: number;
  maxLife: number;
}

const TRAIL_LEN = 16;

/**
 * Canvas 2D renderer. Owns the camera, particles and HiDPI handling.
 * Purely visual — it reads game state and never mutates it.
 */
export class Renderer {
  readonly camera = new Camera();
  readonly particles = new Particles();
  private ctx: CanvasRenderingContext2D;
  private dpr = 1;
  private w = 0;
  private h = 0;
  private trail: TrailPoint[] = [];
  private ghosts: DashGhost[] = [];
  private rangeRings: RangeIndicator[] = [];
  private lastGhostEmit = new Map<number, number>();
  private flash = 0;
  private flashColor = '#fff';
  private ro: ResizeObserver;
  private time = 0;

  constructor(private canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('Canvas 2D not supported');
    this.ctx = ctx;
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(canvas);
    this.resize();
  }

  destroy(): void {
    this.ro.disconnect();
  }

  /** Match the backing store to CSS size × devicePixelRatio for crisp output. */
  resize(): void {
    const rect = this.canvas.getBoundingClientRect();
    this.dpr = Math.min(window.devicePixelRatio || 1, 3);
    this.w = Math.max(1, rect.width);
    this.h = Math.max(1, rect.height);
    const bw = Math.round(this.w * this.dpr);
    const bh = Math.round(this.h * this.dpr);
    if (this.canvas.width !== bw || this.canvas.height !== bh) {
      this.canvas.width = bw;
      this.canvas.height = bh;
    }
  }

  handleEvents(events: GameEvent[], state: GameState): void {
    for (const e of events) {
      switch (e.type) {
        case 'kick': {
          const p = state.players.find((pl) => pl.id === e.playerId);
          const col = p ? TEAM_COLORS[p.team].light : '#fff';
          this.particles.ring(e.x, e.y, state.ball.radius, state.ball.radius + 26, 0.32, 'rgba(255,255,255,0.9)', 2.5);
          this.particles.burst(e.x, e.y, 8, { speed: 220, color: ['#ffffff', col], life: 0.3, size: 1.8, dirX: e.dirX, dirY: e.dirY, spread: 0.6, drag: 6 });
          this.camera.shake(Math.min(2.5, e.power * 0.25));
          break;
        }
        case 'post':
          this.particles.burst(e.x, e.y, 6 + Math.min(14, e.speed * 3), { speed: 180, color: ['#fff7d6', '#ffffff', '#ffd27a'], life: 0.35, size: 1.6, drag: 5 });
          this.particles.ring(e.x, e.y, 6, 20, 0.25, 'rgba(255,240,200,0.8)', 1.5);
          this.camera.shake(Math.min(5, e.speed * 0.8));
          break;
        case 'wall':
          if (e.speed > 1.5) this.particles.burst(e.x, e.y, 4, { speed: 50, color: 'rgba(255,255,255,0.35)', life: 0.45, size: 2.5, kind: 'dust', drag: 4 });
          break;
        case 'net':
          this.particles.burst(e.x, e.y, 5, { speed: 60, color: 'rgba(255,255,255,0.4)', life: 0.4, size: 1.5, drag: 5 });
          break;
        case 'power_pickup': {
          const meta = POWER_META[e.power];
          this.particles.ring(e.x, e.y, ORB_RADIUS * 0.8, ORB_RADIUS + 20, 0.34, meta.color, 2.2);
          this.particles.burst(e.x, e.y, 10, { speed: 130, color: [meta.color, '#ffffff'], life: 0.35, size: 1.8, drag: 5 });
          break;
        }
        case 'power_use': {
          const meta = POWER_META[e.power];
          if (e.power === 'freeze') {
            this.particles.ring(e.x, e.y, 8, 42, 0.42, meta.color, 2.8);
            this.particles.burst(e.x, e.y, 14, { speed: 150, color: [meta.color, '#ffffff'], life: 0.4, size: 1.9, drag: 5 });
          } else {
            this.particles.ring(e.x, e.y, 14, 34, 0.28, meta.color, 2);
          }
          break;
        }
        case 'power_kick': {
          const meta = POWER_META[e.power];
          const maxR = e.power === 'overcharge' ? state.ball.radius + 46 : state.ball.radius + 32;
          this.particles.ring(e.x, e.y, state.ball.radius, maxR, 0.42, meta.color, 3.2);
          this.particles.burst(e.x, e.y, 16, {
            speed: e.power === 'overcharge' ? 320 : 220,
            color: [meta.color, '#ffffff'],
            life: 0.38,
            size: 2.1,
            dirX: e.dirX,
            dirY: e.dirY,
            spread: 0.7,
            drag: 5,
          });
          if (e.power === 'overcharge') this.camera.shake(4.2);
          break;
        }
        case 'freeze_miss':
          this.rangeRings.push({ playerId: e.playerId, range: e.range, life: 0.48, maxLife: 0.48 });
          break;
        case 'goal': {
          const c = TEAM_COLORS[e.team];
          this.particles.burst(e.x, e.y, 90, { speed: 520, color: [c.main, c.light, '#ffffff', c.dark], life: 1.6, size: 3.2, kind: 'confetti', drag: 2.2 });
          this.particles.ring(e.x, e.y, 10, 160, 0.9, c.light, 4);
          this.particles.ring(e.x, e.y, 10, 90, 0.6, '#ffffff', 2);
          this.camera.shake(10);
          this.flash = 0.55;
          this.flashColor = c.main;
          break;
        }
        case 'reset':
          this.trail.length = 0;
          this.ghosts.length = 0;
          this.rangeRings.length = 0;
          break;
        default:
          break;
      }
    }
  }

  render(f: RenderFrame): void {
    const { state, stadium: st, prev, alpha } = f;
    const ctx = this.ctx;
    this.time += f.dt;
    this.particles.update(f.gameDt);
    this.flash = Math.max(0, this.flash - f.dt * 1.4);
    for (let i = this.ghosts.length - 1; i >= 0; i--) {
      this.ghosts[i].life -= f.dt;
      if (this.ghosts[i].life <= 0) this.ghosts.splice(i, 1);
    }
    for (let i = this.rangeRings.length - 1; i >= 0; i--) {
      this.rangeRings[i].life -= f.dt;
      if (this.rangeRings[i].life <= 0) this.rangeRings.splice(i, 1);
    }

    // Interpolated positions.
    const ball = state.ball;
    const bx = prev.bx + (ball.x - prev.bx) * alpha;
    const by = prev.by + (ball.y - prev.by) * alpha;
    const ppos = state.players.map((p) => {
      const pr = prev.players.get(p.id);
      return pr
        ? { p, x: pr.x + (p.disc.x - pr.x) * alpha, y: pr.y + (p.disc.y - pr.y) * alpha }
        : { p, x: p.disc.x, y: p.disc.y };
    });

    // Camera.
    const local = ppos.find((e) => e.p.id === f.localPlayerId);
    this.camera.update(f.dt, {
      points: ppos,
      ball: { x: bx, y: by, vx: ball.vx, vy: ball.vy },
      focus: local,
    }, this.w, this.h, st);

    // Background (screen space).
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    const bg = ctx.createRadialGradient(this.w / 2, this.h * 0.55, 0, this.w / 2, this.h * 0.55, Math.max(this.w, this.h) * 0.75);
    bg.addColorStop(0, THEME.bgGlow);
    bg.addColorStop(1, THEME.bg);
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, this.w, this.h);

    // World transform.
    const cam = this.camera;
    const [scx, scy] = cam.screenCenter(this.w, this.h);
    const z = cam.zoom * this.dpr;
    ctx.setTransform(z, 0, 0, z, (scx - (cam.x + cam.shakeX) * cam.zoom) * this.dpr, (scy - (cam.y + cam.shakeY) * cam.zoom) * this.dpr);

    this.drawStadium(st);

    // Superpower Orbs on the pitch.
    if (state.orbs && state.orbs.length > 0) {
      this.drawOrbs(state.orbs);
    }

    // Freeze out-of-range feedback ring around the player.
    for (const rr of this.rangeRings) {
      const target = ppos.find((e) => e.p.id === rr.playerId);
      if (!target) continue;
      const t = rr.life / rr.maxLife;
      ctx.save();
      ctx.globalAlpha = t * 0.45;
      ctx.setLineDash([6, 6]);
      ctx.strokeStyle = POWER_META.freeze.color;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(target.x, target.y, rr.range, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Shadows.
    ctx.fillStyle = THEME.shadow;
    const so = 3.5;
    for (const e of ppos) {
      if (e.p.phaseTicks > 0) ctx.globalAlpha = 0.35;
      this.shadow(e.x + so, e.y + so * 1.3, e.p.disc.radius);
      ctx.globalAlpha = 1;
    }
    this.shadow(bx + so * 0.8, by + so, ball.radius * 0.95);

    // Ball trail (highlighted for Overcharge or Curve shots).
    const speed = Math.hypot(ball.vx, ball.vy);
    this.trail.push({ x: bx, y: by, s: speed });
    if (this.trail.length > TRAIL_LEN) this.trail.shift();
    const isCurving = Math.abs(state.ballSpin) > 0.04;
    const isSuperBall = state.ballSuperTicks > 0;
    const trailColor = isCurving
      ? POWER_META.curve.color
      : isSuperBall
        ? POWER_META.overcharge.color
        : '#ffffff';
    this.drawTrail(ball.radius, trailColor, isSuperBall ? 1.35 : isCurving ? 1.15 : 1);

    // Emit & render Dash afterimages + Turbo speed streaks.
    for (const e of ppos) {
      if (e.p.dashTicks > 0) {
        const prevEmit = this.lastGhostEmit.get(e.p.id) ?? 0;
        if (this.time - prevEmit >= 0.045) {
          this.lastGhostEmit.set(e.p.id, this.time);
          this.ghosts.push({
            x: e.x,
            y: e.y,
            r: e.p.disc.radius,
            team: e.p.team,
            pattern: e.p.pattern,
            avatar: e.p.avatar,
            life: 0.22,
            maxLife: 0.22,
          });
        }
      }
      if (e.p.turboTicks > 0) {
        this.drawTurboStreaks(e.x, e.y, e.p);
      }
    }
    for (const g of this.ghosts) {
      const a = (g.life / g.maxLife) * 0.34;
      drawPlayerDisc(ctx, g.x, g.y, g.r, g.team, g.pattern, '', { alpha: a });
    }

    // Local player halo.
    if (local) {
      const pulse = 0.5 + 0.5 * Math.sin(this.time * 4);
      ctx.beginPath();
      ctx.arc(local.x, local.y, local.p.disc.radius + 5 + pulse * 1.5, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(255,255,255,${0.16 + pulse * 0.1})`;
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }

    // Players + Superpower rings / badges.
    for (const e of ppos) {
      const p = e.p;
      const isPhased = p.phaseTicks > 0;
      const rimGlow =
        p.overchargeTicks > 0
          ? POWER_META.overcharge.color
          : p.turboTicks > 0
            ? POWER_META.turbo.color
            : undefined;

      drawPlayerDisc(ctx, e.x, e.y, p.disc.radius, p.team, p.pattern, p.avatar, {
        kicking: p.kicking && p.kickArmed,
        alpha: isPhased ? 0.45 : 1,
        dashedOutlineColor: isPhased ? POWER_META.phase.color : undefined,
        rimGlowColor: rimGlow,
      });

      this.drawPlayerPowerOverlays(e.x, e.y, p);
    }

    // Ball + Freeze / Spin overlays.
    this.drawBall(bx, by, ball.radius, state.ballFreezeTicks > 0, state.ballSpin);

    // Posts on top.
    for (const post of st.posts) {
      const team: Team = post.x < 0 ? 'red' : 'blue';
      ctx.beginPath();
      ctx.arc(post.x, post.y, post.radius, 0, Math.PI * 2);
      ctx.fillStyle = '#eef2f7';
      ctx.fill();
      ctx.lineWidth = 2.2;
      ctx.strokeStyle = TEAM_COLORS[team].dark;
      ctx.stroke();
    }

    this.particles.draw(ctx);

    // Name tags.
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.font = '600 9px Inter, system-ui, sans-serif';
    ctx.lineJoin = 'round';
    for (const e of ppos) {
      const ty = e.y + e.p.disc.radius + 5;
      const isLocal = e.p.id === f.localPlayerId;
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(0,0,0,0.55)';
      ctx.strokeText(e.p.name, e.x, ty);
      ctx.fillStyle = isLocal ? '#ffffff' : 'rgba(255,255,255,0.72)';
      ctx.fillText(e.p.name, e.x, ty);
    }

    // Screen-space flash on goals.
    if (this.flash > 0) {
      ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      const g = ctx.createRadialGradient(this.w / 2, this.h / 2, 0, this.w / 2, this.h / 2, Math.max(this.w, this.h) * 0.7);
      g.addColorStop(0, 'rgba(0,0,0,0)');
      g.addColorStop(1, this.flashColor);
      ctx.globalAlpha = this.flash * 0.45;
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, this.w, this.h);
      ctx.globalAlpha = 1;
    }
  }

  private shadow(x: number, y: number, r: number): void {
    const ctx = this.ctx;
    ctx.beginPath();
    ctx.ellipse(x, y, r * 1.02, r * 0.92, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  private drawTrail(radius: number, color = '#ffffff', widthScale = 1): void {
    const ctx = this.ctx;
    const n = this.trail.length;
    if (n < 2) return;
    ctx.lineCap = 'round';
    const minSpeed = widthScale > 1 ? 1.4 : 2.2;
    for (let i = 1; i < n; i++) {
      const a = this.trail[i - 1];
      const b = this.trail[i];
      const sp = Math.max(0, Math.min(1, (b.s - minSpeed) / 5));
      if (sp <= 0) continue;
      const t = i / n;
      ctx.globalAlpha = t * t * (widthScale > 1 ? 0.58 : 0.42) * sp;
      ctx.strokeStyle = color;
      ctx.lineWidth = radius * 1.7 * widthScale * t;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  private drawBall(x: number, y: number, r: number, frozen = false, spin = 0): void {
    const ctx = this.ctx;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    const g = ctx.createRadialGradient(x - r * 0.4, y - r * 0.45, r * 0.1, x, y, r);
    if (frozen) {
      g.addColorStop(0, '#ecfeff');
      g.addColorStop(0.7, '#a5f3fc');
      g.addColorStop(1, '#38bdf8');
    } else {
      g.addColorStop(0, '#ffffff');
      g.addColorStop(0.7, '#eef1f5');
      g.addColorStop(1, '#c9d0da');
    }
    ctx.fillStyle = g;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = frozen ? '#083344' : '#0a0d12';
    ctx.stroke();

    // Curve spin indicator around ball.
    if (!frozen && Math.abs(spin) > 0.04) {
      const dir = Math.sign(spin);
      const rot = this.time * dir * 10;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(rot);
      ctx.strokeStyle = POWER_META.curve.color;
      ctx.globalAlpha = Math.min(0.85, Math.abs(spin) * 0.9);
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(0, 0, r + 4.5, 0, Math.PI * 1.15);
      ctx.stroke();
      ctx.restore();
    }

    // Freeze geometric hexagon + inner ring around frozen ball.
    if (frozen) {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(this.time * 1.4);
      const hr = r + 7.5;
      ctx.strokeStyle = POWER_META.freeze.color;
      ctx.lineWidth = 2;
      ctx.shadowColor = POWER_META.freeze.color;
      ctx.shadowBlur = 10;
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = (i * Math.PI) / 3;
        const px = Math.cos(a) * hr;
        const py = Math.sin(a) * hr;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.stroke();
      ctx.shadowBlur = 0;
      ctx.globalAlpha = 0.55;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(0, 0, r + 3.5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawOrbs(orbs: PowerOrb[]): void {
    const ctx = this.ctx;
    for (const orb of orbs) {
      const meta = POWER_META[orb.type];
      const spawning = orb.spawnTicks > 0;
      const t = spawning ? 1 - orb.spawnTicks / ORB_SPAWN_ANIM_TICKS : 1;
      // Smooth ease-out-back scale during the 0.6 s spawn-in window.
      const scale = spawning ? 0.2 + 0.8 * (1 + 1.7 * Math.pow(t - 1, 3) + 0.7 * Math.pow(t - 1, 2)) : 1;
      const alpha = spawning ? t * 0.75 : 1;
      const pulse = 0.5 + 0.5 * Math.sin(this.time * 3.8 + orb.id * 1.7);
      const r = ORB_RADIUS * scale;

      ctx.save();
      ctx.globalAlpha = alpha;

      // Soft pulsing ground glow.
      const glowR = r * (1.85 + pulse * 0.25);
      const grad = ctx.createRadialGradient(orb.x, orb.y, r * 0.2, orb.x, orb.y, glowR);
      grad.addColorStop(0, meta.glow);
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(orb.x, orb.y, glowR, 0, Math.PI * 2);
      ctx.fill();

      // Core disc.
      ctx.beginPath();
      ctx.arc(orb.x, orb.y, r, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(8, 12, 20, 0.9)';
      ctx.fill();
      ctx.lineWidth = spawning ? 1.5 : 2.2;
      ctx.strokeStyle = meta.color;
      if (spawning) ctx.setLineDash([3, 3]);
      ctx.stroke();
      ctx.setLineDash([]);

      // Geometric icon inside orb.
      drawPowerGlyph(ctx, orb.type, orb.x, orb.y, r * 0.68, '#ffffff');
      ctx.restore();
    }
  }

  private drawTurboStreaks(x: number, y: number, p: PlayerState): void {
    const ctx = this.ctx;
    const spd = Math.hypot(p.disc.vx, p.disc.vy);
    const dx = spd > 0.2 ? -p.disc.vx / spd : -p.lastMoveX;
    const dy = spd > 0.2 ? -p.disc.vy / spd : -p.lastMoveY;
    const px = -dy;
    const py = dx;
    const r = p.disc.radius;
    const len = 10 + Math.min(18, spd * 5.5);

    ctx.save();
    ctx.strokeStyle = POWER_META.turbo.color;
    ctx.lineCap = 'round';
    for (const off of [-0.58, 0, 0.58]) {
      ctx.globalAlpha = off === 0 ? 0.55 : 0.35;
      ctx.lineWidth = off === 0 ? 2.4 : 1.6;
      const sx = x + px * r * off + dx * (r * 0.85);
      const sy = y + py * r * off + dy * (r * 0.85);
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(sx + dx * len * (off === 0 ? 1.2 : 0.85), sy + dy * len * (off === 0 ? 1.2 : 0.85));
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawPlayerPowerOverlays(x: number, y: number, p: PlayerState): void {
    const ctx = this.ctx;
    const r = p.disc.radius;

    // Overcharge pulsing outer aura.
    if (p.overchargeTicks > 0) {
      const pulse = 0.5 + 0.5 * Math.sin(this.time * 11);
      ctx.save();
      ctx.globalAlpha = 0.35 + pulse * 0.35;
      ctx.strokeStyle = POWER_META.overcharge.color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x, y, r + 3.5 + pulse * 3, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Curve directional spin arc before the shot.
    if (p.curveTicks > 0) {
      const dir = p.lastLateralSign;
      const a0 = this.time * dir * 4.2;
      const arcR = r + 7;
      ctx.save();
      ctx.strokeStyle = POWER_META.curve.color;
      ctx.lineWidth = 2;
      ctx.globalAlpha = 0.82;
      ctx.beginPath();
      ctx.arc(x, y, arcR, a0, a0 + Math.PI * 0.85);
      ctx.stroke();
      const tipA = a0 + (dir > 0 ? Math.PI * 0.85 : 0);
      const tx = x + Math.cos(tipA) * arcR;
      const ty = y + Math.sin(tipA) * arcR;
      ctx.beginPath();
      ctx.arc(tx, ty, 2.2, 0, Math.PI * 2);
      ctx.fillStyle = POWER_META.curve.color;
      ctx.fill();
      ctx.restore();
    }

    // Depleting duration arc around player for active timed abilities.
    const fx = getPrimaryPlayerEffect(p);
    if (fx) {
      const meta = POWER_META[fx.type];
      ctx.save();
      ctx.strokeStyle = meta.color;
      ctx.lineWidth = 2.4;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(x, y, r + 4.2, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * fx.progress);
      ctx.stroke();
      ctx.restore();
    }

    // Held power badge on top-right edge of the player disc.
    if (p.heldPower) {
      const meta = POWER_META[p.heldPower];
      const bx = x + r * 0.72;
      const by = y - r * 0.72;
      const br = 5.8;
      ctx.save();
      ctx.beginPath();
      ctx.arc(bx, by, br, 0, Math.PI * 2);
      ctx.fillStyle = '#070b12';
      ctx.fill();
      ctx.lineWidth = 1.6;
      ctx.strokeStyle = meta.color;
      ctx.stroke();
      drawPowerGlyph(ctx, p.heldPower, bx, by, br * 0.78, meta.color);
      ctx.restore();
    }
  }

  private drawStadium(st: Stadium): void {
    const ctx = this.ctx;
    const {
      width: W,
      height: H,
      goalHalf: G,
      goalDepth: D,
      cornerRadius: CR,
      goalCornerRadius: GR,
      boundsX: BX,
      boundsY: BY,
    } = st;

    // Apron (roaming area outside the lines — concentric with rounded corners when CR > 0).
    const apronPad = 18;
    const apronRadius = CR > 0 ? CR + Math.min(BX - W, BY - H) + apronPad : 26;
    roundRect(ctx, -BX - apronPad, -BY - apronPad, (BX + apronPad) * 2, (BY + apronPad) * 2, apronRadius);
    ctx.fillStyle = THEME.apron;
    ctx.fill();

    // LED board glow around the apron, red → blue.
    const led = ctx.createLinearGradient(-BX, 0, BX, 0);
    led.addColorStop(0, TEAM_COLORS.red.glow);
    led.addColorStop(0.5, 'rgba(255,255,255,0.12)');
    led.addColorStop(1, TEAM_COLORS.blue.glow);
    ctx.strokeStyle = led;
    ctx.lineWidth = 3;
    ctx.stroke();

    // Mowed stripes (clipped to the pitch shape so rounded corners stay crisp).
    ctx.save();
    roundRect(ctx, -W, -H, W * 2, H * 2, CR);
    ctx.clip();
    const stripes = 14;
    const sw = (W * 2) / stripes;
    ctx.fillStyle = THEME.pitchA;
    ctx.fillRect(-W, -H, W * 2, H * 2);
    ctx.fillStyle = THEME.pitchB;
    for (let i = 0; i < stripes; i += 2) ctx.fillRect(-W + i * sw, -H, sw, H * 2);

    // Penalty arcs + spots (clipped inside pitch).
    ctx.strokeStyle = THEME.lineSoft;
    ctx.lineWidth = 2;
    const pr = G + 46;
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.arc(s * W, 0, pr, s < 0 ? -Math.PI / 2 : Math.PI / 2, s < 0 ? Math.PI / 2 : Math.PI * 1.5);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(s * (W - pr * 0.72), 0, 2.5, 0, Math.PI * 2);
      ctx.fillStyle = THEME.lineSoft;
      ctx.fill();
      if (CR === 0) {
        for (const sy of [-1, 1]) {
          ctx.beginPath();
          const a0 = Math.atan2(-sy, -s);
          ctx.arc(s * W, sy * H, 12, a0 - Math.PI / 4, a0 + Math.PI / 4);
          ctx.stroke();
        }
      }
    }
    ctx.restore();

    // Pitch boundary, halfway line & centre circle.
    ctx.strokeStyle = THEME.line;
    ctx.lineWidth = 3;
    ctx.lineJoin = 'round';
    roundRect(ctx, -W, -H, W * 2, H * 2, CR);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, -H);
    ctx.lineTo(0, H);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, st.centerRadius, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, 3.5, 0, Math.PI * 2);
    ctx.fillStyle = THEME.line;
    ctx.fill();

    // Vignette over the apron & pitch.
    const vg = ctx.createRadialGradient(0, 0, Math.min(W, H) * 0.4, 0, 0, Math.hypot(BX, BY) * 1.05);
    vg.addColorStop(0, 'rgba(0,0,0,0)');
    vg.addColorStop(1, 'rgba(0,0,0,0.38)');
    ctx.fillStyle = vg;
    roundRect(ctx, -BX - apronPad, -BY - apronPad, (BX + apronPad) * 2, (BY + apronPad) * 2, apronRadius);
    ctx.fill();

    // Goals (rectangular or smoothly rounded at the back).
    for (const s of [-1, 1] as const) {
      const team: Team = s < 0 ? 'red' : 'blue';
      const c = TEAM_COLORS[team];
      const x0 = s * W;
      const x1 = s * (W + D);
      const left = Math.min(x0, x1);

      ctx.save();
      goalShapePath(ctx, s, W, G, D, GR, true);
      ctx.fillStyle = 'rgba(5, 10, 16, 0.42)';
      ctx.fill();
      ctx.clip();
      ctx.strokeStyle = 'rgba(255,255,255,0.13)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let k = -G * 2; k < G * 2 + D; k += 8) {
        ctx.moveTo(left + k, -G);
        ctx.lineTo(left + k - G * 2, G);
        ctx.moveTo(left + k - G * 2, -G);
        ctx.lineTo(left + k, G);
      }
      ctx.stroke();
      ctx.restore();

      // Goal frame (open on goal line).
      ctx.strokeStyle = 'rgba(255,255,255,0.75)';
      ctx.lineWidth = 2.5;
      goalShapePath(ctx, s, W, G, D, GR, false);
      ctx.stroke();

      // Goal line glow in team colour.
      ctx.strokeStyle = c.glow;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(x0, -G);
      ctx.lineTo(x0, G);
      ctx.stroke();
    }
  }
}

function goalShapePath(
  ctx: CanvasRenderingContext2D,
  s: -1 | 1,
  W: number,
  G: number,
  D: number,
  GR: number,
  closed: boolean,
): void {
  const x0 = s * W;
  const x1 = s * (W + D);
  ctx.beginPath();
  ctx.moveTo(x0, -G);
  if (GR > 0) {
    const xStraight = s * (W + D - GR);
    ctx.lineTo(xStraight, -G);
    ctx.arcTo(x1, -G, x1, -G + GR, GR);
    ctx.lineTo(x1, G - GR);
    ctx.arcTo(x1, G, xStraight, G, GR);
    ctx.lineTo(x0, G);
  } else {
    ctx.lineTo(x1, -G);
    ctx.lineTo(x1, G);
    ctx.lineTo(x0, G);
  }
  if (closed) ctx.closePath();
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
