// Two plots with linked selection: per-condition dot plots (mean ± SE) and aligned raw traces.
// Run A is a filled circle on a solid line, Run B a filled square on a dashed line: never colour alone.
// Both plots draw at their real pixel width, so labels keep their size on a phone and on a projector.
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type RefObject } from 'react';
import type { Sample } from '@together/protocol';
import { alignOrigin, formatNumber, type AlignMethod, type ConditionComparison, type TrialValue } from './model';
import type { Lang } from './text';

export interface Selection { run: 'a' | 'b'; trialId: string }

/** Width of an element in CSS px, kept current with a ResizeObserver. */
export function useWidth<T extends Element>(fallback: number): [RefObject<T>, number] {
  const ref = useRef<T>(null);
  const [w, setW] = useState(fallback);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const set = () => setW(Math.max(160, Math.round(el.getBoundingClientRect().width)));
    set();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(set);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

export function ticks(lo: number, hi: number, n = 5): number[] {
  const span = hi - lo || 1;
  const step0 = span / n;
  const mag = 10 ** Math.floor(Math.log10(step0));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= step0) ?? step0;
  const out: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + step * 1e-9; v += step) out.push(Number(v.toFixed(10)));
  return out;
}

const isSel = (sel: Selection | undefined, v: { run: 'a' | 'b'; trialId: string }) => !!sel && sel.run === v.run && sel.trialId === v.trialId;

function onKey(fn: () => void) {
  return (e: KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fn(); } };
}

export function Marker({ run, x, y, hollow, r = 5 }: { run: 'a' | 'b'; x: number; y: number; hollow?: boolean; r?: number }) {
  const cls = `cmp-mark cmp-mark--${run}${hollow ? ' cmp-mark--hollow' : ''}`;
  return run === 'a' ? <circle className={cls} cx={x} cy={y} r={r} /> : <rect className={cls} x={x - r} y={y - r} width={r * 2} height={r * 2} rx={1.5} />;
}

export interface PanelLabels { nameA: string; nameB: string; excluded: string; trial: (n: number) => string }

