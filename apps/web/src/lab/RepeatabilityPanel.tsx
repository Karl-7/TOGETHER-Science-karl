// Repeatability lesson: bias (mean reading minus ruler distance) and repeatability (standard deviation) at
// each ruler distance, side by side so the difference between "consistently off" and "scattered" is visible.
// Median and MAD stay available as a robust cross-check. Honest gaps are stated in words.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Disclosure } from '../design';
import { useLocale } from '../i18n';
import { useLabT } from './parts';
import type { RepeatSummary } from './repeatability';

export function RepeatabilityPanel({ summary, unit }: { summary: RepeatSummary; unit: string }) {
  const t = useLabT();
  const { formatNumber } = useLocale();
  const f = (v: number | null, d = 1) => (v === null ? '–' : formatNumber(v, { maximumFractionDigits: d }));
  const signed = (v: number | null) => (v === null ? '–' : `${v > 0 ? '+' : v < 0 ? '−' : ''}${formatNumber(Math.abs(v), { maximumFractionDigits: 1 })}`);
  const groups = summary.groups.filter((g) => g.reading !== null);
  const rates = summary.trials.flatMap((tr) => (tr.rateHz ? [tr.rateHz] : []));
  const meanRate = rates.length ? rates.reduce((a, b) => a + b, 0) / rates.length : null;
  const meanN = summary.trials.length ? summary.trials.reduce((a, tr) => a + tr.n, 0) / summary.trials.length : 0;

  return (
    <section className="lab-rep" aria-labelledby="lab-rep-h">
      <h2 id="lab-rep-h" className="lab-section-h">{t('rep.title')}</h2>
      {groups.length > 0 && <BiasChart summary={summary} unit={unit} />}
      {summary.groups.length > 0 && (
        <div className="lab-table-wrap" tabIndex={0} role="region" aria-label={t('rep.title')}>
          <table className="lab-table">
            <thead>
              <tr>
                <th scope="col">{t('rep.ref')} ({unit})</th>
                <th scope="col">{t('rep.trials')}</th>
                <th scope="col">{t('rep.readings')}</th>
                <th scope="col">{t('rep.reading')} ({unit})</th>
                <th scope="col">{t('rep.bias')} ({unit})</th>
                <th scope="col">{t('rep.spread')} ({unit})</th>
                <th scope="col">{t('rep.between')} ({unit})</th>
              </tr>
            </thead>
            <tbody>
              {summary.groups.map((g) => (
                <tr key={g.reference}>
                  <th scope="row">{f(g.reference, 0)}</th>
                  <td>{g.trials.length}</td>
                  <td>{g.readings}{g.invalid ? <span className="lab-muted"> (+{g.invalid} invalid)</span> : null}</td>
                  <td>{f(g.reading)}</td>
                  <td>{signed(g.bias)}</td>
                  <td>{f(g.repeatability)}</td>
                  <td>{f(g.betweenTrials)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {groups.length > 0 && (
        <Disclosure summary={t('rep.robust')} className="lab-rep-robust">
          <div className="lab-table-wrap" tabIndex={0} role="region" aria-label={t('rep.robust')}>
            <table className="lab-table">
              <thead>
                <tr>
                  <th scope="col">{t('rep.ref')} ({unit})</th>
                  <th scope="col">{t('rep.median')} ({unit})</th>
                  <th scope="col">{t('rep.medianBias')} ({unit})</th>
                  <th scope="col">{t('rep.mad')} ({unit})</th>
                </tr>
              </thead>
              <tbody>
                {groups.map((g) => (
                  <tr key={g.reference}>
                    <th scope="row">{f(g.reference, 0)}</th>
                    <td>{f(g.medianReading)}</td>
                    <td>{signed(g.medianReading === null ? null : g.medianReading - g.reference)}</td>
                    <td>{f(g.mad)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Disclosure>
      )}
      {summary.fit && (
        <p className="lab-fit">
          {t('rep.fit', {
            slope: formatNumber(summary.fit.slope, { maximumFractionDigits: 3 }),
            sign: summary.fit.intercept < 0 ? '−' : '+',
            intercept: formatNumber(Math.abs(summary.fit.intercept), { maximumFractionDigits: 1 }),
            n: summary.fit.n,
          })}
        </p>
      )}
      {meanRate !== null && <p className="lab-muted lab-small">{t('rep.rate', { rate: formatNumber(meanRate, { maximumFractionDigits: 1 }), n: Math.round(meanN) })}</p>}
      {summary.trials.filter((tr) => tr.issue).map((tr) => (
        <p key={tr.id} className="lab-gap">{t('result.trial', { n: tr.index })}: {tr.issue}</p>
      ))}
      {summary.gaps.length > 0 && <ul className="lab-gaps">{summary.gaps.map((g) => <li key={g}>{g}</li>)}</ul>}
    </section>
  );
}

/** Error at each distance (points) with the spread of repeated readings (bars), around a zero-error line. */
function BiasChart({ summary, unit }: { summary: RepeatSummary; unit: string }) {
  const t = useLabT();
  const { formatNumber } = useLocale();
  const host = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(560);
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(260, Math.floor(e!.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const groups = summary.groups.filter((g) => g.bias !== null);
  const h = 220;
  const pad = { l: 52, r: 16, t: 14, b: 40 };
  const geo = useMemo(() => {
    const xs = groups.map((g) => g.reference);
    const lo = Math.min(...groups.map((g) => g.bias! - (g.repeatability ?? 0)), 0);
    const hi = Math.max(...groups.map((g) => g.bias! + (g.repeatability ?? 0)), 0);
    const span = Math.max(hi - lo, 4);
    const yMin = lo - span * 0.15, yMax = hi + span * 0.15;
    const xMin = 0, xMax = Math.max(...xs) * 1.1 || 1;
    const X = (v: number) => pad.l + ((v - xMin) / (xMax - xMin)) * (w - pad.l - pad.r);
    const Y = (v: number) => pad.t + (1 - (v - yMin) / (yMax - yMin)) * (h - pad.t - pad.b);
    return { X, Y, yTicks: ticks(yMin, yMax, 4), xTicks: ticks(xMin, xMax, Math.min(6, Math.max(2, Math.floor(w / 90)))) };
  }, [groups, w]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <figure className="lab-repchart">
      <figcaption className="sr-only">{t('rep.chart')}</figcaption>
      <ul className="lab-legend" aria-label={t('legend')}>
        <li><svg width="22" height="12" aria-hidden="true"><circle cx="11" cy="6" r="4.5" className="lab-rep-dot" /></svg><span>{t('rep.legendBias')}</span> <span className="lab-legend-class">{t('rep.legendPointsClass')}</span></li>
        <li><svg width="22" height="12" aria-hidden="true"><path d="M11 1 V11 M7 1 H15 M7 11 H15" className="lab-rep-bar" /></svg><span>{t('rep.legendSpread')}</span> <span className="lab-legend-class">{t('rep.legendBarsClass')}</span></li>
        <li><svg width="22" height="12" aria-hidden="true"><line x1="1" y1="6" x2="21" y2="6" className="lab-rep-zero" /></svg><span>{t('rep.zero')}</span></li>
      </ul>
      <div ref={host} className="lab-repchart-host">
        <svg width={w} height={h} role="img" aria-label={t('rep.chart')}>
          {geo.yTicks.map((v) => (
            <g key={`y${v}`}>
              <line x1={pad.l} x2={w - pad.r} y1={geo.Y(v)} y2={geo.Y(v)} className="lab-rep-grid" />
              <text x={pad.l - 8} y={geo.Y(v)} dy="0.32em" textAnchor="end" className="lab-rep-tick">{formatNumber(v)}</text>
            </g>
          ))}
          {geo.xTicks.map((v) => (
            <text key={`x${v}`} x={geo.X(v)} y={h - pad.b + 18} textAnchor="middle" className="lab-rep-tick">{formatNumber(v)}</text>
          ))}
          <line x1={pad.l} x2={w - pad.r} y1={geo.Y(0)} y2={geo.Y(0)} className="lab-rep-zero" />
          <text x={w / 2} y={h - 4} textAnchor="middle" className="lab-rep-axis">{t('rep.ref')} ({unit})</text>
          <text transform={`translate(12 ${(h - pad.b + pad.t) / 2}) rotate(-90)`} textAnchor="middle" className="lab-rep-axis">{t('rep.bias')} ({unit})</text>
          {groups.map((g) => {
            const x = geo.X(g.reference);
            const s = g.repeatability ?? 0;
            return (
              <g key={g.reference} className="lab-rep-mark">
                <title>{`${t('rep.ref')} ${g.reference} ${unit}: ${t('rep.bias').toLowerCase()} ${formatNumber(g.bias!, { maximumFractionDigits: 1 })} ${unit}, ${t('rep.spread')} ${g.repeatability === null ? '–' : formatNumber(g.repeatability, { maximumFractionDigits: 1 })} ${unit}, n = ${g.readings}`}</title>
                {g.repeatability !== null && (
                  <path d={`M${x} ${geo.Y(g.bias! + s)} V${geo.Y(g.bias! - s)} M${x - 6} ${geo.Y(g.bias! + s)} H${x + 6} M${x - 6} ${geo.Y(g.bias! - s)} H${x + 6}`} className="lab-rep-bar" />
                )}
                <circle cx={x} cy={geo.Y(g.bias!)} r={5} className="lab-rep-dot" />
                <rect x={x - 16} y={pad.t} width={32} height={h - pad.t - pad.b} fill="transparent" />
              </g>
            );
          })}
        </svg>
      </div>
    </figure>
  );
}

function ticks(lo: number, hi: number, n: number): number[] {
  const step0 = (hi - lo) / Math.max(1, n);
  const mag = 10 ** Math.floor(Math.log10(step0));
  const step = [1, 2, 5, 10].map((k) => k * mag).find((s) => s >= step0) ?? step0;
  const out: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(Math.round(v / step) * step + 0);
  return out;
}
