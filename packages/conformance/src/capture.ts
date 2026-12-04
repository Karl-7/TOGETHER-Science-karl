import { ModuleDescriptor, Sample as SampleSchema, type ChannelCapability, type QualityFlag, type Sample } from '@together/protocol';
import { buildKeyMapping, createStats, LineSplitter, normalizeAtechPacket, parseLine } from '@together/runtime';
import { checkDescriptor } from './descriptor';
import { percentiles, quantile, rateFromTimes, round, summarize, verdictOf } from './stats';
import type { CaptureCounts, CaptureOptions, ChannelMeasurement, ConformanceCheck, ConformanceReport, PacketVariant } from './types';

const STATION = 'conformance';

interface Row {
  t: number;
  seq?: number;
  packet?: unknown;
  sample?: Sample;
}

interface Obs {
  t: number;
  sample: Sample;
  signature: string;
  deviceT?: number;
}

function measured(id: string, title: string, status: ConformanceCheck['status'], message: string, extra: Partial<ConformanceCheck> = {}): ConformanceCheck {
  return { id, title, status, evidence: 'measured-on-configuration', message, ...extra };
}

/** Field names of the wire payload beyond the always-present ones, e.g. "fast,unit" vs "source,unit". */
function signatureOf(packet: unknown): string {
  const payload = (packet as { payload?: Record<string, unknown> } | undefined)?.payload;
  if (!payload || typeof payload !== 'object') return 'sample';
  const key = typeof payload.key === 'string' ? payload.key : '?';
  const fields = Object.keys(payload).filter((k) => k !== 'event_type' && k !== 'key' && k !== 'value').sort();
  return `${key}[${fields.join(',')}]`;
}

function deviceTimeOf(packet: unknown): number | undefined {
  const payload = (packet as { payload?: Record<string, unknown> } | undefined)?.payload;
  const v = payload?.t_ms;
  return typeof v === 'number' && Number.isFinite(v) ? v / 1000 : undefined;
}

const pct = (x: number) => `${x > 0 && x < 0.01 ? round(x * 100, 2) : round(x * 100, 1)} %`;

function numericValues(s: Sample): number[] {
  const v = s.value;
  if (typeof v === 'number') return [v];
  if (Array.isArray(v)) return v.filter((x) => Number.isFinite(x));
  if (v && typeof v === 'object' && 'values' in v) return v.values.filter((x): x is number => x !== null);
  return [];
}

