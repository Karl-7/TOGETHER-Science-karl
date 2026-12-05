// A small canvas graph that draws itself: line series grow as points arrive (the arrays may be mutated
// in place, so labs can append at 60 fps without re-rendering), new points pop in, and an optional
// dashed theory curve sweeps in from the left. Meaning is carried by line style + legend words.
import { useRef } from 'react';
import { useCanvas2D } from './useCanvas2D';
import { usePalette, withAlpha } from './palette';
import { ease, fmt, niceTicks } from './draw';

export interface GraphPoint {
  x: number;
  y: number;
}

export interface GraphSeries {
  id: string;
  label: string;
  points: GraphPoint[];
  mode?: 'line' | 'points';
  color?: string;
  dashed?: boolean;
  width?: number;
  /** Mark the newest point of a line with a dot (default true for lines). */
  head?: boolean;
}

export interface GraphAxis {
  label: string;
  unit: string;
  min: number;
  max: number;
  ticks?: number;
  digits?: number;
  /** Time-style axis: keep a window of (max - min) that scrolls to follow the newest x. */
  follow?: boolean;
}

export interface GraphTheory {
  label: string;
  fn(x: number): number;
  color?: string;
  /** Change this to replay the sweep-in animation (e.g. when a parameter changes). */
  key?: string | number;
}

export interface LiveGraphProps {
  series: GraphSeries[];
  x: GraphAxis;
  y: GraphAxis;
  theory?: GraphTheory;
  /** Plot height in CSS px. */
  height?: number;
  /** Accessible summary of what the graph shows. */
  ariaLabel: string;
  /** Hide the legend row. */
  noLegend?: boolean;
}

const PAD = { l: 46, r: 14, t: 14, b: 40 };

