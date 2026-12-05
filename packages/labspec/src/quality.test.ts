import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { EXAMPLE_LABS, LAB_STANDARD, checkLabQuality, type LabSpec, type QualityReport } from './index';

const labsDir = join(dirname(fileURLToPath(import.meta.url)), '../../../labs');

const WHY =
  'A spring pulls back harder the further you stretch it. The pull grows in step with the stretch: double the stretch and the force doubles too. ' +
  'This rule is called Hooke\'s law, and the number that links the two is the stiffness of the spring. A stiff spring needs a large force for a small stretch, ' +
  'while a soft one gives way easily. Move your hand away and watch the block slide out, the arrow grow and the dial climb together, ' +
  'all in proportion until the spring reaches its limit.';

function cleanLab(): LabSpec {
  return {
    version: 1,
    id: 'spring-stretch',
    title: 'Spring stretch',
    summary: 'Pull a spring with your hand and watch the force grow with the stretch.',
    topic: 'forces',
    input: { kind: 'distance', label: 'Hand distance', min: 5, max: 60, unit: 'cm' },
    controls: [{ id: 'k', label: 'Spring stiffness', min: 1, max: 10, step: 0.5, value: 4, unit: 'N/m' }],
    variables: [
      { id: 'stretch', label: 'Stretch', expr: 'clamp((input - 5) / 55, 0, 1) * 0.5', unit: 'm' },
      { id: 'force', label: 'Force', expr: 'k * stretch', unit: 'N' },
      { id: 'bx', expr: '30 + stretch * 40' },
    ],
    scene: {
      background: 'lab',
      objects: [
        { type: 'line', x1: '20', y1: '30', x2: '20', y2: '50', color: 'slate', width: '1' },
        { type: 'line', x1: '20', y1: '40', x2: 'bx - 4', y2: '40', color: 'gray', width: '0.5' },
        { type: 'body', shape: 'rect', x: 'bx', y: '40', w: '8', h: '6', color: 'blue', label: 'Block' },
        { type: 'line', x1: 'bx + 4', y1: '40', x2: 'bx + 4 + force * 1.5', y2: '40', color: 'red', arrow: true },
        { type: 'gauge', value: 'force', min: 0, max: 6, label: 'Force (N)', x: '86', y: '30' },
      ],
    },
    readouts: [
      { label: 'Stretch', expr: 'stretch * 100', unit: 'cm', digits: 0 },
      { label: 'Force', expr: 'force', unit: 'N', digits: 2 },
    ],
    why: WHY,
    facts: [{ text: 'Robert Hooke described the spring law in 1676.' }, { text: 'Bathroom scales use a spring to turn your weight into a stretch.' }],
    board: { lights: { level: 'stretch * 2' }, screen: { readout: 1 } },
  };
}

const failed = (r: QualityReport) => r.checks.filter((c) => !c.passed).map((c) => c.id);
const codes = (r: QualityReport) => new Set(r.issues.map((i) => i.code));

