// Looping mini "Mix the light": three spotlight pools drift together on a dark stage floor and blend.
import { ThumbCanvas } from '../../sims/kit/ThumbCanvas';
import type { CanvasFrame } from '../../sims/kit/useCanvas2D';

const COL = ['255,40,60', '40,255,110', '50,110,255'];

function draw({ ctx, width: w, height: h }: CanvasFrame, _pal: unknown, t: number) {
  ctx.globalCompositeOperation = 'source-over';
  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, '#0a0b0e');
  bg.addColorStop(0.35, '#15161b');
  bg.addColorStop(0.36, '#0e0f12');
  bg.addColorStop(1, '#060608');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);
  const R = Math.min(w * 0.32, h * 0.6);
  const gather = 0.55 + 0.45 * Math.sin(t * 0.8);
  const d = R * (0.35 + 0.5 * gather);
  const cx = w / 2;
  const cy = h * 0.66;
  const pts = [
    [cx - d, cy - d * 0.28],
    [cx + d, cy - d * 0.28],
    [cx, cy + d * 0.48],
  ];
  ctx.globalCompositeOperation = 'lighter';
  pts.forEach((pt, i) => {
    const [x, y] = pt as [number, number];
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(1, 0.5);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, R);
    g.addColorStop(0, `rgba(${COL[i]!},1)`);
    g.addColorStop(0.8, `rgba(${COL[i]!},0.92)`);
    g.addColorStop(1, `rgba(${COL[i]!},0)`);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, R, 0, 7);
    ctx.fill();
    ctx.restore();
  });
  ctx.globalCompositeOperation = 'source-over';
}

export default function Card({ playing }: { playing: boolean }) {
  return <ThumbCanvas playing={playing} draw={draw} stillTime={0.2} />;
}
