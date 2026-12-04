// Turns samples into plot traces. Gaps stay gaps (a null breaks the line) and invalid samples become markers.
import type { Sample } from '@together/protocol';
import type { Trace } from './TracePlot';

export function sampleTraces(samples: Sample[], t0: number, label: string, color?: string): Trace[] {
  const x: number[] = [];
  const y: (number | null)[] = [];
  const bad: number[] = [];
  const dts: number[] = [];
  for (let i = 1; i < samples.length; i++) dts.push(samples[i]!.t - samples[i - 1]!.t);
  const typical = [...dts].sort((a, b) => a - b)[dts.length >> 1] ?? 0;
  let top = -Infinity;
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i]!;
    const rel = s.t - t0;
    const prev = samples[i - 1];
    if (prev && typical > 0 && (s.t - prev.t > 3 * typical || s.quality.includes('gap-before'))) { x.push((prev.t + s.t) / 2 - t0); y.push(null); }
    const ok = typeof s.value === 'number' && s.quality.every((q) => q === 'ok');
    x.push(rel);
    if (ok) { y.push(s.value as number); top = Math.max(top, s.value as number); } else { y.push(null); bad.push(x.length - 1); }
  }
  const out: Trace[] = [{ label, evidence: 'measured', x, y, color }];
  if (bad.length) {
    const marker = Number.isFinite(top) ? top : 0;
    const badSet = new Set(bad);
    out.push({ label: 'Invalid readings', evidence: 'invalid', x, y: x.map((_, i) => (badSet.has(i) ? marker : null)) });
  }
  return out;
}

/** Keep the x values strictly increasing (uPlot requirement) by dropping exact repeats. */
export function monotonic(t: Trace): Trace {
  const x: number[] = [];
  const y: (number | null)[] = [];
  for (let i = 0; i < t.x.length; i++) {
    if (x.length && t.x[i]! <= x.at(-1)!) { if (t.y[i] !== null) y[y.length - 1] = t.y[i]!; continue; }
    x.push(t.x[i]!); y.push(t.y[i]!);
  }
  return { ...t, x, y };
}
