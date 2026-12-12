/**
 * Tiny pooled particle + ring system. Everything lives in world space and
 * is updated with (possibly slowed-down) game time.
 */

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
  drag: number;
  kind: 'spark' | 'confetti' | 'dust';
  rot: number;
  vr: number;
}

interface Ring {
  x: number;
  y: number;
  r0: number;
  r1: number;
  life: number;
  maxLife: number;
  color: string;
  width: number;
}

const MAX_PARTICLES = 600;

export class Particles {
  private parts: Particle[] = [];
  private rings: Ring[] = [];

  spawn(p: Partial<Particle> & { x: number; y: number }): void {
    if (this.parts.length >= MAX_PARTICLES) this.parts.shift();
    this.parts.push({
      vx: 0, vy: 0, life: 0.5, maxLife: 0.5, size: 2, color: '#fff', drag: 3, kind: 'spark', rot: 0, vr: 0,
      ...p,
    } as Particle);
  }

  burst(x: number, y: number, count: number, opts: {
    speed: number; color: string | string[]; life?: number; size?: number;
    kind?: Particle['kind']; dirX?: number; dirY?: number; spread?: number; drag?: number;
  }): void {
    const colors = Array.isArray(opts.color) ? opts.color : [opts.color];
    const baseAng = opts.dirX !== undefined ? Math.atan2(opts.dirY ?? 0, opts.dirX) : 0;
    const spread = opts.dirX !== undefined ? (opts.spread ?? 0.8) : Math.PI;
    for (let i = 0; i < count; i++) {
      const a = baseAng + (Math.random() * 2 - 1) * spread;
      const s = opts.speed * (0.35 + Math.random() * 0.65);
      const life = (opts.life ?? 0.5) * (0.6 + Math.random() * 0.6);
      this.spawn({
        x, y,
        vx: Math.cos(a) * s,
        vy: Math.sin(a) * s,
        life, maxLife: life,
        size: (opts.size ?? 2) * (0.6 + Math.random() * 0.8),
        color: colors[(Math.random() * colors.length) | 0],
        kind: opts.kind ?? 'spark',
        drag: opts.drag ?? 3,
        rot: Math.random() * Math.PI * 2,
        vr: (Math.random() * 2 - 1) * 12,
      });
    }
  }

  ring(x: number, y: number, r0: number, r1: number, life: number, color: string, width = 2): void {
    this.rings.push({ x, y, r0, r1, life, maxLife: life, color, width });
  }

  clear(): void {
    this.parts.length = 0;
    this.rings.length = 0;
  }

  update(dt: number): void {
    for (let i = this.parts.length - 1; i >= 0; i--) {
      const p = this.parts[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.parts.splice(i, 1);
        continue;
      }
      const k = Math.exp(-p.drag * dt);
      p.vx *= k;
      p.vy *= k;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.vr * dt;
    }
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.life -= dt;
      if (r.life <= 0) this.rings.splice(i, 1);
    }
  }

  draw(ctx: CanvasRenderingContext2D): void {
    for (const r of this.rings) {
      const t = 1 - r.life / r.maxLife;
      const e = 1 - Math.pow(1 - t, 3);
      ctx.globalAlpha = (1 - t) * 0.9;
      ctx.strokeStyle = r.color;
      ctx.lineWidth = r.width * (1 - t * 0.6);
      ctx.beginPath();
      ctx.arc(r.x, r.y, r.r0 + (r.r1 - r.r0) * e, 0, Math.PI * 2);
      ctx.stroke();
    }
    for (const p of this.parts) {
      const t = p.life / p.maxLife;
      ctx.globalAlpha = Math.min(1, t * 1.6);
      ctx.fillStyle = p.color;
      if (p.kind === 'confetti') {
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillRect(-p.size, -p.size * 0.45, p.size * 2, p.size * 0.9);
        ctx.restore();
      } else {
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * (p.kind === 'dust' ? 1 + (1 - t) * 1.5 : t), 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
  }
}
