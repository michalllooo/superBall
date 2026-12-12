import type { JerseyPattern, Team } from '@shared/game/types';
import { TEAM_COLORS } from './theme';

export interface DrawPlayerOptions {
  kicking?: boolean;
  alpha?: number;
  dashedOutlineColor?: string;
  rimGlowColor?: string;
}

/**
 * Draws a player disc (jersey pattern + avatar). Shared by the game
 * renderer and the menu avatar preview so both always match.
 */
export function drawPlayerDisc(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  team: Team,
  pattern: JerseyPattern,
  avatar: string,
  opts: DrawPlayerOptions = {},
): void {
  const c = TEAM_COLORS[team];
  ctx.save();
  ctx.globalAlpha = opts.alpha ?? 1;

  // Body + pattern (clipped to the circle).
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = c.main;
  ctx.fill();
  ctx.save();
  ctx.clip();
  if (pattern === 'stripes') {
    ctx.fillStyle = c.dark;
    const w = r * 0.42;
    ctx.fillRect(x - w * 1.5, y - r, w, r * 2);
    ctx.fillRect(x + w * 0.5, y - r, w, r * 2);
  } else if (pattern === 'split') {
    ctx.fillStyle = c.dark;
    ctx.beginPath();
    ctx.moveTo(x + r * 0.35, y - r);
    ctx.lineTo(x + r, y - r);
    ctx.lineTo(x + r, y + r);
    ctx.lineTo(x - r * 0.35, y + r);
    ctx.closePath();
    ctx.fill();
  }
  // Soft top-left highlight for a hint of volume.
  const hl = ctx.createRadialGradient(x - r * 0.45, y - r * 0.55, r * 0.1, x, y, r * 1.1);
  hl.addColorStop(0, 'rgba(255,255,255,0.28)');
  hl.addColorStop(0.6, 'rgba(255,255,255,0.03)');
  hl.addColorStop(1, 'rgba(0,0,0,0.18)');
  ctx.fillStyle = hl;
  ctx.fillRect(x - r, y - r, r * 2, r * 2);
  ctx.restore();

  // Outline: white while holding kick, dashed while Phased, or glowing on Turbo/Overcharge.
  ctx.beginPath();
  ctx.arc(x, y, r - 1, 0, Math.PI * 2);
  if (opts.dashedOutlineColor) {
    ctx.save();
    ctx.globalAlpha = 0.92;
    ctx.setLineDash([4.5, 4]);
    ctx.lineWidth = 2.4;
    ctx.strokeStyle = opts.dashedOutlineColor;
    ctx.stroke();
    ctx.restore();
  } else if (opts.kicking) {
    ctx.lineWidth = 2.6;
    ctx.strokeStyle = '#ffffff';
    ctx.shadowColor = 'rgba(255,255,255,0.8)';
    ctx.shadowBlur = r * 0.6;
    ctx.stroke();
  } else if (opts.rimGlowColor) {
    ctx.lineWidth = 2.4;
    ctx.strokeStyle = opts.rimGlowColor;
    ctx.shadowColor = opts.rimGlowColor;
    ctx.shadowBlur = r * 0.45;
    ctx.stroke();
  } else {
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(6, 10, 16, 0.9)';
    ctx.stroke();
  }
  ctx.shadowBlur = 0;

  // Avatar.
  if (avatar) {
    const chars = Array.from(avatar).slice(0, 2).join('');
    const size = chars.length > 1 && !/\p{Extended_Pictographic}/u.test(chars) ? r * 0.95 : r * 1.05;
    ctx.font = `800 ${size}px Inter, system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.fillText(chars, x + r * 0.05, y + r * 0.1);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(chars, x, y + r * 0.04);
  }
  ctx.restore();
}
