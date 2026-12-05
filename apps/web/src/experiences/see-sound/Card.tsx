// Looping mini "See your voice": a glowing wave swells and tightens under three stars.
import { ThumbCanvas } from '../../sims/kit/ThumbCanvas';
import type { CanvasFrame } from '../../sims/kit/useCanvas2D';

const STAR_X = [0.4, 0.62, 0.84];

function draw({ ctx, width: w, height: h }: CanvasFrame, _pal: unknown, t: number) {
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, '#040b22');
  g.addColorStop(1, '#0b2a66');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  const swell = 0.5 + 0.5 * Math.sin(t * 0.9);
  const amp = (0.12 + 0.34 * swell) * h;
  const k = (Math.PI * 2) / (w * (0.32 - 0.14 * (0.5 + 0.5 * Math.sin(t * 0.45))));
  const base = h * 0.7;
  const yAt = (x: number) => base - Math.sin(x * k - t * 3.2) * amp * Math.min(1, x / (w * 0.25));
  STAR_X.forEach((sx, i) => {
    const lit = swell > 0.45 + i * 0.18;
    const cx = sx * w;
    const cy = h * (0.3 - i * 0.04);
    ctx.globalCompositeOperation = 'lighter';
    if (lit) {
      const r = ctx.createRadialGradient(cx, cy, 0, cx, cy, h * 0.17);
      r.addColorStop(0, 'rgba(255,225,140,0.7)');
      r.addColorStop(1, 'rgba(255,200,90,0)');
      ctx.fillStyle = r;
      ctx.beginPath();
      ctx.arc(cx, cy, h * 0.17, 0, 7);
      ctx.fill();
    }
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = lit ? '#fff4c2' : '#4e6aa8';
    ctx.beginPath();
    for (let j = 0; j < 10; j++) {
      const rr = (j % 2 ? 0.46 : 1) * h * 0.06;
      const a = -Math.PI / 2 + (j * Math.PI) / 5;
      ctx.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
    }
    ctx.closePath();
    ctx.fill();
  });
  ctx.beginPath();
  ctx.moveTo(0, h);
  for (let x = 0; x <= w; x += 4) ctx.lineTo(x, yAt(x));
  ctx.lineTo(w, h);
  ctx.closePath();
  const f = ctx.createLinearGradient(0, h * 0.3, 0, h);
  f.addColorStop(0, 'rgba(70,190,255,0.45)');
  f.addColorStop(1, 'rgba(5,20,60,0.95)');
  ctx.fillStyle = f;
  ctx.fill();
  ctx.beginPath();
  for (let x = 0; x <= w; x += 4) (x ? ctx.lineTo : ctx.moveTo).call(ctx, x, yAt(x));
  ctx.globalCompositeOperation = 'lighter';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 7;
  ctx.strokeStyle = 'rgba(80,200,255,0.2)';
  ctx.stroke();
  ctx.lineWidth = 2.4;
  ctx.strokeStyle = 'rgba(190,240,255,0.95)';
  ctx.stroke();
  ctx.globalCompositeOperation = 'source-over';
}

export default function Card({ playing }: { playing: boolean }) {
  return <ThumbCanvas playing={playing} draw={draw} stillTime={1.9} />;
}
