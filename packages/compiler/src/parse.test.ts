import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseManifest } from './parse';
import { manifest } from './testkit';

describe('parseManifest', () => {
  it('accepts an object and applies defaults', () => {
    const r = parseManifest(manifest());
    expect(r.manifest?.id).toBe('kinematics.cart-distance');
    expect(r.manifest?.models).toEqual([]);
    expect(r.diagnostics).toEqual([]);
  });

  it('reads YAML and reports schema errors with JSON pointers', () => {
    const yaml = `schema: together.experiment/0.1\nid: Bad Id\nversion: 1.0\ntitle: x\n`;
    const r = parseManifest(yaml);
    expect(r.manifest).toBeUndefined();
    const byPath = Object.fromEntries(r.diagnostics.map((d) => [d.path, d]));
    expect(byPath['/id']?.message).toMatch(/invalid format.*family\.name/);
    expect(byPath['/version']?.message).toMatch(/should be a string, not a number/);
    expect(byPath['/summary']?.message).toBe('"summary" is required but missing.');
    expect(r.diagnostics.every((d) => d.code === 'SCHEMA_INVALID' && d.severity === 'error')).toBe(true);
  });

  it('points into arrays', () => {
    const m = manifest() as any;
    m.variables[1].quantity = 'velocity';
    const r = parseManifest(m);
    expect(r.diagnostics[0]?.path).toBe('/variables/1/quantity');
    expect(r.diagnostics[0]?.message).toMatch(/must be one of: length, time/);
  });

  it('reports YAML syntax errors with a line, without throwing', () => {
    const r = parseManifest('schema: [unclosed\nid: x');
    expect(r.diagnostics[0]?.code).toBe('YAML_SYNTAX');
    expect(r.diagnostics[0]?.message).toMatch(/line \d+/);
  });

  it('never throws on odd input', () => {
    for (const input of ['', '42', '- a\n- b', 'null', '&a [*a]', {} as object, [] as unknown as object]) {
      const r = parseManifest(input);
      expect(r.manifest).toBeUndefined();
      expect(r.diagnostics.length).toBeGreaterThan(0);
    }
  });

  it('warns about misspelled fields that would be ignored', () => {
    const m = JSON.parse(JSON.stringify(manifest()));
    m.apparatus.requries = [];
    const r = parseManifest(m);
    expect(r.manifest).toBeDefined();
    expect(r.diagnostics).toEqual([expect.objectContaining({ code: 'UNKNOWN_FIELD', path: '/apparatus/requries', severity: 'warning' })]);
  });

  it('parses the pendulum package from disk', () => {
    const p = fileURLToPath(new URL('../../../experiments/mechanics.pendulum-period/experiment.yaml', import.meta.url));
    const r = parseManifest(readFileSync(p, 'utf8'));
    expect(r.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
    expect(r.manifest?.models[0]?.expression).toBe('2*pi*sqrt(L/g)');
  });
});
