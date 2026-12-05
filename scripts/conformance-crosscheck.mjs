// Independent timing and value check of a recorded capture, written without the conformance package so
// the two can be compared. Plain Node, no dependencies.
// Usage:
//   node scripts/conformance-crosscheck.mjs <capture.ndjson> [more.ndjson ...] [--out <report.json>]
// For each packet variant (the set of payload keys, e.g. "source" vs "fast") it reports: row count,
// leading history block, timestamp ties, sequence gaps, exact duplicate lines, the out-of-range
// sentinel 32767, runs of identical values, interval statistics, and the rate with a 95 % interval
// from the least-squares slope of arrival time against sample index.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve, relative } from 'node:path';

const SENTINEL = 32767;
const args = process.argv.slice(2);
const outIdx = args.indexOf('--out');
const out = outIdx >= 0 ? args[outIdx + 1] : undefined;
const files = args.filter((a, i) => !a.startsWith('--') && (outIdx < 0 || i !== outIdx + 1));
if (!files.length) {
  console.error('Usage: node scripts/conformance-crosscheck.mjs <capture.ndjson> [...] [--out report.json]');
  process.exit(2);
}

const round = (x, d = 4) => (Number.isFinite(x) ? Math.round(x * 10 ** d) / 10 ** d : null);
const quantile = (sorted, q) => {
  if (!sorted.length) return null;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
};
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const sd = (xs) => {
  if (xs.length < 2) return null;
  const m = mean(xs);
  return Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / (xs.length - 1));
};

/** Two-sided 95 % Student t quantile (Cornish-Fisher expansion around z = 1.959964). */
function t95(df) {
  const z = 1.959964;
  return z + (z ** 3 + z) / (4 * df) + (5 * z ** 5 + 16 * z ** 3 + 3 * z) / (96 * df ** 2) + (3 * z ** 7 + 19 * z ** 5 + 17 * z ** 3 - 15 * z) / (384 * df ** 3);
}

/** Least-squares period: slope of t against index, its standard error, and the rate interval. */
function ratePeriod(t) {
  const n = t.length;
  if (n < 3) return null;
  const idx = t.map((_, i) => i);
  const mi = mean(idx);
  const mt = mean(t);
  let sxx = 0;
  let sxy = 0;
  for (let i = 0; i < n; i++) { sxx += (idx[i] - mi) ** 2; sxy += (idx[i] - mi) * (t[i] - mt); }
  const slope = sxy / sxx;
  let sse = 0;
  for (let i = 0; i < n; i++) sse += (t[i] - (mt + slope * (idx[i] - mi))) ** 2;
  const se = Math.sqrt(sse / (n - 2) / sxx);
  const k = t95(n - 2);
  return {
    periodMs: round(slope * 1000, 3),
    periodSeMs: round(se * 1000, 3),
    rateHz: round(1 / slope),
    rateCi95Hz: [round(1 / (slope + k * se)), round(1 / (slope - k * se))],
    spanRateHz: round((n - 1) / (t[n - 1] - t[0])),
    method: 'least-squares slope of arrival time against sample index; 95 % interval from its standard error with a Student t quantile (n-2 df); spanRateHz = (n-1)/span',
  };
}

