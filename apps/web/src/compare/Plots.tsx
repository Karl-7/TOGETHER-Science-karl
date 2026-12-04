// Two plots with linked selection: per-condition dot plots (mean ± SE) and aligned raw traces.
// Station A is a filled circle on a solid line, Station B a filled square on a dashed line: never colour alone.
import { useMemo, type KeyboardEvent } from 'react';
import type { Sample } from '@together/protocol';
import { alignOrigin, formatNumber, type AlignMethod, type ConditionComparison, type TrialValue } from './model';

export interface Selection { run: 'a' | 'b'; trialId: string }

const W = 720;
const PAD = { l: 64, r: 16, t: 16, b: 44 };


function ticks(lo: number, hi: number, n = 5): number[] {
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

function Marker({ run, x, y, hollow, r = 5 }: { run: 'a' | 'b'; x: number; y: number; hollow?: boolean; r?: number }) {
  const cls = `cmp-mark cmp-mark--${run}${hollow ? ' cmp-mark--hollow' : ''}`;
  return run === 'a' ? <circle className={cls} cx={x} cy={y} r={r} /> : <rect className={cls} x={x - r} y={y - r} width={r * 2} height={r * 2} rx={1.5} />;
}

export function DotPlot({ rows, values, unit, quantity, nameA, nameB, selected, onSelect }: {
  rows: ConditionComparison[]; values: TrialValue[]; unit: string; quantity: string; nameA: string; nameB: string;
  selected?: Selection; onSelect: (s: Selection) => void;
}) {
  const H = 280;
  const n = Math.max(1, rows.length);
  const gap = 16;
  const pw = (W - gap * (n - 1)) / n;
  const top = 12;
  const bottom = 40;
  const left = 56;

  return (
    <figure className="cmp-fig">
      <svg viewBox={`0 0 ${W} ${H}`} className="cmp-svg" role="group" aria-label={`${quantity} (${unit}) per trial, one panel per condition with its own scale; ${nameA} as circles and ${nameB} as squares, with mean and standard error`}>
        {rows.map((r, i) => {
          const pts = values.filter((v) => v.value !== undefined && v.condKey === r.key) as (TrialValue & { value: number })[];
          const ys = pts.map((p) => p.value);
          for (const g of [r.a, r.b]) if (g.mean !== undefined && g.se !== undefined) ys.push(g.mean - g.se, g.mean + g.se);
          const lo0 = Math.min(...ys);
          const hi0 = Math.max(...ys);
          const padY = (hi0 - lo0 || Math.abs(hi0) * 0.01 || 1) * 0.15;
          const lo = lo0 - padY;
          const hi = hi0 + padY;
          const ox = i * (pw + gap);
          const y = (v: number) => top + (1 - (v - lo) / (hi - lo)) * (H - top - bottom);
          const plotW = pw - left;
          const cx = ox + left + plotW / 2;
          const tk = ticks(lo, hi, 4);
          const step = tk.length > 1 ? tk[1]! - tk[0]! : 1;
          const sig = Math.max(3, Math.ceil(Math.log10(Math.abs(hi) / step)) + 1);
          return (
            <g key={r.key}>
              {tk.map((t) => (
                <g key={t}>
                  <line className="cmp-grid" x1={ox + left} x2={ox + pw} y1={y(t)} y2={y(t)} />
                  <text className="cmp-tick" x={ox + left - 6} y={y(t)} textAnchor="end" dominantBaseline="middle">{formatNumber(t, sig)}</text>
                </g>
              ))}
              <text className="cmp-panel-label" x={cx} y={H - bottom + 24} textAnchor="middle">{r.label}</text>
              {(['a', 'b'] as const).map((run) => {
                const g = run === 'a' ? r.a : r.b;
                const side = run === 'a' ? -1 : 1;
                const x0 = cx + side * plotW * 0.2;
                const xm = x0 + side * 24;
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
                      const px = x0 + ((k % 3) - 1) * 9;
                      const label = `${run === 'a' ? nameA : nameB}, trial ${p.index}, ${r.label}: ${formatNumber(p.value, 4)} ${unit}${p.included ? '' : ' (not in statistics)'}`;
                      return (
                        <g key={p.trialId} className={`cmp-dot${isSel(selected, p) ? ' is-selected' : ''}`} role="button" tabIndex={0} aria-label={label}
                          aria-pressed={isSel(selected, p)} onClick={() => onSelect(p)} onKeyDown={onKey(() => onSelect(p))}>
                          <title>{label}</title>
                          <circle className="cmp-hit" cx={px} cy={y(p.value)} r={11} />
                          {isSel(selected, p) && <circle className="cmp-ring" cx={px} cy={y(p.value)} r={9} />}
                          <Marker run={run} x={px} y={y(p.value)} hollow={!p.included} />
                          {Object.keys(p.flags).some((f) => f !== 'gap-before') && <text className="cmp-flagmark" x={px + 7} y={y(p.value) - 6} aria-hidden="true">!</text>}
                        </g>
                      );
                    })}
                  </g>
                );
              })}
            </g>
          );
        })}
      </svg>
      <figcaption className="cmp-legend">
        <span><svg width="12" height="12" aria-hidden="true"><Marker run="a" x={6} y={6} /></svg>{nameA}</span>
        <span><svg width="12" height="12" aria-hidden="true"><Marker run="b" x={6} y={6} /></svg>{nameB}</span>
        <span><svg width="26" height="12" aria-hidden="true"><line className="cmp-legend-mean" x1="0" x2="26" y1="6" y2="6" /></svg>mean ± SE</span>
        <span><svg width="12" height="12" aria-hidden="true"><Marker run="a" x={6} y={6} hollow /></svg>not in statistics</span>
        <span><b aria-hidden="true">!</b>quality flags</span>
        <span>Each panel has its own scale ({unit}).</span>
      </figcaption>
    </figure>
  );
}

