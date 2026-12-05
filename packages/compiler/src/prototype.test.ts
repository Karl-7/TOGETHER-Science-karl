// Names inherited from Object.prototype ("constructor", "toString", "__proto__", "hasOwnProperty") must
// behave like any other unknown name: never resolved, never a crash, always a specific diagnostic.
import { describe, expect, it } from 'vitest';
import type { CompileReport, ExperimentManifest } from '@together/protocol';
import { compile } from './compile';
import { convertible, knownUnit, unitDim } from './dims';
import { parseManifest } from './parse';
import { manifest, REGISTRY, station } from './testkit';
import { getOperator } from './ops';

const INHERITED = ['constructor', 'toString', '__proto__', 'hasOwnProperty', 'valueOf'];

function run(m: ExperimentManifest, withStation = false): CompileReport {
  let report: CompileReport | undefined;
  expect(() => {
    report = compile(m, { registry: REGISTRY, ...(withStation ? { station: station() } : {}) });
  }).not.toThrow();
  return report!;
}

const errors = (r: CompileReport, code?: string) => r.diagnostics.filter((d) => d.severity === 'error' && (!code || d.code === code));
const crashed = (r: CompileReport) => r.diagnostics.some((d) => d.code === 'COMPILER_INTERNAL');

function withModel(expression: string, symbols: Record<string, unknown> = {}): ExperimentManifest {
  return manifest((raw) => {
    raw.models = [{ id: 'm', label: 'Test model', expression, output: { symbol: 'y', quantity: 'length', unit: 'm' }, symbols, assumptions: [] }];
  });
}

describe('prototype names in expressions', () => {
  it('"constructor" alone is an undeclared symbol, not a resolved one', () => {
    const r = run(withModel('constructor'));
    const hit = r.diagnostics.find((d) => d.path.startsWith('/models/0') && (d.code === 'MODEL_SYMBOL_UNDECLARED' || d.code === 'MODEL_EXPRESSION_INVALID'));
    expect(hit?.severity).toBe('error');
    expect(r.readiness).toBe('invalid');
    expect(crashed(r)).toBe(false);
  });

  it('"toString(1)" is not a function the grammar allows', () => {
    const r = run(withModel('toString(1)'));
    expect(errors(r).some((d) => d.path.startsWith('/models/0') && ['MODEL_EXPRESSION_INVALID', 'MODEL_SYMBOL_UNDECLARED'].includes(d.code))).toBe(true);
    expect(r.readiness).toBe('invalid');
    for (const fn of INHERITED) {
      const rr = run(withModel(`${fn}(2)`));
      expect(errors(rr).some((d) => d.path.startsWith('/models/0')), `${fn}(2) must be refused`).toBe(true);
    }
  });

  it('"__proto__ + 1" is refused with a specific model error', () => {
    const r = run(withModel('__proto__ + 1'));
    expect(errors(r).some((d) => d.path.startsWith('/models/0') && ['MODEL_SYMBOL_UNDECLARED', 'MODEL_EXPRESSION_INVALID'].includes(d.code))).toBe(true);
  });

  it('a symbol declared with an inherited name works like any other own symbol', () => {
    for (const name of ['constructor', 'toString', 'hasOwnProperty']) {
      const r = run(withModel(`2 * ${name}`, { [name]: { quantity: 'length', unit: 'm', value: 0.5 } }));
      const modelErrors = errors(r).filter((d) => d.path.startsWith('/models/0'));
      expect(modelErrors, `${name}: ${JSON.stringify(modelErrors)}`).toEqual([]);
    }
  });

  it('a symbol own-named __proto__ is either read as its own value or refused as reserved, never the prototype', () => {
    const m = withModel('2 * __proto__');
    Object.defineProperty(m.models[0]!.symbols, '__proto__', { value: { quantity: 'length', unit: 'm', value: 0.5 }, enumerable: true, configurable: true, writable: true });
    const r = run(m);
    const modelErrors = errors(r).filter((d) => d.path.startsWith('/models/0'));
    // The shared parser may reserve the name; then the only complaint is that the expression cannot be read.
    expect(modelErrors.every((d) => d.code === 'MODEL_EXPRESSION_INVALID'), JSON.stringify(modelErrors)).toBe(true);
    expect(crashed(r)).toBe(false);
  });
});

