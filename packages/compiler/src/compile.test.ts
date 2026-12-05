import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { CompileReport } from '@together/protocol';
import { compile } from './compile';
import { traceVariable } from './index';
import { parseManifest } from './parse';
import { AIR_TEMP, MIC_LEVEL, MIN_DISTANCE, REGISTRY, ZONES, manifest, station } from './testkit';

const codes = (r: CompileReport, severity?: string) => r.diagnostics.filter((d) => !severity || d.severity === severity).map((d) => d.code);
const find = (r: CompileReport, code: string) => r.diagnostics.find((d) => d.code === code);

describe('compile: a sound experiment', () => {
  it('is ready on the bench station, with a plan and traces', () => {
    const r = compile(manifest(), { station: station(), registry: REGISTRY });
    expect(codes(r, 'error')).toEqual([]);
    expect(r.readiness).toBe('ready');
    expect(r.resolvedChannels).toEqual({ range: 'tof.min_distance' });
    expect(r.plan).toEqual(['smooth', 'velocity']);
    expect(r.traces).toEqual([
      { variable: 'distance', roots: ['channel:tof.min_distance'], conditionalOn: [] },
      { variable: 'speed', roots: ['channel:tof.min_distance'], conditionalOn: [] },
    ]);
    expect(r.manifestHash).toMatch(/^[0-9a-f]{64}$/);
    expect(r.stationConfigurationHash).toBe('cfg-1');
  });

  it('is rehearsal-only without a station', () => {
    const r = compile(manifest(), { registry: REGISTRY });
    expect(r.readiness).toBe('rehearsal-only');
    expect(r.resolvedChannels.range).toBe('tof.min_distance');
  });

  it('exports traceVariable on its own', () => {
    expect(traceVariable(manifest(), 'speed', { station: station() }).roots).toEqual(['channel:tof.min_distance']);
  });
});

describe('capability resolution', () => {
  it('uses the first accepted channel the station has and reports an alternative', () => {
    const m = manifest((raw) => { raw.apparatus.requires[0].accepts = ['tof.fast_range', 'tof.min_distance']; });
    const r = compile(m, { station: station(), registry: REGISTRY });
    expect(r.resolvedChannels.range).toBe('tof.min_distance');
    expect(r.readiness).toBe('compatible-alternative');
    expect(codes(r)).toContain('CAPABILITY_ALTERNATIVE');
  });

  it('reports a missing capability with alternatives, manual measurement and rehearsal', () => {
    const r = compile(manifest(), { station: station([ZONES, MIC_LEVEL]), registry: REGISTRY });
    expect(r.readiness).toBe('missing-module');
    const d = find(r, 'CAPABILITY_MISSING')!;
    expect(d.path).toBe('/apparatus/requires/0');
    expect(d.message).toBe('The connected instrument cannot provide "range": it has no Nearest distance (tof.min_distance) channel.');
    const labels = d.remedies.map((x) => x.label);
    expect(labels).toContain('Connect the Distance sensor (VL53L5CX) module, which provides tof.min_distance');
    expect(d.remedies).toContainEqual({ label: 'Measure "Distance to cart" by hand with a ruler instead', patch: [{ op: 'replace', path: '/variables/0/source', value: { kind: 'manual', instrument: 'ruler' } }] });
    expect(labels.at(-1)).toMatch(/labelled rehearsal/);
  });

  it('offers an accepted alternative of the same kind and shape when one exists', () => {
    const other = { ...MIN_DISTANCE, id: 'sonar.range', label: 'Ultrasonic range' };
    const r = compile(manifest(), { station: station([other]), registry: REGISTRY });
    expect(find(r, 'CAPABILITY_MISSING')!.remedies[0]).toEqual({
      label: 'Accept Ultrasonic range (sonar.range), which this station has',
      patch: [{ op: 'add', path: '/apparatus/requires/0/accepts/-', value: 'sonar.range' }],
    });
  });

  it('warns when a channel is used without being declared', () => {
    const m = manifest((raw) => { raw.variables[0].source.capability = 'tof.zones'; raw.variables[0].label = 'Zones'; });
    const r = compile(m, { station: station(), registry: REGISTRY });
    const d = find(r, 'REQUIREMENT_UNDECLARED')!;
    expect(d.path).toBe('/variables/0/source/capability');
    expect(d.remedies[0]!.patch![0]).toMatchObject({ op: 'add', path: '/apparatus/requires/-', value: { accepts: ['tof.zones'] } });
  });
});

