// uPlot wrapper with an evidence legend (text + line style) and a table view of the same data.
import { useEffect, useMemo, useRef, useState } from 'react';
import uPlot from 'uplot';
import 'uplot/dist/uPlot.min.css';
import type { EvidenceClass } from '@together/protocol';
import { toSig } from './analysis';

export interface Trace {
  label: string;
  evidence: EvidenceClass | 'invalid';
  /** Sorted x values and matching y values; null = gap (never bridged). */
  x: number[];
  y: (number | null)[];
  color?: string;
  line?: boolean;
  points?: boolean;
}

export const EVIDENCE_STYLE: Record<Trace['evidence'], { dash: number[]; word: string; width: number; token: string }> = {
  measured: { dash: [], word: 'measured, solid line', width: 2.5, token: '--evidence-measured' },
  derived: { dash: [], word: 'derived, points', width: 1.5, token: '--evidence-derived' },
  predicted: { dash: [7, 5], word: 'predicted, dashed line', width: 2, token: '--evidence-predicted' },
  illustrative: { dash: [1.5, 4], word: 'illustrative, dotted line', width: 2, token: '--evidence-illustrative' },
  invalid: { dash: [], word: 'invalid reading, × marker', width: 1.5, token: '--danger' },
};

const cssVar = (name: string, fallback: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;

function crossPoints(u: uPlot, seriesIdx: number) {
  const ctx = u.ctx;
  const s = u.series[seriesIdx]!;
  const xs = u.data[0];
  const ys = u.data[seriesIdx]!;
  const r = 4 * devicePixelRatio;
  ctx.save();
  ctx.strokeStyle = String(s.stroke instanceof Function ? s.stroke(u, seriesIdx) : s.stroke);
  ctx.lineWidth = 1.5 * devicePixelRatio;
  ctx.beginPath();
  for (let i = 0; i < xs.length; i++) {
    const y = ys[i];
    if (y === null || y === undefined) continue;
    const cx = u.valToPos(xs[i]!, 'x', true);
    const cy = u.valToPos(y, 'y', true);
    ctx.moveTo(cx - r, cy - r); ctx.lineTo(cx + r, cy + r);
    ctx.moveTo(cx + r, cy - r); ctx.lineTo(cx - r, cy + r);
  }
  ctx.stroke();
  ctx.restore();
  return null;
}

export function TracePlot({ traces, xLabel, yLabel, height = 220, title, live, onCursor, onSelect, tableLimit = 400 }: {
  traces: Trace[]; xLabel: string; yLabel: string; height?: number; title: string; live?: boolean;
  onCursor?: (x: number | null) => void; onSelect?: (x0: number, x1: number) => void; tableLimit?: number;
}) {
  const host = useRef<HTMLDivElement>(null);
  const plot = useRef<uPlot | null>(null);
  const [width, setWidth] = useState(600);
  const [showTable, setShowTable] = useState(false);
  const cb = useRef({ onCursor, onSelect });
  cb.current = { onCursor, onSelect };

  const data = useMemo(() => {
    const tables = traces.map((t) => [t.x, t.y] as uPlot.AlignedData);
    if (!tables.length) return [[]] as unknown as uPlot.AlignedData;
    return tables.length === 1 ? tables[0]! : uPlot.join(tables);
  }, [traces]);
  const shape = traces.map((t) => `${t.label}|${t.evidence}|${t.color}|${t.line}|${t.points}`).join(';');

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.max(240, Math.floor(e!.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const ink = cssVar('--ink-3', '#6e6e73');
    const grid = cssVar('--line', '#d9d9de');
    const opts: uPlot.Options = {
      width, height, legend: { show: false }, padding: [8, 8, 0, 0],
      cursor: { drag: { x: !!cb.current.onSelect, y: false, setScale: false }, points: { size: 6 } },
      scales: { x: { time: false } },
      axes: [
        { label: xLabel, stroke: ink, grid: { stroke: grid, width: 1 }, ticks: { stroke: grid }, labelSize: 22, size: 34 },
        { label: yLabel, stroke: ink, grid: { stroke: grid, width: 1 }, ticks: { stroke: grid }, labelSize: 22, size: 52 },
      ],
      series: [
        {},
        ...traces.map((t) => {
          const st = EVIDENCE_STYLE[t.evidence];
          const color = t.color ?? cssVar(st.token, '#0a5ad4');
          const s: uPlot.Series = { label: t.label, stroke: color, width: st.width, dash: st.dash, spanGaps: false, points: { show: !!t.points, size: 7, fill: color } };
          if (t.line === false) s.paths = () => null;
          if (t.evidence === 'invalid') { s.paths = () => null; s.points = { show: false }; }
          return s;
        }),
      ],
      hooks: {
        draw: [(u) => traces.forEach((t, i) => { if (t.evidence === 'invalid') crossPoints(u, i + 1); })],
        setCursor: [(u) => cb.current.onCursor?.(u.cursor.idx == null ? null : (u.data[0][u.cursor.idx] ?? null))],
        setSelect: [(u) => {
          if (u.select.width < 4) return;
          const x0 = u.posToVal(u.select.left, 'x');
          const x1 = u.posToVal(u.select.left + u.select.width, 'x');
          cb.current.onSelect?.(x0, x1);
        }],
      },
    };
    plot.current = new uPlot(opts, data, el);
    return () => { plot.current?.destroy(); plot.current = null; };
    // Rebuild only when the series set, size or labels change; data updates go through setData below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shape, width, height, xLabel, yLabel]);

  useEffect(() => { plot.current?.setData(data, true); }, [data]);

  const rows = useMemo(() => {
    const xs = data[0] as number[];
    const start = Math.max(0, xs.length - tableLimit);
    return xs.slice(start).map((x, i) => [x, ...traces.map((_, k) => (data[k + 1] as (number | null | undefined)[])[start + i])]);
  }, [data, traces, tableLimit]);

  return (
    <figure className="lab-plot" aria-label={title}>
      <div className="lab-plot-head">
        <ul className="lab-legend" aria-label="Legend">
          {traces.map((t) => (
            <li key={t.label}>
              <svg width="28" height="10" aria-hidden="true">
                {t.evidence === 'invalid'
                  ? <path d="M10 1 L18 9 M18 1 L10 9" stroke={t.color ?? 'var(--danger)'} strokeWidth="1.5" />
                  : t.line === false
                    ? <circle cx="14" cy="5" r="3.5" fill={t.color ?? `var(${EVIDENCE_STYLE[t.evidence].token})`} />
                    : <line x1="1" y1="5" x2="27" y2="5" stroke={t.color ?? `var(${EVIDENCE_STYLE[t.evidence].token})`} strokeWidth={EVIDENCE_STYLE[t.evidence].width} strokeDasharray={EVIDENCE_STYLE[t.evidence].dash.join(' ')} />}
              </svg>
              <span>{t.label}</span> <span className="lab-legend-class">{t.line === false && t.evidence !== 'invalid' ? `${t.evidence}, points` : EVIDENCE_STYLE[t.evidence].word}</span>
            </li>
          ))}
        </ul>
        <button type="button" className="lab-link" aria-pressed={showTable} onClick={() => setShowTable((v) => !v)}>
          {showTable ? 'Chart' : 'Table'}
        </button>
      </div>
      <div ref={host} className="lab-plot-canvas" hidden={showTable} aria-hidden="true" />
      {showTable && (
        <div className="lab-table-wrap" tabIndex={0} aria-label={`${title} as a table`}>
          <table className="lab-table">
            <caption className="sr-only">{title}{live ? ', most recent rows last' : ''}</caption>
            <thead><tr><th scope="col">{xLabel}</th>{traces.map((t) => <th scope="col" key={t.label}>{t.label}</th>)}</tr></thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={i}>{r.map((c, k) => <td key={k}>{c === null ? (k ? 'gap' : '') : c === undefined ? '' : toSig(c, 4)}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </figure>
  );
}