export function LiveGraph({ series, x, y, theory, height = 220, ariaLabel, noLegend }: LiveGraphProps) {
  const pal = usePalette();
  const props = useRef({ series, x, y, theory, pal });
  props.current = { series, x, y, theory, pal };
  const anim = useRef({
    sig: '',
    theoryKey: undefined as unknown,
    theoryT: 0,
    births: new Map<string, number[]>(),
    now: 0,
  });

  const { ref } = useCanvas2D(({ ctx, width: w, height: h, dt, reduced }) => {
    const { series, x, y, theory, pal } = props.current;
    const a = anim.current;
    a.now += dt;

    if (theory && theory.key !== a.theoryKey) {
      a.theoryKey = theory.key;
      a.theoryT = reduced ? 1 : 0;
    }
    let animating = false;
    if (theory && a.theoryT < 1) {
      a.theoryT = Math.min(1, a.theoryT + dt / 0.9);
      animating = true;
    }

    // Track when each point appeared so it can pop in.
    for (const s of series) {
      if (s.mode !== 'points') continue;
      let b = a.births.get(s.id);
      if (!b) a.births.set(s.id, (b = s.points.map(() => -1)));
      if (b.length > s.points.length) b.length = s.points.length;
      while (b.length < s.points.length) b.push(reduced ? -1 : a.now);
      if (b.some((t) => t >= 0 && a.now - t < 0.5)) animating = true;
    }

    // Domain (x may follow the newest sample).
    let x0 = x.min;
    let x1 = x.max;
    if (x.follow) {
      let lastX = -Infinity;
      for (const s of series) {
        const p = s.points[s.points.length - 1];
        if (p && p.x > lastX) lastX = p.x;
      }
      if (lastX > x1) {
        x0 = lastX - (x.max - x.min);
        x1 = lastX;
      }
    }
    const y0 = y.min;
    const y1 = y.max;

    const sig =
      `${w}x${h}|${x0},${x1},${y0},${y1}|${pal.ink}|` +
      series.map((s) => {
        const p = s.points[s.points.length - 1];
        return `${s.id}:${s.points.length}:${p ? p.x.toFixed(4) + ',' + p.y.toFixed(4) : ''}:${s.color ?? ''}`;
      }).join(';') + `|${theory?.key ?? ''}`;
    if (!animating && sig === a.sig) return;
    a.sig = sig;

    const pw = w - PAD.l - PAD.r;
    const ph = h - PAD.t - PAD.b;
    const sx = (v: number) => PAD.l + ((v - x0) / (x1 - x0)) * pw;
    const sy = (v: number) => PAD.t + ph - ((v - y0) / (y1 - y0)) * ph;

    ctx.clearRect(0, 0, w, h);
    ctx.font = `500 12px ${pal.font}`;

    // Grid + ticks.
    const xt = niceTicks(x0, x1, x.ticks ?? Math.max(3, Math.floor(pw / 70)));
    const yt = niceTicks(y0, y1, y.ticks ?? Math.max(3, Math.floor(ph / 44)));
    ctx.strokeStyle = withAlpha(pal.ink, pal.dark ? 0.09 : 0.07);
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (const v of xt) {
      const px = Math.round(sx(v)) + 0.5;
      ctx.moveTo(px, PAD.t);
      ctx.lineTo(px, PAD.t + ph);
    }
    for (const v of yt) {
      const py = Math.round(sy(v)) + 0.5;
      ctx.moveTo(PAD.l, py);
      ctx.lineTo(PAD.l + pw, py);
    }
    ctx.stroke();
    // Axes.
    ctx.strokeStyle = withAlpha(pal.ink, 0.55);
    ctx.beginPath();
    ctx.moveTo(PAD.l + 0.5, PAD.t);
    ctx.lineTo(PAD.l + 0.5, PAD.t + ph + 0.5);
    ctx.lineTo(PAD.l + pw, PAD.t + ph + 0.5);
    ctx.stroke();

    ctx.fillStyle = pal.ink3;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    const xd = x.digits ?? decimalsFor(xt);
    const yd = y.digits ?? decimalsFor(yt);
    for (const v of xt) ctx.fillText(fmt(v, xd), sx(v), PAD.t + ph + 6);
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (const v of yt) ctx.fillText(fmt(v, yd), PAD.l - 7, sy(v));
    // Axis titles: y at top-left, x at bottom-right, both horizontal for easy reading.
    ctx.fillStyle = pal.ink2;
    ctx.font = `600 12px ${pal.font}`;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    ctx.fillText(`${x.label} (${x.unit})`, PAD.l + pw, h - 2);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    const yTitle = `${y.label} (${y.unit})`;
    const tw = ctx.measureText(yTitle).width;
    ctx.fillStyle = withAlpha(pal.surface, 0.85);
    ctx.fillRect(PAD.l + 6, PAD.t + 2, tw + 8, 17);
    ctx.fillStyle = pal.ink2;
    ctx.fillText(yTitle, PAD.l + 10, PAD.t + 4);

    ctx.save();
    ctx.beginPath();
    ctx.rect(PAD.l, PAD.t - 6, pw + 6, ph + 12);
    ctx.clip();

    // Theory curve: dashed, sweeping in.
    if (theory) {
      const reveal = ease.outCubic(a.theoryT);
      const xEnd = x0 + (x1 - x0) * reveal;
      ctx.strokeStyle = theory.color ?? pal.theory;
      ctx.lineWidth = 2;
      ctx.setLineDash([7, 6]);
      ctx.beginPath();
      const steps = Math.max(24, Math.floor(pw / 3));
      let started = false;
      for (let i = 0; i <= steps; i++) {
        const xv = x0 + ((xEnd - x0) * i) / steps;
        const yv = theory.fn(xv);
        if (!Number.isFinite(yv)) {
          started = false;
          continue;
        }
        if (!started) ctx.moveTo(sx(xv), sy(yv));
        else ctx.lineTo(sx(xv), sy(yv));
        started = true;
      }
      ctx.stroke();
      ctx.setLineDash([]);
    }

    for (const s of series) {
      const color = s.color ?? pal.signal;
      const pts = s.points;
      if (!pts.length) continue;
      if (s.mode === 'points') {
        const b = a.births.get(s.id) ?? [];
        for (let i = 0; i < pts.length; i++) {
          const p = pts[i]!;
          const born = b[i] ?? -1;
          const k = born < 0 ? 1 : ease.outBack((a.now - born) / 0.45);
          const r = 6 * Math.max(0, k);
          ctx.fillStyle = color;
          ctx.strokeStyle = pal.surface;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(sx(p.x), sy(p.y), r, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
      } else {
        ctx.strokeStyle = color;
        ctx.lineWidth = s.width ?? 2.5;
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
        if (s.dashed) ctx.setLineDash([7, 6]);
        ctx.beginPath();
        let started = false;
        for (let i = 0; i < pts.length; i++) {
          const p = pts[i]!;
          if (p.x < x0 - (x1 - x0) * 0.02 && i < pts.length - 1 && (pts[i + 1]?.x ?? 0) < x0) continue;
          if (!started) ctx.moveTo(sx(p.x), sy(p.y));
          else ctx.lineTo(sx(p.x), sy(p.y));
          started = true;
        }
        ctx.stroke();
        ctx.setLineDash([]);
        if (s.head !== false) {
          const p = pts[pts.length - 1]!;
          ctx.fillStyle = withAlpha(color, 0.18);
          ctx.beginPath();
          ctx.arc(sx(p.x), sy(p.y), 9, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = color;
          ctx.beginPath();
          ctx.arc(sx(p.x), sy(p.y), 4.5, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
    ctx.restore();
  });

  return (
    <figure className="sk-graph" style={{ margin: 0 }}>
      {!noLegend && (
        <figcaption className="sk-graph__legend">
          {series.map((s) => (
            <span key={s.id} className="sk-graph__key">
              <Swatch color={s.color ?? pal.signal} mode={s.mode ?? 'line'} dashed={s.dashed} />
              {s.label}
            </span>
          ))}
          {theory && (
            <span className="sk-graph__key">
              <Swatch color={theory.color ?? pal.theory} mode="line" dashed />
              {theory.label}
            </span>
          )}
        </figcaption>
      )}
      <div className="sk-graph__canvas" style={{ height }}>
        <canvas ref={ref} role="img" aria-label={ariaLabel} />
      </div>
    </figure>
  );
}

function Swatch({ color, mode, dashed }: { color: string; mode: 'line' | 'points'; dashed?: boolean }) {
  return (
    <svg width="26" height="12" viewBox="0 0 26 12" aria-hidden="true">
      {mode === 'points' ? (
        <circle cx="13" cy="6" r="4.5" fill={color} />
      ) : (
        <line x1="1" y1="6" x2="25" y2="6" stroke={color} strokeWidth="2.5" strokeLinecap="round" strokeDasharray={dashed ? '5 4' : undefined} />
      )}
    </svg>
  );
}

function decimalsFor(ticks: number[]): number {
  if (ticks.length < 2) return 0;
  const step = Math.abs((ticks[1] ?? 0) - (ticks[0] ?? 0));
  if (step >= 1) return 0;
  return Math.min(3, Math.ceil(-Math.log10(step) - 1e-9));
}