describe('sampling and calibration', () => {
  it('marks an unknown documented rate as pending a hardware test', () => {
    const m = manifest((raw) => { raw.apparatus.requires[0].accepts = ['tof.zones']; raw.variables[0].unit = 'mm'; raw.analysis = []; raw.variables.pop(); });
    const r = compile(m, { station: station(), registry: REGISTRY });
    const d = find(r, 'RATE_UNVERIFIED')!;
    expect(d.severity).toBe('pending-test');
    expect(d.message).toMatch(/Distance zones 8x8 \(tof\.zones\) is not known on this station; the experiment needs 5 Hz/);
  });

  it('rejects a required rate above the measured rate', () => {
    const m = manifest((raw) => { raw.apparatus.requires[0].minRateHz = 20; });
    const r = compile(m, { station: station(), registry: REGISTRY });
    const d = find(r, 'SAMPLING_RATE_LOW')!;
    expect(d.message).toBe('Too slow: Nearest distance (tof.min_distance) gives 9.5 Hz (readings per second) on this station, but "range" needs at least 20 Hz.');
    expect(d.remedies.at(-1)!.patch).toEqual([{ op: 'replace', path: '/apparatus/requires/0/minRateHz', value: 9.5 }]);
    expect(r.readiness).toBe('invalid');
  });

  it('needs calibration when a channel requires it and the station has none', () => {
    const cal = { ...MIN_DISTANCE, calibrationRequired: true };
    expect(compile(manifest(), { station: station([cal]), registry: REGISTRY }).readiness).toBe('needs-calibration');
    expect(compile(manifest(), { station: station([cal], { calibrations: ['tof.min_distance:2026-12-04'] }), registry: REGISTRY }).readiness).toBe('ready');
  });
});

describe('observability', () => {
  it('rejects a variable with no raw source', () => {
    const m = manifest((raw) => {
      raw.models = [{ id: 'guess', label: 'Guess', expression: 'v0', output: { symbol: 'v', quantity: 'speed', unit: 'm/s' }, symbols: { v0: { quantity: 'speed', unit: 'm/s', value: 0.3 } } }];
      raw.analysis.push({ id: 'pred', op: 'model_eval', inputs: { model: 'model:guess' }, params: {} });
      raw.variables.push({ id: 'claimed', label: 'Claimed speed', quantity: 'speed', unit: 'm/s', role: 'dependent', source: { kind: 'derived', node: 'pred' } });
    });
    const r = compile(m, { station: station(), registry: REGISTRY });
    const d = find(r, 'UNOBSERVABLE_VARIABLE')!;
    expect(d.path).toBe('/variables/2/source');
    expect(r.traces[2]).toEqual({ variable: 'claimed', roots: [], conditionalOn: ['model:guess'] });
    expect(r.readiness).toBe('invalid');
  });

  it('traces through manual readings and conditions', () => {
    const m = manifest((raw) => {
      raw.variables.push({ id: 'mass', label: 'Cart mass', quantity: 'mass', unit: 'g', role: 'independent', source: { kind: 'manual', instrument: 'balance' } });
      raw.variables.push({ id: 'slope', label: 'Ramp angle', quantity: 'angle', unit: 'deg', role: 'independent', source: { kind: 'condition' } });
    });
    const r = compile(m, { station: station(), registry: REGISTRY });
    expect(r.traces[2]!.roots).toEqual(['manual:balance']);
    expect(r.traces[3]!.roots).toEqual(['condition:slope']);
  });
});

