import type { Stadium } from '@shared/game/stadiums';

export type CameraMode = 1 | 2 | 3;

export const CAMERA_MODE_LABELS: Record<CameraMode, string> = {
  1: 'Bliska',
  2: 'Średnia',
  3: 'Szeroka',
};

export interface CameraTarget {
  points: Array<{ x: number; y: number }>;
  ball: { x: number; y: number; vx: number; vy: number };
  focus?: { x: number; y: number };
}

/**
 * Smooth follow camera with 3 selectable zoom presets:
 *  1 - Close (tight focus on player + ball)
 *  2 - Standard (balanced dynamic view, default)
 *  3 - Full Pitch (wide overview of the entire stadium)
 */
export class Camera {
  x = 0;
  y = 0;
  zoom = 1;
  mode: CameraMode = 2;
  private shakeAmp = 0;
  private shakeT = 0;
  shakeX = 0;
  shakeY = 0;
  private initialised = false;

  /** Pixels reserved at the top of the screen for the HUD. */
  insetTop = 58;

  setMode(mode: CameraMode): void {
    this.mode = mode;
  }

  update(dt: number, target: CameraTarget, viewW: number, viewH: number, st: Stadium): void {
    const usableH = Math.max(120, viewH - this.insetTop);
    const margin = 42;
    const fullZoom = Math.min(
      viewW / (st.boundsX * 2 + margin * 2),
      usableH / (st.boundsY * 2 + margin * 2),
    );

    const b = target.ball;
    const leadX = b.x + b.vx * 13;
    const leadY = b.y + b.vy * 13;

    let targetZoom = fullZoom;
    let cx = 0;
    let cy = 0;

    if (this.mode === 3) {
      // 3: Full Pitch — whole stadium visible at all times.
      targetZoom = fullZoom * 0.98;
      cx = leadX * 0.06;
      cy = leadY * 0.06;
    } else if (this.mode === 1) {
      // 1: Close / Dynamic — tight framing on local player & ball.
      if (target.focus) {
        const minX = Math.min(leadX, target.focus.x);
        const maxX = Math.max(leadX, target.focus.x);
        const minY = Math.min(leadY, target.focus.y);
        const maxY = Math.max(leadY, target.focus.y);
        const pad = 115;
        const fit = Math.min(viewW / (maxX - minX + pad * 2), usableH / (maxY - minY + pad * 2));
        targetZoom = clamp(fit, fullZoom * 1.42, fullZoom * 1.92);
        cx = target.focus.x * 0.52 + leadX * 0.48;
        cy = target.focus.y * 0.52 + leadY * 0.48;
      } else {
        targetZoom = fullZoom * 1.65;
        cx = leadX;
        cy = leadY;
      }
    } else {
      // 2: Standard — balanced framing of the active play.
      let minX = leadX;
      let maxX = leadX;
      let minY = leadY;
      let maxY = leadY;
      if (target.focus) {
        minX = Math.min(minX, target.focus.x);
        maxX = Math.max(maxX, target.focus.x);
        minY = Math.min(minY, target.focus.y);
        maxY = Math.max(maxY, target.focus.y);
      } else {
        for (const p of target.points) {
          if (p.x < minX) minX = p.x;
          if (p.x > maxX) maxX = p.x;
          if (p.y < minY) minY = p.y;
          if (p.y > maxY) maxY = p.y;
        }
      }
      const pad = 165;
      const fit = Math.min(viewW / (maxX - minX + pad * 2), usableH / (maxY - minY + pad * 2));
      targetZoom = clamp(fit, fullZoom * 1.12, fullZoom * 1.46);
      cx = ((minX + maxX) / 2) * 0.5 + leadX * 0.5;
      cy = ((minY + maxY) / 2) * 0.5 + leadY * 0.5;
      if (target.focus) {
        cx = cx * 0.78 + target.focus.x * 0.22;
        cy = cy * 0.78 + target.focus.y * 0.22;
      }
    }

    if (!this.initialised) {
      this.initialised = true;
      this.zoom = targetZoom;
      this.x = cx;
      this.y = cy;
    }

    // Smooth zoom & pan interpolation.
    this.zoom += (targetZoom - this.zoom) * (1 - Math.exp(-dt * 5.2));

    const halfW = viewW / (2 * this.zoom);
    const halfH = usableH / (2 * this.zoom);
    const limX = Math.max(0, st.boundsX + margin - halfW);
    const limY = Math.max(0, st.boundsY + margin - halfH);
    cx = clamp(cx, -limX, limX);
    cy = clamp(cy, -limY, limY);

    const k = 1 - Math.exp(-dt * 5.5);
    this.x += (cx - this.x) * k;
    this.y += (cy - this.y) * k;

    // Shake (decaying noise).
    this.shakeT += dt;
    this.shakeAmp *= Math.exp(-dt * 7);
    if (this.shakeAmp < 0.05) this.shakeAmp = 0;
    this.shakeX = Math.sin(this.shakeT * 71) * Math.cos(this.shakeT * 37) * this.shakeAmp;
    this.shakeY = Math.cos(this.shakeT * 53) * Math.sin(this.shakeT * 29) * this.shakeAmp;
  }

  shake(amount: number): void {
    this.shakeAmp = Math.min(14, this.shakeAmp + amount);
  }

  reset(): void {
    this.initialised = false;
  }

  /** Screen-space (CSS px) centre of the playable view. */
  screenCenter(viewW: number, viewH: number): [number, number] {
    return [viewW / 2, this.insetTop + (viewH - this.insetTop) / 2];
  }
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}
