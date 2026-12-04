import { CompileReport, ExperimentManifest, type AnalysisNode, type Sample } from '@together/protocol';

export function manifest(analysis: Partial<AnalysisNode>[] = [], extra: Record<string, unknown> = {}): ExperimentManifest {
  return ExperimentManifest.parse({
    schema: 'together.experiment/0.1',
    id: 'mechanics.test-swing',
    version: '1.0.0',
    title: 'Test swing',
    summary: 'A test experiment.',
    family: 'mechanics',
    learning: { question: 'How long is one swing?', objective: 'Measure a period.', mode: 'guided' },
    apparatus: { objects: ['bob'], requires: [{ id: 'distance', accepts: ['tof.min_distance'], why: 'track the bob' }], setup: [] },
    variables: [
      { id: 'distance', label: 'Distance', quantity: 'length', unit: 'mm', role: 'observed', source: { kind: 'channel', capability: 'tof.min_distance' } },
      { id: 'length', label: 'Length', quantity: 'length', unit: 'm', role: 'independent', source: { kind: 'condition' } },
    ],
    acquisition: { trials: { conditions: [{ variable: 'length' }] }, durationS: 10 },
    analysis: analysis.map((n) => ({ params: {}, ...n })),
    visualization: { scene: 'pendulum' },
    learner: {},
    safety: { scope: 'classroom', supervision: 'teacher-present' },
    provenance: { authors: ['test'], license: 'CC-BY-4.0' },
    status: { validation: 'compiled' },
    ...extra,
  });
}

export function report(plan: string[] = []): CompileReport {
  return CompileReport.parse({
    manifestHash: 'sha256:test', readiness: 'ready', diagnostics: [], traces: [],
    resolvedChannels: { 'tof.min_distance': 'tof.min_distance' }, plan,
    compiledAt: '2026-12-04T00:00:00Z', compilerVersion: '0.1.0',
  });
}

export function sample(t: number, value: number, over: Partial<Sample> = {}): Sample {
  return { stationId: 's1', channelId: 'tof.min_distance', t, clockDomain: 'host-monotonic', value, unit: 'mm', source: 'physical-live', quality: ['ok'], ...over };
}