describe('operator and unit typing', () => {
  it('reports unknown operators with a suggestion', () => {
    const m = manifest((raw) => { raw.analysis[1].op = 'derivatve'; });
    const d = find(compile(m, { station: station(), registry: REGISTRY }), 'OPERATOR_UNKNOWN')!;
    expect(d.path).toBe('/analysis/1/op');
    expect(d.remedies[0]!.patch).toEqual([{ op: 'replace', path: '/analysis/1/op', value: 'derivative' }]);
  });

  it('reports broken references', () => {
    const m = manifest((raw) => { raw.analysis[1].inputs.signal = 'node:smoth'; raw.analysis[0].inputs.signal = 'distance'; });
    const r = compile(m, { station: station(), registry: REGISTRY });
    expect(find(r, 'REF_UNRESOLVED')!.remedies[0]!.label).toBe('Did you mean "smooth"?');
    expect(find(r, 'REF_INVALID')!.path).toBe('/analysis/0/inputs/signal');
  });

  it('infers derived units through the graph', () => {
    const m = manifest((raw) => { raw.variables[1].unit = 'mm'; });
    const d = find(compile(m, { station: station(), registry: REGISTRY }), 'UNIT_MISMATCH')!;
    expect(d.path).toBe('/variables/1/unit');
    expect(d.message).toMatch(/is in mm, but step "velocity" gives mm\/s/);
  });

  it('accepts a convertible unit (m/s from mm/s)', () => {
    const m = manifest((raw) => { raw.variables[1].unit = 'm/s'; });
    expect(codes(compile(m, { station: station(), registry: REGISTRY }), 'error')).toEqual([]);
  });

  it('checks the unit matches the quantity kind', () => {
    const m = manifest((raw) => { raw.variables[0].unit = 's'; });
    const d = find(compile(m, { station: station(), registry: REGISTRY }), 'UNIT_KIND_MISMATCH')!;
    expect(d.message).toBe('"Distance to cart" is a length, but s is not a unit of length.');
    expect(d.remedies[0]!.patch).toEqual([{ op: 'replace', path: '/variables/0/unit', value: 'm' }]);
  });

  it('flags unknown units', () => {
    const m = manifest((raw) => { raw.variables[0].unit = 'furlongs'; });
    expect(codes(compile(m, { station: station(), registry: REGISTRY }))).toContain('UNIT_UNKNOWN');
  });

  it('warns about a temperature difference in degC', () => {
    const m = manifest((raw) => {
      raw.apparatus.requires.push({ id: 'air', accepts: ['env.temperature'], why: 'Air.' });
      raw.variables.push({ id: 'warming', label: 'Warming', quantity: 'temperature-difference', unit: 'degC', role: 'dependent', source: { kind: 'derived', node: 'rise' } });
      raw.analysis.push({ id: 'rise', op: 'robust_summary', inputs: { signal: 'channel:air' }, params: {} });
    });
    const d = find(compile(m, { station: station([MIN_DISTANCE, AIR_TEMP]), registry: REGISTRY }), 'AFFINE_TEMPERATURE')!;
    expect(d.severity).toBe('warning');
    expect(d.remedies.map((x) => x.patch![0]!.value)).toEqual(['delta_degC', 'K']);
  });

  it('detects analysis cycles and leaves them out of the plan', () => {
    const m = manifest((raw) => { raw.analysis[0].inputs.signal = 'node:velocity'; });
    const r = compile(m, { station: station(), registry: REGISTRY });
    expect(find(r, 'ANALYSIS_CYCLE')!.message).toMatch(/smooth -> velocity -> smooth/);
    expect(r.plan).toEqual([]);
  });

  it('detects cycles through variables', () => {
    const m = manifest((raw) => { raw.analysis[0].inputs.signal = 'var:speed'; });
    expect(codes(compile(m, { station: station(), registry: REGISTRY }))).toContain('ANALYSIS_CYCLE');
  });
});