describe('checkLabQuality', () => {
  it('lists twelve checks with stable ids', () => {
    expect(LAB_STANDARD.map((c) => c.id)).toEqual([
      'finite', 'on-stage', 'clear-of-gauges', 'no-overlap', 'labels-clear', 'responds', 'controls-used', 'gauge-matches-readout', 'input-consistent', 'units', 'explains', 'board',
    ]);
  });

  it('passes a clean small lab on every check', () => {
    const r = checkLabQuality(cleanLab());
    expect(r.issues).toEqual([]);
    expect(failed(r)).toEqual([]);
    expect(r.score).toBe(100);
    expect(r.checks).toHaveLength(12);
    expect(r.samples).toBeGreaterThan(100);
  });

  it('runs every lab in labs/ and every example lab', () => {
    const files = readdirSync(labsDir).filter((f) => f.endsWith('.json'));
    expect(files.length).toBeGreaterThan(0);
    const lines: string[] = [];
    const run = (name: string, spec: LabSpec) => {
      const t0 = performance.now();
      const r = checkLabQuality(spec);
      const ms = performance.now() - t0;
      expect(r.score).toBeGreaterThanOrEqual(0);
      expect(r.score).toBeLessThanOrEqual(100);
      const passed = r.checks.filter((c) => c.passed).length;
      lines.push(`${name.padEnd(44)} ${String(r.score).padStart(3)}  ${passed}/12  ${ms.toFixed(1)} ms  ${failed(r).join(', ')}`);
    };
    for (const f of files) run(f.replace(/\.json$/, ''), JSON.parse(readFileSync(join(labsDir, f), 'utf8')) as LabSpec);
    for (const lab of EXAMPLE_LABS) run(`example: ${lab.id}`, lab);
    console.log(`Lab Standard scores\n${lines.join('\n')}`);
  });

  it('flags an expression that is not a number', () => {
    const lab = cleanLab();
    lab.variables.push({ id: 'bad', expr: 'sqrt(-1 - input)' });
    lab.readouts.push({ label: 'Broken', expr: 'bad', unit: 'm' });
    const r = checkLabQuality(lab);
    expect(failed(r)).toContain('finite');
    expect(r.issues.find((i) => i.code === 'finite')?.path).toBe('/variables/3/expr');
    expect(r.issues.find((i) => i.code === 'finite')?.severity).toBe('error');
  });

  it('flags a body that flies off stage at input max', () => {
    const lab = cleanLab();
    lab.scene.objects.push({ type: 'body', shape: 'circle', x: 'input * 3', y: '20', w: '3', h: '3', color: 'red' });
    const r = checkLabQuality(lab);
    expect(failed(r)).toContain('on-stage');
    expect(r.issues.find((i) => i.code === 'on-stage')?.path).toBe('/scene/objects/5');
  });

  it('flags a label under an arrow', () => {
    const lab = cleanLab();
    lab.scene.objects.push(
      { type: 'body', shape: 'circle', x: '50', y: '15', w: '3', h: '3', color: 'red', label: 'Ball' },
      { type: 'line', x1: '50', y1: '15', x2: '50', y2: '15 + 4 + stretch', color: 'blue', arrow: true },
    );
    const r = checkLabQuality(lab);
    expect(failed(r)).toContain('labels-clear');
    expect(r.issues.find((i) => i.code === 'labels-clear')?.path).toBe('/scene/objects/5');
  });

  it('flags a dial that disagrees with its readout', () => {
    const lab = cleanLab();
    lab.readouts[1]!.expr = 'force * 1.1';
    const r = checkLabQuality(lab);
    expect(failed(r)).toEqual(['gauge-matches-readout']);
  });

  it('flags a dial pushed past its scale', () => {
    const lab = cleanLab();
    (lab.scene.objects[4] as { max: number }).max = 3;
    const r = checkLabQuality(lab);
    expect(failed(r)).toEqual(['gauge-matches-readout']);
    expect(r.issues[0]!.message).toMatch(/past its scale/);
  });

  it('flags a readout that hides the input sign with abs()', () => {
    const lab = cleanLab();
    lab.input = { kind: 'tilt', label: 'Phone tilt', min: -45, max: 45, unit: 'deg' };
    lab.variables[0]!.expr = 'abs(input) / 45 * 0.5';
    lab.readouts.push({ label: 'Ramp angle', expr: 'abs(input)', unit: 'deg', digits: 0 });
    const r = checkLabQuality(lab);
    expect(failed(r)).toContain('input-consistent');
    expect(r.issues.find((i) => i.code === 'input-consistent')?.path).toBe('/readouts/2');
  });

  it('flags a readout that flips the input sign', () => {
    const lab = cleanLab();
    lab.input = { kind: 'tilt', label: 'Phone tilt', min: -45, max: 45, unit: 'deg' };
    lab.variables[0]!.expr = '(input + 45) / 90 * 0.5';
    lab.readouts.push({ label: 'Tilt', expr: '-input', unit: 'deg', digits: 0 });
    expect(failed(checkLabQuality(lab))).toEqual(['input-consistent']);
  });

  it('flags a control that changes nothing', () => {
    const lab = cleanLab();
    lab.controls.push({ id: 'mass', label: 'Mass', min: 1, max: 5, step: 1, value: 2, unit: 'kg' });
    const r = checkLabQuality(lab);
    expect(failed(r)).toEqual(['controls-used']);
    expect(r.issues[0]!.path).toBe('/controls/1');
  });

  it('flags a lab that ignores its input', () => {
    const lab = cleanLab();
    lab.variables[0]!.expr = '0.25';
    const r = checkLabQuality(lab);
    expect(failed(r)).toContain('responds');
    expect(r.issues.filter((i) => i.code === 'responds').map((i) => i.path)).toEqual(['/scene/objects', '/readouts']);
  });

  it('flags missing units, a thin explanation and a broken board', () => {
    const lab = cleanLab();
    lab.readouts[0]!.unit = '';
    lab.why = 'Springs stretch.';
    lab.board = { lights: { level: 'stretch * 4' }, screen: { readout: 5 } };
    const r = checkLabQuality(lab);
    expect(failed(r)).toEqual(['units', 'explains', 'board']);
    expect(codes(r).size).toBe(3);
  });

  it('flags a body sitting inside the readout column or a dial', () => {
    const lab = cleanLab();
    lab.scene.objects.push({ type: 'body', shape: 'rect', x: '86', y: '30', w: '4', h: '4', color: 'amber' });
    expect(failed(checkLabQuality(lab))).toEqual(['clear-of-gauges']);
  });

  it('flags two still bodies that overlap but allows touching', () => {
    const lab = cleanLab();
    lab.scene.objects.push(
      { type: 'body', shape: 'rect', x: '40', y: '55', w: '10', h: '4', color: 'brown' },
      { type: 'body', shape: 'rect', x: '45', y: '55', w: '10', h: '4', color: 'brown' },
    );
    expect(failed(checkLabQuality(lab))).toEqual(['no-overlap']);
    (lab.scene.objects[6] as { x: string }).x = '50';
    expect(failed(checkLabQuality(lab))).toEqual([]);
  });

  it('is fast', () => {
    const lab = EXAMPLE_LABS[0]!;
    checkLabQuality(lab);
    const t0 = performance.now();
    for (let i = 0; i < 5; i++) checkLabQuality(lab);
    expect((performance.now() - t0) / 5).toBeLessThan(60);
  });
});