export interface TraceInput { run: 'a' | 'b'; trialId: string; index: number; samples: Sample[]; firstEventT?: number }

export function TracePlot({ traces, channel, evidence, method, nameA, nameB, selected, onSelect }: {
  traces: TraceInput[]; channel: string; evidence: 'measured' | 'rehearsal'; method: AlignMethod; nameA: string; nameB: string;
  selected?: Selection; onSelect: (s: Selection) => void;
}) {
  const H = 300;
  const TW = 960;
  const before = 0.5;
  const after = 5;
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
  }), [traces, channel, method]);
  const all = lines.flatMap((l) => l.segs.flat().map((p) => p[1]));
  const lo = Math.min(0, ...all);
  const hi = Math.max(...all, 1) * 1.05;
  const x = (t: number) => PAD.l + ((t + before) / (before + after)) * (TW - PAD.l - PAD.r);
  const y = (v: number) => PAD.t + (1 - (v - lo) / (hi - lo)) * (H - PAD.t - PAD.b);
  const unit = lines.find((l) => l.unit)?.unit ?? '';
  const ordered = [...lines].sort((p, q) => Number(isSel(selected, p)) - Number(isSel(selected, q)));
  const fallbacks = lines.filter((l) => l.fallback).length;

  return (
    <figure className="cmp-fig">
      <svg viewBox={`0 0 ${TW} ${H}`} className="cmp-svg" role="group" aria-label={`${evidence === 'rehearsal' ? 'Rehearsal' : 'Measured'} ${channel} traces aligned at the time origin; ${nameA} solid, ${nameB} dashed`}>
        {ticks(lo, hi, 4).map((t) => (
          <g key={t}>
            <line className="cmp-grid" x1={PAD.l} x2={TW - PAD.r} y1={y(t)} y2={y(t)} />
            <text className="cmp-tick" x={PAD.l - 8} y={y(t)} textAnchor="end" dominantBaseline="middle">{t}</text>
          </g>
        ))}
        {ticks(-before, after, 6).map((t) => (
          <text key={t} className="cmp-tick" x={x(t)} y={H - PAD.b + 18} textAnchor="middle">{t}</text>
        ))}
        <text className="cmp-axis-label" x={(TW + PAD.l) / 2} y={H - 6} textAnchor="middle">time from origin (s)</text>
        <text className="cmp-axis-label" transform={`translate(14 ${(H - PAD.b + PAD.t) / 2}) rotate(-90)`} textAnchor="middle">{channel} ({unit})</text>
        <line className="cmp-origin" x1={x(0)} x2={x(0)} y1={PAD.t} y2={H - PAD.b} />
        {ordered.map((l) => {
          const sel = isSel(selected, l);
          const d = l.segs.map((seg) => seg.map(([t, v], i) => `${i ? 'L' : 'M'}${x(t).toFixed(1)} ${y(v).toFixed(1)}`).join('')).join('');
          const label = `${l.run === 'a' ? nameA : nameB}, trial ${l.index}${l.fallback ? ', no event: aligned at first sample' : ''}`;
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
      <figcaption className="cmp-legend">
        <span><svg width="26" height="12" aria-hidden="true"><line className="cmp-trace__line cmp-trace--a-line" x1="0" x2="26" y1="6" y2="6" /></svg>{nameA} ({evidence})</span>
        <span><svg width="26" height="12" aria-hidden="true"><line className="cmp-trace__line cmp-trace--b-line" x1="0" x2="26" y1="6" y2="6" /></svg>{nameB} ({evidence})</span>
        <span>Gaps: invalid samples</span>
        {fallbacks > 0 && <span>{fallbacks} trial{fallbacks === 1 ? '' : 's'} without an event</span>}
      </figcaption>
    </figure>
  );
}