describe('models', () => {
  const pendulum = (patch?: (m: any) => void) => manifest((raw) => {
    raw.variables.push({ id: 'length', label: 'Length', quantity: 'length', unit: 'm', role: 'independent', source: { kind: 'manual', instrument: 'ruler' } });
    raw.models = [{
      id: 'small_angle', label: 'Small-angle pendulum', expression: '2*pi*sqrt(L/g)', output: { symbol: 'T', quantity: 'time', unit: 's' },
      symbols: { L: { quantity: 'length', unit: 'm', from: 'var:length' }, g: { quantity: 'acceleration', unit: 'm/s^2', value: 9.82 } },
    }];
    patch?.(raw.models[0]);
  });

  it('accepts a well-typed model', () => {
    expect(codes(compile(pendulum(), { station: station(), registry: REGISTRY }), 'error')).toEqual([]);
  });

  it('checks model_eval inputs against the model symbols', () => {
    const m = pendulum();
    m.analysis.push({ id: 'pred', op: 'model_eval', inputs: { model: 'model:small_angle', L: 'var:length', mass: 'var:length' }, params: {} });
    m.analysis.push({ id: 'bad', op: 'model_eval', inputs: { model: 'model:small_angle', L: 'node:velocity' }, params: {} });
    const r = compile(m, { station: station(), registry: REGISTRY });
    expect(find(r, 'OPERATOR_INPUT_UNEXPECTED')!.path).toBe('/analysis/2/inputs/mass');
    expect(find(r, 'UNIT_MISMATCH')!.message).toBe('Symbol L of model "small_angle" is in m, but node:velocity gives mm/s.');
    expect(r.plan.indexOf('velocity')).toBeLessThan(r.plan.indexOf('bad'));
  });

  it('rejects an output unit that does not match the expression', () => {
    const r = compile(pendulum((m) => { m.output = { symbol: 'T', quantity: 'length', unit: 'm' }; }), { station: station(), registry: REGISTRY });
    expect(find(r, 'MODEL_OUTPUT_UNIT')!.message).toBe('The expression for "Small-angle pendulum" gives s, but its output is declared in m.');
  });

  it('reports undeclared and unbound symbols, bad expressions and sources', () => {
    let r = compile(pendulum((m) => { m.expression = '2*pi*sqrt(L/g) + k'; }), { station: station(), registry: REGISTRY });
    expect(find(r, 'MODEL_SYMBOL_UNDECLARED')!.message).toMatch(/uses "k"/);
    r = compile(pendulum((m) => { delete m.symbols.g.value; }), { station: station(), registry: REGISTRY });
    expect(codes(r)).toContain('MODEL_SYMBOL_UNBOUND');
    r = compile(pendulum((m) => { m.expression = '2*pi*sqrt(L/g'; }), { station: station(), registry: REGISTRY });
    expect(codes(r)).toContain('MODEL_EXPRESSION_INVALID');
    r = compile(pendulum((m) => { m.symbols.L.from = 'var:lenght'; }), { station: station(), registry: REGISTRY });
    expect(find(r, 'REF_UNRESOLVED')!.path).toBe('/models/0/symbols/L/from');
    r = compile(pendulum((m) => { m.symbols.L.from = 'var:distance'; m.symbols.L.unit = 's'; m.symbols.L.quantity = 'time'; }), { station: station(), registry: REGISTRY });
    expect(codes(r)).toContain('UNIT_MISMATCH');
  });
});