function analyse(file) {
  const text = readFileSync(file, 'utf8');
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  const seen = new Map();
  let exactDuplicates = 0;
  const rows = [];
  let malformed = 0;
  for (const line of lines) {
    if (seen.has(line)) exactDuplicates++;
    seen.set(line, true);
    try { rows.push(JSON.parse(line)); } catch { malformed++; }
  }
  // Leading history block: rows that share the very first timestamp.
  let history = 0;
  while (history < rows.length && rows[history].host_t === rows[0].host_t) history++;
  if (history === 1) history = 0;
  const seqs = rows.map((r) => r.seq).filter((s) => Number.isInteger(s));
  let seqGaps = 0;
  let seqMissing = 0;
  let seqRepeats = 0;
  for (let i = 1; i < seqs.length; i++) {
    const d = seqs[i] - seqs[i - 1];
    if (d > 1) { seqGaps++; seqMissing += d - 1; }
    if (d <= 0) seqRepeats++;
  }
  const variants = new Map();
  for (const [i, r] of rows.entries()) {
    const p = r.packet?.payload ?? {};
    const sig = `${p.key}[${Object.keys(p).filter((k) => !['event_type', 'key', 'value'].includes(k)).sort().join(',')}]`;
    if (!variants.has(sig)) variants.set(sig, []);
    variants.get(sig).push({ i, t: r.host_t, v: p.value, inHistory: i < history });
  }
  const report = {
    file: relative(process.cwd(), resolve(file)).split('\\').join('/'),
    lines: lines.length,
    malformed,
    exactDuplicateLines: exactDuplicates,
    historyBlock: { rows: history, sharedTimestamp: history ? rows[0].host_t : null, note: 'leading rows stamped with one host time; excluded from timing' },
    sequence: { first: seqs[0] ?? null, last: seqs.at(-1) ?? null, gaps: seqGaps, missing: seqMissing, repeatsOrRegressions: seqRepeats },
    variants: {},
  };
  for (const [sig, all] of variants) {
    const timed = all.filter((s) => !s.inHistory);
    const t = timed.map((s) => s.t);
    const iv = t.slice(1).map((x, k) => (x - t[k]) * 1000);
    const ivSorted = [...iv].sort((a, b) => a - b);
    const ties = iv.filter((d) => d === 0).length;
    const medianIv = quantile(ivSorted, 0.5);
    const values = all.map((s) => s.v);
    const valid = timed.map((s) => s.v).filter((v) => v !== SENTINEL);
    const validSorted = [...valid].sort((a, b) => a - b);
    let longestRun = 0;
    let run = 0;
    for (let k = 0; k < values.length; k++) { run = k && values[k] === values[k - 1] ? run + 1 : 1; longestRun = Math.max(longestRun, run); }
    report.variants[sig] = {
      rows: all.length,
      historyRows: all.length - timed.length,
      timedRows: timed.length,
      spanS: t.length > 1 ? round(t.at(-1) - t[0], 4) : 0,
      rate: ratePeriod(t),
      intervalMs: iv.length ? {
        min: round(ivSorted[0], 1), p5: round(quantile(ivSorted, 0.05), 1), p50: round(medianIv, 1),
        p95: round(quantile(ivSorted, 0.95), 1), max: round(ivSorted.at(-1), 1), mean: round(mean(iv), 2), sd: round(sd(iv), 2),
      } : null,
      timestampTies: ties,
      gaps: medianIv ? { rule: 'interval > 1.5 x median interval', thresholdMs: round(1.5 * medianIv, 1), count: iv.filter((d) => d > 1.5 * medianIv).length } : null,
      shortIntervals: medianIv ? { rule: '0 < interval < 0.6 x median interval', count: iv.filter((d) => d > 0 && d < 0.6 * medianIv).length } : null,
      sentinel32767: { all: values.filter((v) => v === SENTINEL).length, timed: timed.filter((s) => s.v === SENTINEL).length },
      timedValuesMm: valid.length ? { n: valid.length, min: validSorted[0], median: quantile(validSorted, 0.5), max: validSorted.at(-1), mean: round(mean(valid), 3), sd: round(sd(valid), 3) } : null,
      longestRunOfIdenticalValues: longestRun,
    };
  }
  return report;
}

const reports = files.map(analyse);
const json = JSON.stringify({ kind: 'together.capture-crosscheck/0.1', tool: 'scripts/conformance-crosscheck.mjs', reports }, null, 2) + '\n';
if (out) {
  mkdirSync(dirname(resolve(out)), { recursive: true });
  writeFileSync(out, json, 'utf8');
  console.log(`Saved ${out}`);
} else {
  process.stdout.write(json);
}