function measureChannel(ch: ChannelCapability, obs: Obs[], gapFactor: number): ChannelMeasurement {
  const times = obs.map((o) => o.t);
  const n = obs.length;
  const spanS = n > 1 ? times[n - 1]! - times[0]! : 0;
  const intervals: number[] = [];
  for (let i = 1; i < n; i++) intervals.push((times[i]! - times[i - 1]!) * 1000);
  const meanMs = intervals.length ? intervals.reduce((a, b) => a + b, 0) / intervals.length : 0;
  const thresholdMs = gapFactor * meanMs;
  const gapIntervals = meanMs > 0 ? intervals.filter((d) => d > thresholdMs) : [];
  const absDev = intervals.map((d) => Math.abs(d - meanMs)).sort((a, b) => a - b);
  const quality: Partial<Record<QualityFlag, number>> = {};
  let outOfRange = 0;
  for (const o of obs) {
    for (const q of o.sample.quality) quality[q] = (quality[q] ?? 0) + 1;
    if (o.sample.quality.includes('out-of-range')) outOfRange++;
  }
  // Value statistics exclude the "nothing in range" sentinel and invalid readings; they are counted above.
  const values = obs.filter((o) => !o.sample.quality.includes('invalid')).flatMap((o) => numericValues(o.sample));
  const vstats = percentiles(values);
  const range = ch.range;
  const bySig = new Map<string, number[]>();
  for (const o of obs) bySig.set(o.signature, [...(bySig.get(o.signature) ?? []), o.t]);
  const variants: PacketVariant[] = [...bySig].map(([signature, ts]) => {
    const span = ts.length > 1 ? ts[ts.length - 1]! - ts[0]! : 0;
    return { signature, n: ts.length, rateHz: span > 0 ? round((ts.length - 1) / span, 3) : null };
  }).sort((a, b) => b.n - a.n);
  const dev = obs.filter((o) => o.deviceT !== undefined).map((o) => o.deviceT!);
  let devRegressions = 0;
  for (let i = 1; i < dev.length; i++) if (dev[i]! < dev[i - 1]!) devRegressions++;
  const devRate = devRegressions === 0 ? rateFromTimes(dev) : null;
  const rate = rateFromTimes(times);

  return {
    channelId: ch.id,
    evidence: 'measured-on-configuration',
    samples: n,
    spanS: round(spanS, 4),
    ...(ch.rateHz !== undefined ? { declaredRateHz: ch.rateHz } : {}),
    rate: rate ? { ...rate, method: '(n-1)/span; 95 % interval from the standard error of the least-squares period (arrival time against sample index)' } : null,
    intervalMs: percentiles(intervals),
    jitterMs: intervals.length ? { stdev: percentiles(intervals)!.stdev, p95AbsDeviation: round(quantile(absDev, 0.95)) } : null,
    gaps: { rule: `interval > ${gapFactor} x observed mean period (${round(thresholdMs, 1)} ms)`, thresholdMs: round(thresholdMs, 3), count: gapIntervals.length, longestMs: round(gapIntervals.length ? Math.max(...gapIntervals) : 0) },
    timestampTies: intervals.filter((d) => d === 0).length,
    outOfRange: { count: outOfRange, share: n ? round(outOfRange / n, 4) : 0 },
    values: vstats
      ? {
          ...vstats,
          ...(range ? { declaredRange: range, declaredSpanUsed: round((vstats.max - vstats.min) / (range[1] - range[0]), 4) } : {}),
          outsideDeclared: range ? values.filter((v) => v < range[0] || v > range[1]).length : 0,
        }
      : null,
    quality,
    variants,
    ...(dev.length ? { deviceClock: { field: 't_ms' as const, samples: dev.length, regressions: devRegressions, rateHz: devRate?.hz ?? null } } : {}),
  };
}

function channelChecks(ch: ChannelCapability, m: ChannelMeasurement, tolerance: number): ConformanceCheck[] {
  const out: ConformanceCheck[] = [];
  const id = ch.id;
  // Rate against the declared rate.
  if (!m.rate) {
    out.push(measured(`capture.rate.${id}`, 'Rate', 'warn', `Only ${m.samples} sample${m.samples === 1 ? '' : 's'} with distinct times; no rate can be measured.`, { channelId: id }));
  } else {
    const r = m.rate;
    const txt = `${r.hz} Hz (95 % CI ${r.ci95[0]}-${r.ci95[1]})`;
    if (ch.rateHz === undefined) {
      out.push(measured(`capture.rate.${id}`, 'Rate', 'pass', `Measured ${txt}; the description declares no rate.`, { channelId: id }));
    } else {
      const d = ch.rateHz;
      const within = (d >= r.ci95[0] && d <= r.ci95[1]) || Math.abs(r.hz / d - 1) <= tolerance;
      if (within) out.push(measured(`capture.rate.${id}`, 'Rate', 'pass', `Measured ${txt} matches the declared ${d} Hz.`, { channelId: id }));
      else if (r.hz > d) out.push(measured(`capture.rate.${id}`, 'Rate', 'warn', `Measured ${txt}, above the declared ${d} Hz: the description understates this configuration.`, { channelId: id }));
      else {
        // A documented figure is a capability (often a driver maximum); a measured claim must be met.
        const claimed = ch.evidence === 'measured-on-configuration';
        out.push(measured(`capture.rate.${id}`, 'Rate', claimed ? 'fail' : 'warn', `Measured ${txt}, below the declared ${d} Hz (${ch.evidence}).${claimed ? ' The declared rate is not reproduced by this capture.' : ' This configuration does not reach the documented rate.'}`, { channelId: id }));
      }
    }
  }
  // Gaps in arrival.
  const g = m.gaps;
  out.push(measured(`capture.gaps.${id}`, 'Gaps', g.count ? 'warn' : 'pass', g.count ? `${g.count} gap${g.count === 1 ? '' : 's'} (${g.rule}); longest ${g.longestMs} ms.` : `No gaps (${g.rule}).`, { channelId: id }));
  // Out-of-range share.
  const oor = m.outOfRange;
  const oorStatus = oor.count === 0 ? 'pass' : oor.count === m.samples ? 'fail' : oor.share > 0.05 ? 'warn' : 'pass';
  out.push(measured(`capture.out-of-range.${id}`, 'Out of range', oorStatus, oor.count === m.samples ? 'Every sample is out of range: the capture holds no usable measurement.' : `${oor.count} of ${m.samples} samples out of range (${pct(oor.share)}).`, { channelId: id }));
  // Observed values against the declared range.
  if (m.values) {
    const v = m.values;
    const used = v.declaredSpanUsed !== undefined ? `; ${pct(v.declaredSpanUsed)} of the declared span exercised` : '';
    out.push(
      v.outsideDeclared
        ? measured(`capture.values.${id}`, 'Values vs declared range', 'warn', `${v.outsideDeclared} reading${v.outsideDeclared === 1 ? '' : 's'} outside the declared range [${v.declaredRange![0]}, ${v.declaredRange![1]}]; observed ${v.min}-${v.max} ${ch.quantity.unit}.`, { channelId: id })
        : measured(`capture.values.${id}`, 'Values vs declared range', 'pass', `Observed ${v.min}-${v.max} ${ch.quantity.unit} (median ${v.p50})${v.declaredRange ? `, inside [${v.declaredRange[0]}, ${v.declaredRange[1]}]` : ''}${used}.`, { channelId: id }),
    );
  }
  if (m.deviceClock) {
    const dc = m.deviceClock;
    out.push(measured(`capture.device-clock.${id}`, 'Device clock', dc.regressions ? 'fail' : 'pass', dc.regressions ? `Device t_ms went backwards ${dc.regressions} time${dc.regressions === 1 ? '' : 's'}.` : `Device t_ms monotonic over ${dc.samples} samples${dc.rateHz !== null ? `; device-clock rate ${dc.rateHz} Hz` : ''}.`, { channelId: id }));
  }
  return out;
}