/** One condition: every trial as a point, with each run's mean and standard error beside its points. */
export function ConditionPanel({ row, values, unit, quantity, labels, selected, onSelect, lang }: {
  row: ConditionComparison; values: TrialValue[]; unit: string; quantity: string; labels: PanelLabels;
  selected?: Selection; onSelect: (s: Selection) => void; lang: Lang;
}) {
  const [ref, W] = useWidth<HTMLDivElement>(260);
  const H = 240;
  const top = 12;
  const bottom = 12;
  const left = 56;
  const pts = values.filter((v) => v.value !== undefined && v.condKey === row.key) as (TrialValue & { value: number })[];
  const ys = pts.map((p) => p.value);
  for (const g of [row.a, row.b]) if (g.mean !== undefined && g.se !== undefined) ys.push(g.mean - g.se, g.mean + g.se);
  const lo0 = ys.length ? Math.min(...ys) : 0;
  const hi0 = ys.length ? Math.max(...ys) : 1;
  const padY = (hi0 - lo0 || Math.abs(hi0) * 0.01 || 1) * 0.15;
  const lo = lo0 - padY;
  const hi = hi0 + padY;
  const y = (v: number) => top + (1 - (v - lo) / (hi - lo)) * (H - top - bottom);
  const plotW = W - left - 8;
  const cx = left + plotW / 2;
  const tk = ticks(lo, hi, 4);
  const step = tk.length > 1 ? tk[1]! - tk[0]! : 1;
  const sig = Math.max(3, Math.ceil(Math.log10(Math.abs(hi) / step)) + 1);
  const name = (run: 'a' | 'b') => (run === 'a' ? labels.nameA : labels.nameB);

  return (
    <div ref={ref} className="cmp-panel__plot">
      <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} className="cmp-svg" role="group"
        aria-label={`${quantity} (${unit}), ${row.label}: ${labels.nameA} ●, ${labels.nameB} ■, mean ± SE`}>
        {tk.map((t) => (
          <g key={t}>
            <line className="cmp-grid" x1={left} x2={W - 8} y1={y(t)} y2={y(t)} />
            <text className="cmp-tick" x={left - 6} y={y(t)} textAnchor="end" dominantBaseline="middle">{formatNumber(t, sig, lang)}</text>
          </g>
        ))}
        {(['a', 'b'] as const).map((run) => {
          const g = run === 'a' ? row.a : row.b;
          const side = run === 'a' ? -1 : 1;
          const x0 = cx + side * plotW * 0.22;
          const xm = x0 + side * 26;
          const mine = pts.filter((p) => p.run === run);
          return (
            <g key={run}>
              {g.mean !== undefined && (
                <g className="cmp-mean" aria-hidden="true">
                  {g.se !== undefined && <>
                    <line x1={xm} x2={xm} y1={y(g.mean - g.se)} y2={y(g.mean + g.se)} />
                    <line x1={xm - 4} x2={xm + 4} y1={y(g.mean - g.se)} y2={y(g.mean - g.se)} />
                    <line x1={xm - 4} x2={xm + 4} y1={y(g.mean + g.se)} y2={y(g.mean + g.se)} />
                  </>}
                  <line className="cmp-mean__bar" x1={xm - 9} x2={xm + 9} y1={y(g.mean)} y2={y(g.mean)} />
                </g>
              )}
              {mine.map((p, k) => {
                const px = x0 + ((k % 3) - 1) * 10;
                const label = `${name(run)}, ${labels.trial(p.index)}, ${formatNumber(p.value, 4, lang)} ${unit}${p.included ? '' : ` (${labels.excluded})`}`;
                return (
                  <g key={p.trialId} className={`cmp-dot${isSel(selected, p) ? ' is-selected' : ''}`} role="button" tabIndex={0} aria-label={label}
                    aria-pressed={isSel(selected, p)} onClick={() => onSelect(p)} onKeyDown={onKey(() => onSelect(p))}>
                    <title>{label}</title>
                    <circle className="cmp-hit" cx={px} cy={y(p.value)} r={12} />
                    {isSel(selected, p) && <circle className="cmp-ring" cx={px} cy={y(p.value)} r={9} />}
                    <Marker run={run} x={px} y={y(p.value)} hollow={!p.included} />
                    {Object.keys(p.flags).some((f) => f !== 'gap-before') && <text className="cmp-flagmark" x={px + 7} y={y(p.value) - 6} aria-hidden="true">!</text>}
                  </g>
                );
              })}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export interface TraceInput { run: 'a' | 'b'; trialId: string; index: number; samples: Sample[]; firstEventT?: number }

export interface TraceLabels { nameA: string; nameB: string; time: string; evidence: string; lineA: string; lineB: string; trial: (n: number) => string }

export function TracePlot({ traces, channel, method, labels, selected, onSelect, lang }: {
  traces: TraceInput[]; channel: string; method: AlignMethod; labels: TraceLabels;
  selected?: Selection; onSelect: (s: Selection) => void; lang: Lang;
}) {
  const [ref, TW] = useWidth<HTMLDivElement>(720);
  const narrow = TW < 520;
  const H = narrow ? 220 : 280;
  const PAD = { l: narrow ? 52 : 64, r: 12, t: 12, b: 40 };
  const before = 0.5;
  const after = narrow ? 3 : 5;
  const lines = useMemo(() => traces.map((tr) => {
    const { t0, fallback } = alignOrigin(tr.samples, tr.firstEventT, method);
    const segs: [number, number][][] = [];
    let cur: [number, number][] = [];
    let unit = '';
    for (const s of tr.samples) {
      if (s.channelId !== channel) continue;
      const dt = s.t - t0;
      if (dt < -before || dt > after) continue;
      unit ||= s.unit;
      const bad = typeof s.value !== 'number' || s.quality.some((q) => q === 'invalid' || q === 'out-of-range' || q === 'stale');
      if (bad) { if (cur.length) segs.push(cur); cur = []; continue; }
      cur.push([dt, s.value as number]);
    }
    if (cur.length) segs.push(cur);
    return { ...tr, segs, fallback, unit };
  }), [traces, channel, method, after]);
  const all = lines.flatMap((l) => l.segs.flat().map((p) => p[1]));
  const lo = Math.min(0, ...all);
  const hi = Math.max(...all, 1) * 1.05;
  const x = (t: number) => PAD.l + ((t + before) / (before + after)) * (TW - PAD.l - PAD.r);
  const y = (v: number) => PAD.t + (1 - (v - lo) / (hi - lo)) * (H - PAD.t - PAD.b);
  const unit = lines.find((l) => l.unit)?.unit ?? '';
  const ordered = [...lines].sort((p, q) => Number(isSel(selected, p)) - Number(isSel(selected, q)));

  return (
    <div ref={ref} className="cmp-trace-wrap">
      <svg width={TW} height={H} viewBox={`0 0 ${TW} ${H}`} className="cmp-svg" role="group"
        aria-label={`${labels.evidence}: ${channel} (${unit}); ${labels.nameA}, ${labels.lineA}; ${labels.nameB}, ${labels.lineB}`}>
        {ticks(lo, hi, 4).map((t) => (
          <g key={t}>
            <line className="cmp-grid" x1={PAD.l} x2={TW - PAD.r} y1={y(t)} y2={y(t)} />
            <text className="cmp-tick" x={PAD.l - 8} y={y(t)} textAnchor="end" dominantBaseline="middle">{formatNumber(t, 3, lang)}</text>
          </g>
        ))}
        {ticks(-before, after, narrow ? 4 : 6).map((t) => (
          <text key={t} className="cmp-tick" x={x(t)} y={H - PAD.b + 18} textAnchor="middle">{formatNumber(t, 2, lang)}</text>
        ))}
        <text className="cmp-axis-label" x={(TW + PAD.l) / 2} y={H - 4} textAnchor="middle">{labels.time}</text>
        <text className="cmp-axis-label" transform={`translate(14 ${(H - PAD.b + PAD.t) / 2}) rotate(-90)`} textAnchor="middle">{unit}</text>
        <line className="cmp-origin" x1={x(0)} x2={x(0)} y1={PAD.t} y2={H - PAD.b} />
        {ordered.map((l) => {
          const sel = isSel(selected, l);
          const d = l.segs.map((seg) => seg.map(([t, v], i) => `${i ? 'L' : 'M'}${x(t).toFixed(1)} ${y(v).toFixed(1)}`).join('')).join('');
          const label = `${l.run === 'a' ? labels.nameA : labels.nameB}, ${labels.trial(l.index)}`;
          return (
            <g key={`${l.run}-${l.trialId}`} className={`cmp-trace cmp-trace--${l.run}${sel ? ' is-selected' : selected ? ' is-dim' : ''}`}
              role="button" tabIndex={0} aria-label={label} aria-pressed={sel} onClick={() => onSelect(l)} onKeyDown={onKey(() => onSelect(l))}>
              <title>{label}</title>
              <path className="cmp-trace__hit" d={d} />
              <path className="cmp-trace__line" d={d} />
            </g>
          );
        })}
      </svg>
    </div>
  );
}

/** How many traces fell back to their first sample (no detected event). */
export function fallbackCount(traces: TraceInput[], method: AlignMethod): number {
  return traces.filter((t) => alignOrigin(t.samples, t.firstEventT, method).fallback).length;
}