describe('visualization and safety', () => {
  it('checks bindings, evidence labels and plot series', () => {
    const m = manifest((raw) => {
      raw.visualization.bindings.push({ target: 'cart.speed', source: 'var:speed', unit: 'degC', evidence: 'derived' });
      raw.visualization.bindings.push({ target: 'cart.ghost', source: 'var:nothing', unit: 'mm', evidence: 'measured' });
      raw.visualization.bindings.push({ target: 'cart.v', source: 'node:velocity', unit: 'm/s', evidence: 'measured' });
      raw.visualization.plots[0].y.push('speed', 'var:missing');
    });
    const r = compile(m, { station: station(), registry: REGISTRY });
    expect(find(r, 'BINDING_UNIT_MISMATCH')!.path).toBe('/visualization/bindings/1/unit');
    expect(find(r, 'REF_UNRESOLVED')!.path).toBe('/visualization/bindings/2/source');
    expect(find(r, 'EVIDENCE_MISLABEL')).toMatchObject({ severity: 'warning', path: '/visualization/bindings/3/evidence' });
    const plots = r.diagnostics.filter((d) => d.code === 'PLOT_SERIES_UNKNOWN');
    expect(plots.map((d) => d.path)).toEqual(['/visualization/plots/0/y/1', '/visualization/plots/0/y/2']);
    expect(plots[0]!.remedies[0]!.patch![0]!.value).toBe('var:speed');
  });

  it('accepts f as the x axis of a spectrum plot only', () => {
    const m = manifest((raw) => {
      raw.analysis.push({ id: 'spectrum', op: 'fft', inputs: { signal: 'var:distance' }, params: {} });
      raw.visualization.plots.push({ id: 'fft', title: 'Spectrum', kind: 'spectrum', x: 'f', y: ['node:spectrum'] });
      raw.visualization.plots.push({ id: 'odd', title: 'Odd', kind: 'timeseries', x: 'f', y: ['var:distance'] });
    });
    const plots = compile(m, { station: station(), registry: REGISTRY }).diagnostics.filter((d) => d.code === 'PLOT_SERIES_UNKNOWN');
    expect(plots.map((d) => d.path)).toEqual(['/visualization/plots/2/x']);
  });

  it('rejects binding a time to a length target in the scene (invalid request 4)', () => {
    const m = manifest((raw) => {
      raw.visualization.scene = 'pendulum';
      raw.visualization.bindings = [{ target: 'string.length', source: 'node:velocity', unit: 'mm/s', evidence: 'derived' }];
      raw.variables.push({ id: 'period', label: 'Period', quantity: 'time', unit: 's', role: 'dependent', source: { kind: 'manual', instrument: 'stopwatch' } });
      raw.visualization.bindings.push({ target: 'string.length', source: 'var:period', unit: 's', evidence: 'measured' });
      raw.visualization.bindings.push({ target: 'string.lenght', source: 'var:distance', unit: 'mm', evidence: 'measured' });
    });
    const r = compile(m, { station: station(), registry: REGISTRY });
    const mismatches = r.diagnostics.filter((d) => d.code === 'BINDING_UNIT_MISMATCH');
    expect(mismatches.map((d) => d.path)).toEqual(['/visualization/bindings/0/unit', '/visualization/bindings/1/unit']);
    expect(mismatches[1]!.message).toMatch(/shows a length \(m\), but this binding gives s from var:period/);
    expect(find(r, 'SCENE_TARGET_UNKNOWN')!.remedies[0]!.patch).toEqual([{ op: 'replace', path: '/visualization/bindings/2/target', value: 'string.length' }]);
  });

  it('refuses to label a model prediction as measured', () => {
    const m = manifest((raw) => {
      raw.models = [{ id: 'flat', label: 'Flat', expression: 'x0', output: { symbol: 'x', quantity: 'length', unit: 'mm' }, symbols: { x0: { quantity: 'length', unit: 'mm', value: 300 } } }];
      raw.visualization.bindings.push({ target: 'position', source: 'model:flat', unit: 'mm', evidence: 'measured' });
    });
    const d = find(compile(m, { station: station(), registry: REGISTRY }), 'EVIDENCE_MISLABEL')!;
    expect(d.severity).toBe('error');
    expect(d.remedies[0]!.patch).toEqual([{ op: 'replace', path: '/visualization/bindings/1/evidence', value: 'predicted' }]);
  });

  it('requires a safety scope', () => {
    const r = compile(manifest((raw) => { raw.safety.scope = '  '; }), { station: station(), registry: REGISTRY });
    expect(find(r, 'SAFETY_SCOPE_MISSING')!.path).toBe('/safety/scope');
    expect(r.readiness).toBe('invalid');
  });
});

describe('the pendulum package', () => {
  it('compiles against the bench station without errors', () => {
    const p = fileURLToPath(new URL('../../../experiments/mechanics.pendulum-period/experiment.yaml', import.meta.url));
    const { manifest: m } = parseManifest(readFileSync(p, 'utf8'));
    const r = compile(m!, { station: station(), registry: REGISTRY });
    expect(r.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
    expect(r.plan.indexOf('passes')).toBeLessThan(r.plan.indexOf('period'));
    expect(r.plan.indexOf('period')).toBeLessThan(r.plan.indexOf('residual'));
    expect(r.traces.find((t) => t.variable === 'period')!.roots).toEqual(['channel:tof.min_distance']);
    expect(['ready', 'compatible-alternative']).toContain(r.readiness);
  });
});