/**
 * Replay a capture through the runtime normalizer and measure it against the module description.
 * Accepted lines: `{"host_t": s, "seq": n, "packet": {...}}` (recorded feed) or normalized Samples.
 */
export function checkCapture(descInput: ModuleDescriptor | unknown, ndjsonText: string, opts: CaptureOptions = {}): ConformanceReport {
  const descriptor = checkDescriptor(descInput);
  const parsedDesc = ModuleDescriptor.safeParse(descInput);
  const desc: ModuleDescriptor | undefined = parsedDesc.success ? parsedDesc.data : undefined;
  const sourceKind = opts.sourceKind ?? 'physical-recorded';
  const gapFactor = opts.gapFactor ?? 2.5;
  const tolerance = opts.rateTolerance ?? 0.1;
  const stats = createStats();
  const splitter = new LineSplitter();
  const lines = splitter.push(ndjsonText);
  const rest = splitter.flush();
  if (rest) lines.push(rest);

  // 1. Parse lines, drop exact duplicates (repeated sequence number, or a repeated identical line without one).
  const rows: Row[] = [];
  const seenSeq = new Set<number>();
  const seenLine = new Set<string>();
  let duplicates = 0;
  let untimed = 0;
  for (const line of lines) {
    const obj = parseLine(line, stats);
    if (!obj) continue;
    const seq = typeof obj.seq === 'number' ? obj.seq : undefined;
    const dupKey = seq !== undefined ? undefined : line.trim();
    if (seq !== undefined ? seenSeq.has(seq) : seenLine.has(dupKey!)) {
      duplicates++;
      continue;
    }
    if (seq !== undefined) seenSeq.add(seq);
    else seenLine.add(dupKey!);
    if (typeof obj.host_t === 'number' && 'packet' in obj) rows.push({ t: obj.host_t, packet: obj.packet, ...(seq !== undefined ? { seq } : {}) });
    else if ('channelId' in obj) {
      const r = SampleSchema.safeParse(obj);
      if (r.success) rows.push({ t: r.data.t, sample: r.data, ...(r.data.seq !== undefined ? { seq: r.data.seq } : {}) });
      else stats.malformed++;
    } else if (obj.type !== undefined) untimed++;
    else stats.malformed++;
  }

  // 2. Drop the feed's history block (all stamped at capture time), exactly as replay does.
  let backlogDropped = 0;
  if (opts.dropBacklog !== false && rows.length > 1 && rows[1]!.t === rows[0]!.t) {
    while (backlogDropped < rows.length && rows[backlogDropped]!.t === rows[0]!.t) backlogDropped++;
  }
  const timed = rows.slice(backlogDropped);

  // 3. Sequence and host-clock checks over the rows in file order.
  const seqs = timed.filter((r) => r.seq !== undefined).map((r) => r.seq!);
  let seqMissing = 0;
  let seqRegressions = 0;
  let maxSeq = Number.NEGATIVE_INFINITY;
  for (const s of seqs) {
    if (s < maxSeq) seqRegressions++;
    else {
      if (maxSeq !== Number.NEGATIVE_INFINITY && s > maxSeq + 1) seqMissing += s - maxSeq - 1;
      maxSeq = s;
    }
  }
  let clockRegressions = 0;
  let ties = 0;
  let lastT = Number.NEGATIVE_INFINITY;
  const ordered: Row[] = [];
  for (const r of timed) {
    if (r.t < lastT) {
      clockRegressions++;
      continue; // a regressed row cannot be placed in time; it is counted, not used
    }
    if (r.t === lastT) ties++;
    lastT = r.t;
    ordered.push(r);
  }

  // 4. Normalize with this module's description.
  const mapping = buildKeyMapping(desc ? [desc] : []);
  const declared = new Map((desc?.channels ?? []).map((c) => [c.id, c]));
  const byChannel = new Map<string, Obs[]>();
  let foreignSamples = 0;
  for (const r of ordered) {
    const samples = r.sample
      ? [r.sample]
      : normalizeAtechPacket(r.packet, { stationId: STATION, source: sourceKind, t: r.t, clockDomain: 'host-monotonic', mapping, stats, ...(r.seq !== undefined ? { seq: r.seq } : {}) });
    for (const s of samples) {
      if (!declared.has(s.channelId)) {
        foreignSamples++;
        continue;
      }
      const dt = r.packet !== undefined ? deviceTimeOf(r.packet) : undefined;
      const list = byChannel.get(s.channelId) ?? [];
      list.push({ t: r.t, sample: s, signature: r.packet !== undefined ? signatureOf(r.packet) : 'sample', ...(dt !== undefined ? { deviceT: dt } : {}) });
      byChannel.set(s.channelId, list);
    }
  }

  const channels: ChannelMeasurement[] = [];
  const notExercised: string[] = [];
  for (const ch of desc?.channels ?? []) {
    const obs = byChannel.get(ch.id);
    if (obs?.length) channels.push(measureChannel(ch, obs, gapFactor));
    else notExercised.push(ch.id);
  }

  const counts: CaptureCounts = {
    lines: stats.lines,
    overflowLines: splitter.overflow,
    malformed: stats.malformed,
    duplicates,
    untimed,
    ignored: stats.ignored,
    backlogDropped,
    unknownKeys: { ...stats.unknownKeys },
    foreignSamples,
    sequence: { present: seqs.length, first: seqs.length ? seqs[0]! : null, last: seqs.length ? maxSeq : null, missing: seqMissing, regressions: seqRegressions },
    clock: { domain: ordered.some((r) => r.sample) ? (ordered.find((r) => r.sample)!.sample!.clockDomain) : ordered.length ? 'host-monotonic' : 'none', regressions: clockRegressions, ties, timedRows: timed.length },
  };

  // 5. Verdicts.
  const checks: ConformanceCheck[] = [...descriptor.checks];
  const bad = counts.malformed + counts.overflowLines;
  const badShare = counts.lines ? bad / (counts.lines + counts.overflowLines) : 0;
  checks.push(measured('capture.parse', 'Parse', bad === 0 ? 'pass' : badShare <= 0.01 ? 'warn' : 'fail', bad === 0 ? `${counts.lines} lines, none malformed.` : `${counts.malformed} malformed and ${counts.overflowLines} over-long of ${counts.lines + counts.overflowLines} lines (${pct(badShare)}).`));
  checks.push(measured('capture.duplicates', 'Duplicates', duplicates ? 'warn' : 'pass', duplicates ? `${duplicates} duplicate line${duplicates === 1 ? '' : 's'} (repeated sequence number or identical line), excluded from measurement.` : 'No duplicate lines.'));
  const unknownTotal = Object.values(counts.unknownKeys).reduce((a, b) => a + b, 0);
  checks.push(measured('capture.unknown-keys', 'Unknown keys', unknownTotal ? 'warn' : 'pass', unknownTotal ? `${unknownTotal} packet${unknownTotal === 1 ? '' : 's'} with keys no known module declares: ${Object.entries(counts.unknownKeys).map(([k, v]) => `${k} x${v}`).join(', ')}.` : 'Every sensor key resolved to a declared channel.'));
  if (!seqs.length) checks.push({ id: 'capture.sequence', title: 'Sequence', status: 'warn', evidence: 'unknown', message: 'No sequence numbers: lost lines cannot be detected.' });
  else checks.push(measured('capture.sequence', 'Sequence', seqRegressions ? 'fail' : seqMissing ? 'warn' : 'pass', seqRegressions ? `Sequence went backwards ${seqRegressions} time${seqRegressions === 1 ? '' : 's'}; ${seqMissing} missing.` : seqMissing ? `${seqMissing} line${seqMissing === 1 ? '' : 's'} lost before recording (sequence ${counts.sequence.first}-${counts.sequence.last}).` : `Sequence ${counts.sequence.first}-${counts.sequence.last} contiguous: nothing lost.`));
  const tieShare = ordered.length > 1 ? ties / (ordered.length - 1) : 0;
  checks.push(
    measured('capture.clock', 'Monotonic clock', clockRegressions ? 'fail' : tieShare > 0.25 ? 'warn' : 'pass',
      clockRegressions
        ? `Host clock went backwards ${clockRegressions} time${clockRegressions === 1 ? '' : 's'}; those rows were excluded.`
        : `Host clock monotonic over ${ordered.length} rows; ${ties} share a timestamp with the previous row (${pct(tieShare)})${tieShare > 0.25 ? ': delivery is batched, so host times describe the recording path, not when each reading was taken' : ''}.`,
      { details: { ties, tieShare: round(tieShare, 4) } }),
  );
  if (backlogDropped) checks.push(measured('capture.backlog', 'History block', 'warn', `${backlogDropped} leading rows share the first timestamp (the feed's history buffer, stamped at capture time) and were excluded from timing.`));
  const moduleSamples = channels.reduce((a, c) => a + c.samples, 0);
  if (!moduleSamples) checks.push(measured('capture.samples', 'Samples', 'fail', `No samples for ${desc?.id ?? 'this module'} in the capture.`));
  for (const ch of desc?.channels ?? []) {
    const m = channels.find((c) => c.channelId === ch.id);
    if (m) checks.push(...channelChecks(ch, m, tolerance));
    else checks.push({ id: `capture.exercised.${ch.id}`, title: 'Exercised', status: 'warn', evidence: 'unknown', channelId: ch.id, message: 'Not present in this capture: nothing about this channel was measured.' });
  }

  const durationS = ordered.length > 1 ? round(ordered[ordered.length - 1]!.t - ordered[0]!.t, 4) : 0;
  const notes: string[] = [
    `Evidence level measured-on-configuration applies only to the capture checks of channels present in the capture (${channels.map((c) => c.channelId).join(', ') || 'none'}), and only for the configuration that produced it.`,
    'Times are host receive times (host-monotonic); rate, jitter and gaps describe the path from board to recorder, not the sensor alone.',
  ];
  if (sourceKind === 'synthetic-fixture') notes.unshift('Synthetic fixture: these numbers come from generated data, not an instrument.');

  return {
    kind: 'together.conformance/0.1',
    moduleId: desc?.id ?? descriptor.moduleId ?? 'unknown',
    moduleName: desc?.name ?? '',
    ...(opts.generatedAt ? { generatedAt: opts.generatedAt } : {}),
    capture: {
      label: opts.label ?? (sourceKind === 'synthetic-fixture' ? 'Synthetic fixture' : 'Recorded capture'),
      origin: opts.origin ?? 'not stated',
      ...(opts.file ? { file: opts.file } : {}),
      sourceKind,
      durationS,
      ...(opts.configuration ? { configuration: opts.configuration } : {}),
    },
    counts,
    channels,
    notExercised,
    descriptor,
    checks,
    summary: summarize(checks),
    verdict: verdictOf(checks),
    notes,
  };
}
