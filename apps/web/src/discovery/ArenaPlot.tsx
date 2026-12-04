// Measured points (solid, with uncertainty bars) and each hypothesis's fitted curve (dashed, lettered).
import { useEffect, useId, useRef, useState } from 'react';
import { fmt, prettyExpression, type Comparison, type DataPoint, type Hypothesis } from '@together/discovery';
import { EvidenceTag } from '../design';
import { niceTicks, type ArenaAxes } from './arenaSetup';

/** Dash pattern per hypothesis, so curves differ by line style and letter, not only colour. */
export const HYPOTHESIS_DASH = ['7 5', '2 4', '12 4 2 4', '4 3', '14 6'];

const M = { l: 44, r: 20, t: 14, b: 40 };

export interface ArenaPlotProps {
  axes: ArenaAxes;
  data: DataPoint[];
  hypotheses: Hypothesis[];
  comparison: Comparison | null;
  suggested: number | null;
  candidates: number[];
}

export function ArenaPlot({ axes, data, hypotheses, comparison, suggested, candidates }: ArenaPlotProps) {
  const clipId = useId();
  // Draw at the rendered width so text stays readable in a narrow rail.
  const ref = useRef<HTMLElement>(null);
  const [W, setW] = useState(560);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([e]) => { if (e) setW(Math.max(260, Math.round(e.contentRect.width))); });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const H = Math.round(Math.min(300, Math.max(200, W * 0.55)));
  const xsAll = [...data.map((d) => d.x), ...candidates, ...(suggested !== null ? [suggested] : [])];
  const xMinRaw = Math.min(...xsAll);
  const xLo = xMinRaw >= 0 ? 0 : xMinRaw;
  const xHi = Math.max(...xsAll) * 1.05 || 1;
  const yVals = data.flatMap((d) => [d.y + 2 * (d.sy ?? 0), d.y - 2 * (d.sy ?? 0)]);
  const yLo = Math.min(...yVals) >= 0 ? 0 : Math.min(...yVals);
  const yHi = Math.max(...yVals) * 1.3 || 1;
  const sx = (x: number) => M.l + ((x - xLo) / (xHi - xLo)) * (W - M.l - M.r);
  const sy = (y: number) => H - M.b - ((y - yLo) / (yHi - yLo)) * (H - M.t - M.b);
  const xt = niceTicks(xLo, xHi, W < 400 ? 4 : 6);
  const yt = niceTicks(yLo, yHi, 4);

  const curves = hypotheses.map((h, i) => {
    const fit = comparison?.ranking.find((r) => r.hypothesis.id === h.id)?.fit;
    if (!fit?.ok) return null;
    const pts: [number, number][] = [];
    for (let j = 0; j <= 120; j++) {
      const x = xLo + ((xHi - xLo) * j) / 120;
      const y = fit.predict(x);
      if (Number.isFinite(y)) pts.push([x, y]);
    }
    if (pts.length < 2) return null;
    // Label each curve at its last point inside the plot.
    const inside = pts.filter(([, y]) => y >= yLo && y <= yHi);
    const end = inside[inside.length - 1] ?? pts[pts.length - 1]!;
    return { h, i, d: pts.map(([x, y], k) => `${k ? 'L' : 'M'}${sx(x).toFixed(1)},${sy(y).toFixed(1)}`).join(''), end };
  });

  const title = `${axes.yLabel} against ${axes.xLabel}: measured points and hypothesis curves`;
  return (
    <figure className="hya-plot" ref={ref}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={title}>
        <defs>
          <clipPath id={clipId}><rect x={M.l} y={M.t} width={W - M.l - M.r} height={H - M.t - M.b} /></clipPath>
        </defs>
        <g className="hya-axis">
          {yt.map((v) => (
            <g key={`y${v}`}>
              <line x1={M.l} x2={W - M.r} y1={sy(v)} y2={sy(v)} className="hya-grid" />
              <text x={M.l - 6} y={sy(v)} textAnchor="end" dominantBaseline="middle">{fmt(v)}</text>
            </g>
          ))}
          {xt.map((v) => (
            <text key={`x${v}`} x={sx(v)} y={H - M.b + 16} textAnchor="middle">{fmt(v)}</text>
          ))}
          <line x1={M.l} x2={W - M.r} y1={H - M.b} y2={H - M.b} />
          <text x={(M.l + W - M.r) / 2} y={H - 6} textAnchor="middle" className="hya-axis__title">{axes.symbol}{axes.xUnit ? ` (${axes.xUnit})` : ''}</text>
          <text x={12} y={(M.t + H - M.b) / 2} textAnchor="middle" className="hya-axis__title" transform={`rotate(-90 12 ${(M.t + H - M.b) / 2})`}>
            {axes.ySymbol}{axes.yUnit ? ` (${axes.yUnit})` : ''}
          </text>
        </g>
        {suggested !== null && (
          <g className="hya-suggest">
            <line x1={sx(suggested)} x2={sx(suggested)} y1={M.t} y2={H - M.b} strokeDasharray="1 4" />
            <text x={sx(suggested)} y={M.t + 10} textAnchor={sx(suggested) > W - 90 ? 'end' : 'middle'} dx={sx(suggested) > W - 90 ? -4 : 0}>Suggested</text>
          </g>
        )}
        <g clipPath={`url(#${clipId})`}>
          {curves.map((c) => c && (
            <path key={c.h.id} d={c.d} className="hya-curve" strokeDasharray={HYPOTHESIS_DASH[c.i % HYPOTHESIS_DASH.length]} />
          ))}
        </g>
        {curves.map((c) => c && (
          <text key={`l${c.h.id}`} x={sx(c.end[0]) + 6} y={sy(c.end[1])} className="hya-curve__label" dominantBaseline="middle">{String.fromCharCode(65 + c.i)}</text>
        ))}
        <g className="hya-points">
          {data.map((d, k) => (
            <g key={k}>
              {d.sy !== undefined && d.sy > 0 && <line x1={sx(d.x)} x2={sx(d.x)} y1={sy(d.y - d.sy)} y2={sy(d.y + d.sy)} />}
              <circle cx={sx(d.x)} cy={sy(d.y)} r={3.5} />
            </g>
          ))}
        </g>
      </svg>
      <figcaption className="hya-legend">
        <EvidenceTag kind="measured" />
        {curves.map((c) => c && (
          <span key={c.h.id} className="hya-legend__item">
            <svg width="28" height="10" viewBox="0 0 28 10" aria-hidden="true" focusable="false" className="hya-swatch">
              <line x1="1" y1="5" x2="27" y2="5" strokeDasharray={HYPOTHESIS_DASH[c.i % HYPOTHESIS_DASH.length]} />
            </svg>
            Hypothesis {String.fromCharCode(65 + c.i)}: {axes.ySymbol} = {prettyExpression(c.h.expression)}
          </span>
        ))}
      </figcaption>
    </figure>
  );
}
