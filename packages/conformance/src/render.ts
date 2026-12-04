import type { CoverageImpact } from './coverage';
import type { ConformanceCheck, ConformanceReport } from './types';

const MARK: Record<ConformanceCheck['status'], string> = { pass: 'PASS', warn: 'WARN', fail: 'FAIL' };

function line(c: ConformanceCheck): string {
  const title = c.channelId && c.id.startsWith('descriptor.') ? `${c.title} ${c.channelId}` : c.title;
  return `  ${MARK[c.status]}  ${title.padEnd(32)} ${c.message}`;
}

/** Plain-text report for the terminal. */
export function renderReport(r: ConformanceReport, impact?: CoverageImpact[]): string {
  const out: string[] = [];
  out.push(`Conformance: ${r.moduleName || r.moduleId} (${r.moduleId})`);
  out.push(`Capture:     ${r.capture.label}${r.capture.file ? ` - ${r.capture.file}` : ''}`);
  out.push(`Origin:      ${r.capture.origin}`);
  out.push(`Source:      ${r.capture.sourceKind}, ${r.capture.durationS} s replayed, clock ${r.counts.clock.domain}`);
  out.push(`Verdict:     ${MARK[r.verdict]} (${r.summary.pass} pass, ${r.summary.warn} warn, ${r.summary.fail} fail)`);
  out.push('');
  out.push('Description (static):');
  for (const c of r.descriptor.checks) out.push(line(c));
  out.push('');
  out.push('Capture (measured on this configuration unless marked unknown):');
  for (const c of r.checks.filter((x) => x.id.startsWith('capture.') && !x.channelId)) out.push(line(c) + (c.evidence === 'unknown' ? '  [unknown]' : ''));
  for (const m of r.channels) {
    out.push('');
    out.push(`  Channel ${m.channelId}: ${m.samples} samples over ${m.spanS} s`);
    if (m.rate) out.push(`    rate        ${m.rate.hz} Hz, 95 % CI ${m.rate.ci95[0]}-${m.rate.ci95[1]}${m.declaredRateHz !== undefined ? ` (declared ${m.declaredRateHz} Hz)` : ''}`);
    if (m.intervalMs) out.push(`    interval    p5 ${m.intervalMs.p5} / p50 ${m.intervalMs.p50} / p95 ${m.intervalMs.p95} / p99 ${m.intervalMs.p99} / max ${m.intervalMs.max} ms; jitter sd ${m.jitterMs?.stdev} ms`);
    out.push(`    gaps        ${m.gaps.count}, longest ${m.gaps.longestMs} ms (${m.gaps.rule}); ${m.timestampTies} shared timestamps`);
    out.push(`    out of range ${m.outOfRange.count} (${Math.round(m.outOfRange.share * 1000) / 10} %)`);
    if (m.values) out.push(`    values      ${m.values.min}..${m.values.max}, median ${m.values.p50}${m.values.declaredRange ? ` (declared ${m.values.declaredRange[0]}..${m.values.declaredRange[1]})` : ''}`);
    if (m.variants.length > 1) out.push(`    streams     ${m.variants.map((v) => `${v.signature} n=${v.n}${v.rateHz !== null ? ` ${v.rateHz} Hz` : ''}`).join('; ')}`);
    for (const c of r.checks.filter((x) => x.channelId === m.channelId && x.id.startsWith('capture.'))) out.push('  ' + line(c));
  }
  for (const id of r.notExercised) out.push(`\n  Channel ${id}: not in this capture (evidence unknown)`);
  if (impact?.length) {
    for (const im of impact) {
      out.push('');
      out.push(`Coverage impact (${im.rates} rates): adding ${im.moduleId} to an empty kit`);
      out.push(`  unlocks ${im.unlocked.length}: ${im.unlocked.map((u) => `${u.experimentId} (${u.after})`).join(', ') || 'none'}`);
      if (im.stillBlocked.length) out.push(`  still blocked ${im.stillBlocked.length}:`);
      for (const u of im.stillBlocked) out.push(`    ${u.experimentId} (${u.after})${u.reason ? `: ${u.reason}` : ''}`);
    }
  }
  out.push('');
  for (const n of r.notes) out.push(`Note: ${n}`);
  return out.join('\n');
}
