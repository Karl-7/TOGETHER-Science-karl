import type { EvidenceLevel, QualityFlag, Sample, SourceKind } from '@together/protocol';

export type CheckStatus = 'pass' | 'warn' | 'fail';

/** One verdict. `evidence` says how the verdict was reached: a static reading of the description
 * (`documented`), a measurement on the capture's configuration, or nothing to go on (`unknown`). */
export interface ConformanceCheck {
  id: string;
  title: string;
  status: CheckStatus;
  evidence: EvidenceLevel;
  message: string;
  channelId?: string;
  details?: Record<string, unknown>;
}

export interface DescriptorReport {
  moduleId: string | undefined;
  schemaValid: boolean;
  checks: ConformanceCheck[];
  verdict: CheckStatus;
}

export interface Percentiles {
  n: number;
  min: number;
  p1: number;
  p5: number;
  p25: number;
  p50: number;
  p75: number;
  p95: number;
  p99: number;
  max: number;
  mean: number;
  stdev: number;
}

export interface RateEstimate {
  /** (n - 1) / span. */
  hz: number;
  /** 95 % interval from a least-squares fit of arrival time against sample index. */
  ci95: [number, number];
  method: string;
}

/** A stream within a channel, told apart by the packet's field names (e.g. a fast user loop beside the stock event). */
export interface PacketVariant {
  signature: string;
  n: number;
  rateHz: number | null;
}

export interface ChannelMeasurement {
  channelId: string;
  evidence: 'measured-on-configuration';
  samples: number;
  spanS: number;
  declaredRateHz?: number;
  rate: RateEstimate | null;
  intervalMs: Percentiles | null;
  jitterMs: { stdev: number; p95AbsDeviation: number } | null;
  gaps: { rule: string; thresholdMs: number; count: number; longestMs: number };
  timestampTies: number;
  outOfRange: { count: number; share: number };
  values: (Percentiles & { declaredRange?: [number, number]; outsideDeclared: number; declaredSpanUsed?: number }) | null;
  quality: Partial<Record<QualityFlag, number>>;
  variants: PacketVariant[];
  deviceClock?: { field: 't_ms'; samples: number; regressions: number; rateHz: number | null };
}

export interface CaptureOptions {
  /** Human label, e.g. "Development board, tester firmware, static target". */
  label?: string;
  /** Where the capture came from; printed and saved verbatim. */
  origin?: string;
  file?: string;
  /** `synthetic-fixture` for generated captures; recorded hardware is `physical-recorded` (default). */
  sourceKind?: Extract<SourceKind, 'physical-recorded' | 'synthetic-fixture'>;
  /** Drop the leading block of rows that share the first timestamp (feed history), as replay does. Default true. */
  dropBacklog?: boolean;
  /** Gap rule: an interval longer than this many observed mean periods. Default 2.5. */
  gapFactor?: number;
  /** Relative tolerance between a declared and a measured rate. Default 0.10. */
  rateTolerance?: number;
  configuration?: Record<string, unknown>;
  generatedAt?: string;
}

export interface CaptureCounts {
  lines: number;
  overflowLines: number;
  malformed: number;
  duplicates: number;
  untimed: number;
  ignored: number;
  backlogDropped: number;
  unknownKeys: Record<string, number>;
  /** Samples for channels this module does not declare (another module on the same board). */
  foreignSamples: number;
  sequence: { present: number; first: number | null; last: number | null; missing: number; regressions: number };
  clock: { domain: Sample['clockDomain'] | 'none'; regressions: number; ties: number; timedRows: number };
}

export interface ConformanceReport {
  kind: 'together.conformance/0.1';
  moduleId: string;
  moduleName: string;
  generatedAt?: string;
  capture: {
    label: string;
    origin: string;
    file?: string;
    sourceKind: 'physical-recorded' | 'synthetic-fixture';
    durationS: number;
    configuration?: Record<string, unknown>;
  };
  counts: CaptureCounts;
  channels: ChannelMeasurement[];
  /** Declared channels the capture never exercised: nothing about them was measured. */
  notExercised: string[];
  descriptor: DescriptorReport;
  checks: ConformanceCheck[];
  summary: Record<CheckStatus, number>;
  verdict: CheckStatus;
  notes: string[];
}
