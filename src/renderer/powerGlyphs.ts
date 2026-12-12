import type { PowerType } from '@shared/game/superpowers';

/**
 * Pure geometric vector icons drawn directly on HTML5 Canvas for orbs and
 * player badges — zero system emojis, matching the SVG HUD icons 1:1.
 */
export function drawPowerGlyph(
  ctx: CanvasRenderingContext2D,
  power: PowerType,
  x: number,
  y: number,
  size: number,
  color: string,
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = Math.max(1.4, size * 0.2);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const s = size;
  switch (power) {
    case 'dash': {
      // Double forward chevron »
      ctx.beginPath();
      ctx.moveTo(-s * 0.55, -s * 0.55);
      ctx.lineTo(-s * 0.02, 0);
      ctx.lineTo(-s * 0.55, s * 0.55);
      ctx.moveTo(s * 0.05, -s * 0.55);
      ctx.lineTo(s * 0.58, 0);
      ctx.lineTo(s * 0.05, s * 0.55);
      ctx.stroke();
      break;
    }
    case 'overcharge': {
      // Sharp lightning bolt
      ctx.beginPath();
      ctx.moveTo(s * 0.12, -s * 0.72);
      ctx.lineTo(-s * 0.45, s * 0.05);
      ctx.lineTo(s * 0.04, s * 0.05);
      ctx.lineTo(-s * 0.12, s * 0.72);
      ctx.lineTo(s * 0.45, -s * 0.05);
      ctx.lineTo(-s * 0.04, -s * 0.05);
      ctx.closePath();
      ctx.fill();
      break;
    }
    case 'freeze': {
      // Geometric hexagon + centre dot
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = (i * Math.PI) / 3 - Math.PI / 6;
        const px = Math.cos(a) * s * 0.68;
        const py = Math.sin(a) * s * 0.68;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, s * 0.18, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'phase': {
      // Dashed ghost ring + solid core dot
      ctx.save();
      ctx.setLineDash([s * 0.32, s * 0.26]);
      ctx.beginPath();
      ctx.arc(0, 0, s * 0.64, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
      ctx.beginPath();
      ctx.arc(0, 0, s * 0.22, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'curve': {
      // Sweeping curved arc + arrowhead
      ctx.beginPath();
      ctx.arc(s * 0.1, s * 0.15, s * 0.62, Math.PI * 0.95, -Math.PI * 0.25, false);
      ctx.stroke();
      const tipX = s * 0.1 + Math.cos(-Math.PI * 0.25) * s * 0.62;
      const tipY = s * 0.15 + Math.sin(-Math.PI * 0.25) * s * 0.62;
      ctx.beginPath();
      ctx.moveTo(tipX - s * 0.34, tipY - s * 0.06);
      ctx.lineTo(tipX + s * 0.04, tipY + s * 0.04);
      ctx.lineTo(tipX - s * 0.08, tipY + s * 0.34);
      ctx.stroke();
      break;
    }
    case 'turbo': {
      // Three parallel speed streaks + forward arrow
      ctx.beginPath();
      ctx.moveTo(-s * 0.65, -s * 0.38);
      ctx.lineTo(s * 0.25, -s * 0.38);
      ctx.moveTo(-s * 0.75, 0);
      ctx.lineTo(s * 0.62, 0);
      ctx.moveTo(-s * 0.55, s * 0.38);
      ctx.lineTo(s * 0.25, s * 0.38);
      ctx.moveTo(s * 0.26, -s * 0.32);
      ctx.lineTo(s * 0.65, 0);
      ctx.lineTo(s * 0.26, s * 0.32);
      ctx.stroke();
      break;
    }
  }
  ctx.restore();
}
