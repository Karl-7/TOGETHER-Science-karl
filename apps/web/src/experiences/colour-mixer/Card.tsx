// Looping mini "Mix the light": three coloured lights drift together and blend.
import { ThumbCanvas } from '../../sims/kit/ThumbCanvas';
import type { CanvasFrame } from '../../sims/kit/useCanvas2D';

const COL = ['255,40,60', '40,255,110', '50,110,255'];

function draw({ ctx, width: w, height: h }: CanvasFrame, _pal: unknown, t: number) {
  ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = '#05060b';
  ctx.fillRect(0, 0, w, h);
  const R = Math.min(w * 0.3, h * 0.36);
  const gather = 0.55 + 0.45 * Math.sin(t * 0.8);
  const d = R * (0.35 + 0.5 * gather);
  const cx = w / 2;
  const cy = h * 0.52;
  const pts = [
    [cx - d, cy - d * 0.55],
    [cx + d, cy - d * 0.55],
    [cx, cy + d * 0.95],
  ];
  ctx.globalCompositeOperation = 'lighter';
  pts.forEach((pt, i) => {
    const [x, y] = pt as [number, number];
    const g = ctx.createRadialGradient(x, y, 0, x, y, R);
    g.addColorStop(0, `rgba(${COL[i]!},1)`);
    g.addColorStop(0.8, `rgba(${COL[i]!},0.92)`);
    g.addColorStop(1, `rgba(${COL[i]!},0)`);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, R, 0, 7);
    ctx.fill();
  });
  ctx.globalCompositeOperation = 'source-over';
}

export default function Card({ playing }: { playing: boolean }) {
  return <ThumbCanvas playing={playing} draw={draw} stillTime={0.2} />;
}