describe('prototype names as units', () => {
  it('local unit parsing reports them unknown instead of throwing a TypeError', () => {
    for (const u of INHERITED) {
      expect(unitDim(u), u).toBeUndefined();
      expect(knownUnit(u), u).toBe(false);
      expect(convertible(u, 'm'), u).toBe(false);
      expect(unitDim(`${u}/s`), `${u}/s`).toBeUndefined();
      expect(unitDim(`k${u}`), `k${u}`).toBeUndefined();
    }
  });

  it('a variable in "constructor" or "__proto__" gets UNIT_UNKNOWN', () => {
    for (const u of INHERITED) {
      const m = manifest((raw) => { raw.variables[0].unit = u; });
      const r = run(m);
      expect(errors(r, 'UNIT_UNKNOWN').some((d) => d.path === '/variables/0/unit'), `unit ${u}`).toBe(true);
      expect(crashed(r)).toBe(false);
    }
  });
});

describe('prototype names as operators and references', () => {
  it('op "constructor" or "toString" is an unknown operator', () => {
    expect(getOperator('constructor')).toBeUndefined();
    expect(getOperator('toString')).toBeUndefined();
    for (const op of ['constructor', 'toString', '__proto__']) {
      const r = run(manifest((raw) => { raw.analysis[0].op = op; }));
      expect(errors(r, 'OPERATOR_UNKNOWN').some((d) => d.path === '/analysis/0/op'), `op ${op}`).toBe(true);
    }
  });

  it('a model_eval input named "constructor" is not taken for a model symbol', () => {
    const m = manifest((raw) => {
      raw.models = [{ id: 'm', label: 'Twice the distance', expression: '2 * L', output: { symbol: 'y', quantity: 'length', unit: 'mm' }, symbols: { L: { quantity: 'length', unit: 'mm', from: 'var:distance' } }, assumptions: [] }];
      raw.analysis.push({ id: 'pred', op: 'model_eval', inputs: { model: 'model:m', constructor: 'var:distance' }, params: {} });
    });
    const r = run(m);
    const d = r.diagnostics.find((x) => x.path === '/analysis/2/inputs/constructor');
    expect(d?.code).toBe('OPERATOR_INPUT_UNEXPECTED');
    expect(crashed(r)).toBe(false);
  });

  it('references to inherited ids never resolve', () => {
    for (const name of INHERITED) {
      const m = manifest((raw) => {
        raw.analysis[0].inputs.signal = `var:${name}`;
        raw.visualization.plots[0].y = [`node:${name}`, `model:${name}`];
        raw.variables[0].source = { kind: 'channel', capability: name };
      });
      const r = run(m);
      expect(errors(r, 'REF_UNRESOLVED').some((d) => d.path === '/analysis/0/inputs/signal'), `var:${name}`).toBe(true);
      expect(errors(r, 'PLOT_SERIES_UNKNOWN').length, `plot refs to ${name}`).toBeGreaterThanOrEqual(2);
      expect(errors(r, 'REF_UNRESOLVED').some((d) => d.path === '/variables/0/source/capability'), `capability ${name}`).toBe(true);
    }
  });

  it('a requirement id that happens to be "constructor" resolves to its own channel only', () => {
    const m = manifest((raw) => {
      raw.apparatus.requires[0].id = 'constructor';
      raw.variables[0].source = { kind: 'channel', capability: 'constructor' };
    });
    const r = run(m, true);
    expect(r.resolvedChannels).toEqual({ constructor: 'tof.min_distance' });
    expect(errors(r)).toEqual([]);
    const unresolved = run(manifest((raw) => { raw.apparatus.requires[0].accepts = ['no.such_channel']; }), true);
    expect(Object.prototype.hasOwnProperty.call(unresolved.resolvedChannels, 'range')).toBe(false);
    expect(Object.keys(unresolved.resolvedChannels)).toEqual([]);
  });
});

describe('prototype names as manifest fields', () => {
  it('unknown fields named like prototype members are reported, not silently accepted', () => {
    const good = manifest();
    const text = JSON.stringify(good).replace('"title":', '"constructor":{"x":1},"toString":"x","title":');
    const r = parseManifest(JSON.parse(text) as object);
    expect(r.manifest).toBeDefined();
    const unknown = r.diagnostics.filter((d) => d.code === 'UNKNOWN_FIELD').map((d) => d.path);
    expect(unknown).toEqual(expect.arrayContaining(['/constructor', '/toString']));
  });
});
