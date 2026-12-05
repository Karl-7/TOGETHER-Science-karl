// Looping mini "See your voice": a phosphor trace on a scope screen swells and changes pitch.
import { ThumbCanvas } from '../../sims/kit/ThumbCanvas';
import type { CanvasFrame } from '../../sims/kit/useCanvas2D';
import { waveAt } from './model';

function draw({ ctx, width: w, height: h }: CanvasFrame, _pal: unknown, t: number) {
  const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, Math.hypot(w, h) * 0.6);
  g.addColorStop(0, '#0d1c16');
  g.addColorStop(1, '#030605');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = 'rgba(110,255,180,0.09)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let i = 1; i < 8; i++) {
    const x = Math.round((w * i) / 8) + 0.5;
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
  }
  for (let j = 1; j < 6; j++) {
    const y = Math.round((h * j) / 6) + 0.5;
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
  }
  ctx.stroke();
  const amp = 0.25 + 0.55 * (0.5 + 0.5 * Math.sin(t * 0.9));
  const hz = 150 + 250 * (0.5 + 0.5 * Math.sin(t * 0.45));
  const span = 0.016;
  ctx.beginPath();
  for (let x = 0; x <= w; x += 2) {
    const y = h / 2 - waveAt((x / w) * span, hz, amp) * h * 0.4;
    if (x) ctx.lineTo(x, y);
    else ctx.moveTo(x, y);
  }
  ctx.globalCompositeOperation = 'lighter';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 7;
  ctx.strokeStyle = 'rgba(40,255,140,0.12)';
  ctx.stroke();
  ctx.lineWidth = 3;
  ctx.strokeStyle = 'rgba(70,255,160,0.35)';
  ctx.stroke();
  ctx.lineWidth = 1.4;
  ctx.strokeStyle = 'rgba(215,255,230,0.95)';
  ctx.stroke();
  ctx.globalCompositeOperation = 'source-over';
}

export default function Card({ playing }: { playing: boolean }) {
  return <ThumbCanvas playing={playing} draw={draw} stillTime={1.9} />;
}
