import { describe, expect, it } from 'vitest';
import { BOARD_SOUNDS } from '@together/protocol';
import { EXAMPLE_LABS, LAB_SOUNDS, LIMITS, compileExpr, compileLab, exprError, sanitizePartialLabSpec, validateLabSpec, type LabSpec } from './index';

const ev = (src: string, scope: Record<string, number> = {}) => compileExpr(src, Object.keys(scope))(scope);

describe('compileExpr', () => {
  it('follows arithmetic precedence', () => {
    expect(ev('1 + 2 * 3')).toBe(7);
    expect(ev('(1 + 2) * 3')).toBe(9);
    expect(ev('2 ^ 3 ^ 2')).toBe(512);
    expect(ev('-2 ^ 2')).toBe(-4);
    expect(ev('10 % 4')).toBe(2);
    expect(ev('8 / 2 / 2')).toBe(2);
    expect(ev('.5 + 1e-1')).toBeCloseTo(0.6);
  });

  it('supports comparison, logic and the ternary', () => {
    expect(ev('3 > 2')).toBe(1);
    expect(ev('3 <= 2')).toBe(0);
    expect(ev('x > 1 ? 10 : 20', { x: 2 })).toBe(10);
    expect(ev('x > 1 ? 10 : x > 0 ? 5 : 0', { x: 0.5 })).toBe(5);
    expect(ev('1 && 0 || 1')).toBe(1);
    expect(ev('!0')).toBe(1);
  });

  it('provides math functions and constants', () => {
    expect(ev('sin(pi / 2)')).toBeCloseTo(1);
    expect(ev('clamp(5, 0, 3)')).toBe(3);
    expect(ev('lerp(0, 10, 0.25)')).toBe(2.5);
    expect(ev('smoothstep(0, 1, 0.5)')).toBe(0.5);
    expect(ev('max(1, 7, 3)')).toBe(7);
    expect(ev('pow(2, 10)')).toBe(1024);
    expect(ev('sqrt(x)', { x: 16 })).toBe(4);
  });

  it('always returns a finite number', () => {
    expect(ev('1 / 0')).toBe(0);
    expect(ev('sqrt(-1)')).toBe(0);
    expect(ev('log(0)')).toBe(0);
  });

  it('rejects unknown names, property access and code', () => {
    expect(exprError('foo + 1', ['x'])).toMatch(/Unknown name "foo"/);
    expect(exprError('x.constructor', ['x'])).not.toBeNull();
    expect(exprError('constructor', [])).toMatch(/Unknown name/);
    expect(exprError('alert(1)', [])).toMatch(/Unknown function/);
    expect(exprError('x["a"]', ['x'])).not.toBeNull();
    expect(exprError('(() => 1)()', [])).not.toBeNull();
    expect(exprError('x = 1', ['x'])).not.toBeNull();
    expect(exprError('sin', [])).toMatch(/is a function/);
    expect(exprError('sin(1, 2)', [])).toMatch(/takes 1 argument/);
    expect(exprError('1 +', [])).not.toBeNull();
    expect(exprError('(1', [])).not.toBeNull();
    expect(exprError('1 2', [])).not.toBeNull();
    expect(exprError('', [])).not.toBeNull();
    expect(exprError('1'.repeat(400), [])).toMatch(/longer than/);
    expect(exprError('('.repeat(60) + '1' + ')'.repeat(60), [])).toMatch(/nested too deeply/);
  });

  it('reads only own scope values', () => {
    const fn = compileExpr('toString', ['toString']);
    expect(fn({})).toBe(0);
  });
});

describe('EXAMPLE_LABS', () => {
  it('are all valid and survive validation unchanged', () => {
    expect(EXAMPLE_LABS.length).toBeGreaterThanOrEqual(3);
    for (const lab of EXAMPLE_LABS) {
      const r = validateLabSpec(lab);
      if (!r.ok) throw new Error(`${lab.id}: ${r.errors.join('; ')}`);
      expect(r.spec).toEqual(lab);
    }
  });

  it('evaluate to finite values every frame', () => {
    for (const lab of EXAMPLE_LABS) {
      const rt = compileLab(lab);
      for (const input of [lab.input.min, (lab.input.min + lab.input.max) / 2, lab.input.max]) {
        for (const t of [0, 0.37, 5]) {
          const s = rt.scope(input, rt.initialControls(), t);
          for (const r of lab.readouts) expect(Number.isFinite(rt.expr(r.expr)(s))).toBe(true);
        }
      }
    }
  });

  it('pendulum period follows 2*pi*sqrt(L/g)', () => {
    const lab = EXAMPLE_LABS[0]!;
    const rt = compileLab(lab);
    const s = rt.scope(60, { g: 9.8 }, 0);
    expect(s.L).toBeCloseTo(1.5);
    expect(s.period).toBeCloseTo(2 * Math.PI * Math.sqrt(1.5 / 9.8));
  });
});

const base = (): Record<string, unknown> => JSON.parse(JSON.stringify(EXAMPLE_LABS[0]));

describe('validateLabSpec', () => {
  it('rejects non-objects and missing essentials', () => {
    expect(validateLabSpec(null).ok).toBe(false);
    expect(validateLabSpec([]).ok).toBe(false);
    const r = validateLabSpec({});
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.errors.some((e) => e.startsWith('title'))).toBe(true);
      expect(r.errors.some((e) => e.startsWith('input.kind'))).toBe(true);
    }
  });

  it('reports bad expressions with their path', () => {
    const x = base();
    (x.variables as { expr: string }[])[1]!.expr = 'L / gravity';
    const r = validateLabSpec(x);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors[0]).toMatch(/^variables\[1\]\.expr: Unknown name "gravity"/);
  });

  it('lets a variable use only earlier variables', () => {
    const x = base();
    (x.variables as { expr: string }[])[0]!.expr = 'period * 2';
    expect(validateLabSpec(x).ok).toBe(false);
  });

  it('rejects reserved and duplicate ids', () => {
    const x = base();
    (x.controls as { id: string }[])[0]!.id = 'sin';
    expect(validateLabSpec(x).ok).toBe(false);
    const y = base();
    (y.controls as { id: string }[])[1]!.id = 'amplitude';
    expect(validateLabSpec(y).ok).toBe(false);
    const z = base();
    (z.controls as { id: string }[])[0]!.id = '__proto__';
    expect(validateLabSpec(z).ok).toBe(false);
  });

  it('clamps and sanitizes recoverable problems', () => {
    const x = base();
    x.id = 'Not A Slug!';
    x.title = '  Pendulum\u0000 lab — length  ';
    x.topic = 'astrology';
    x.input = { kind: 'distance', label: 'Hand', min: 60, max: 5, unit: 'cm' };
    (x.controls as Record<string, unknown>[])[0] = { id: 'amplitude', label: 'Angle', min: 40, max: 5, step: -1, value: 999 };
    const scene = x.scene as { background: string; objects: Record<string, unknown>[] };
    scene.background = 'neon';
    scene.objects[4]!.color = 'url(javascript:alert(1))';
    scene.objects.push({ type: 'particles', count: 1e9, speed: 3, spread: '0.5', color: '#ABC', region: [0, 0, 100, 62.5] });
    x.facts = [{ text: 'A fact.', source: 'javascript:alert(1)' }, 'Plain string fact', { text: '' }];
    const r = validateLabSpec(x);
    if (!r.ok) throw new Error(r.errors.join('; '));
    const s: LabSpec = r.spec;
    expect(s.id).toBe('not-a-slug');
    expect(s.title).toBe('Pendulum lab, length');
    expect(s.topic).toBe('other');
    expect([s.input.min, s.input.max]).toEqual([5, 60]);
    expect(s.controls[0]).toMatchObject({ min: 5, max: 40, value: 40 });
    expect(s.controls[0]!.step).toBeGreaterThan(0);
    expect(s.scene.background).toBe('lab');
    expect((s.scene.objects[4] as { color: string }).color).toBe('slate');
    const p = s.scene.objects.at(-1)!;
    expect(p).toMatchObject({ type: 'particles', count: 400, speed: '3', color: '#abc' });
    expect(s.facts).toEqual([{ text: 'A fact.' }, { text: 'Plain string fact' }]);
  });

  it('caps list lengths and string lengths', () => {
    const x = base();
    x.title = 'x'.repeat(500);
    x.readouts = Array.from({ length: 20 }, () => ({ label: 'L', expr: 'L' }));
    const r = validateLabSpec(x);
    if (!r.ok) throw new Error(r.errors.join('; '));
    expect(r.spec.title.length).toBeLessThanOrEqual(80);
    expect(r.spec.readouts.length).toBe(6);
  });

  it('rejects unknown scene object types', () => {
    const x = base();
    (x.scene as { objects: unknown[] }).objects.push({ type: 'script', src: 'x' });
    const r = validateLabSpec(x);
    expect(r.ok).toBe(false);
  });
});

describe('sanitizePartialLabSpec', () => {
  it('returns a usable spec from a half-written one, dropping broken items', () => {
    const x = base();
    delete x.why;
    delete x.readouts;
    const scene = x.scene as { objects: Record<string, unknown>[] };
    scene.objects = [scene.objects[0]!, { type: 'body', shape: 'circle', x: 'bobX' }];
    (x.variables as { expr: string }[])[2]!.expr = 'amplitude * pi / 180 * cos(2 * pi * t / per';
    const s = sanitizePartialLabSpec(x)!;
    expect(s.title).toBe('Pendulum length and period');
    expect(s.why).toBe('');
    expect(s.readouts).toEqual([]);
    expect(s.scene.objects).toHaveLength(1);
    expect(s.variables.map((v) => v.id)).toEqual(['L', 'period', 'rodPx']);
  });

  it('fills defaults for an almost empty object and rejects non-objects', () => {
    expect(sanitizePartialLabSpec({ title: 'Hi' })).toMatchObject({ title: 'Hi', input: { kind: 'touch' }, scene: { objects: [] } });
    expect(sanitizePartialLabSpec('nope')).toBeNull();
  });
});

describe('optional presentation fields', () => {
  const withScene = (scene: Record<string, unknown>) => ({ ...base(), scene });
  const ok = (x: unknown) => {
    const r = validateLabSpec(x);
    if (!r.ok) throw new Error(r.errors.join('; '));
    return r.spec;
  };

  it('keeps known materials, backdrop, particle style, gauge digits and object ids', () => {
    const spec = ok(
      withScene({
        background: 'lab',
        backdrop: 'Bench',
        objects: [
          { id: 'bob', type: 'body', shape: 'circle', x: '50', y: '30', w: '5', color: 'copper', material: 'METAL' },
          { id: 'rod', type: 'line', x1: '50', y1: '5', x2: '50', y2: '30', color: 'silver', material: 'wood' },
          { type: 'particles', count: 10, speed: '2', spread: '0.3', color: 'white', region: ['0', '0', '10', '10'], style: 'bubble' },
          { type: 'gauge', value: '1', min: 0, max: 6, label: 'Period', x: '80', y: '12', digits: 2.4 },
        ],
      }),
    );
    expect(spec.scene.backdrop).toBe('bench');
    expect(spec.scene.objects[0]).toMatchObject({ id: 'bob', material: 'metal' });
    expect(spec.scene.objects[1]).toMatchObject({ id: 'rod', material: 'wood' });
    expect(spec.scene.objects[2]).toMatchObject({ style: 'bubble' });
    expect(spec.scene.objects[3]).toMatchObject({ digits: 2 });
  });

  it('drops unknown or misplaced values quietly instead of failing', () => {
    const spec = ok(
      withScene({
        background: 'lab',
        backdrop: 'marble',
        objects: [
          { id: 'a', type: 'body', shape: 'rect', x: '1', y: '1', w: '1', h: '1', color: 'red', material: 'unobtainium' },
          { id: 'a', type: 'body', shape: 'rect', x: '1', y: '1', w: '1', h: '1', color: 'red' },
          { id: 'bad id!', type: 'wave', amplitude: '1', wavelength: '10', speed: '0', y: '30', color: 'cyan', material: 'metal' },
          { id: '__proto__', type: 'trail', x: '1', y: '1', color: 'amber' },
          { type: 'particles', count: 5, speed: '1', spread: '0', color: 'white', region: ['0', '0', '5', '5'], style: 'smoke' },
          { type: 'gauge', value: '1', min: 0, max: 1, label: 'G', x: '1', y: '1', digits: 99 },
        ],
      }),
    );
    expect('backdrop' in spec.scene).toBe(false);
    const [a, dup, wave, trail, parts, gauge] = spec.scene.objects as unknown as Record<string, unknown>[];
    expect(a).toMatchObject({ id: 'a' });
    expect('material' in a!).toBe(false);
    expect('id' in dup!).toBe(false);
    expect('id' in wave! || 'material' in wave!).toBe(false);
    expect('id' in trail!).toBe(false);
    expect('style' in parts!).toBe(false);
    expect(gauge!.digits).toBe(6);
  });

  it('leaves specs without them unchanged, and the lenient sanitizer keeps them too', () => {
    for (const lab of EXAMPLE_LABS) expect(ok(lab)).toEqual(lab);
    const partial = sanitizePartialLabSpec({
      title: 'x',
      scene: { backdrop: 'grid', objects: [{ id: 'p', type: 'body', shape: 'circle', x: '1', y: '1', w: '2', color: 'blue', material: 'glass' }, { id: 'p', type: 'body', x: 'nope(' }] },
    });
    expect(partial?.scene.backdrop).toBe('grid');
    expect(partial?.scene.objects).toHaveLength(1);
    expect(partial?.scene.objects[0]).toMatchObject({ id: 'p', material: 'glass' });
  });
});

describe('board section', () => {
  const base = () => JSON.parse(JSON.stringify(EXAMPLE_LABS[0])) as Record<string, unknown>;
  const check = (board: unknown) => validateLabSpec({ ...base(), board });

  it('is optional: a lab without one has no board key', () => {
    const { board: _board, ...noBoard } = base();
    const r = validateLabSpec(noBoard);
    expect(r.ok && r.spec.board).toBe(undefined);
  });

  it('keeps a valid section', () => {
    const r = check({ lights: { level: 'input / 100', color: 'red' }, tone: '200 + 4 * input', beepWhen: 'input > 50', screen: { title: 'Swing', readout: 1 } });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.spec.board).toEqual({ lights: { level: 'input / 100', color: 'red' }, tone: '200 + 4 * input', beepWhen: 'input > 50', screen: { title: 'Swing', readout: 1 } });
  });

  it('keeps a vessel, fixing its colour and shortening its label', () => {
    const r = check({ vessel: { level: 'input / 100', color: 'nope', label: 'y'.repeat(40) }, extra: 1 });
    expect(r.ok && r.spec.board).toEqual({ vessel: { level: 'input / 100', color: 'water', label: 'y'.repeat(26) } });
    expect(check({ vessel: { color: 'red' } }).ok && (check({ vessel: { color: 'red' } }) as { spec: { board?: unknown } }).spec.board).toBe(undefined);
    const bad = check({ vessel: { level: 'input +' } });
    expect(!bad.ok && bad.errors.some((e) => e.startsWith('board.vessel.level'))).toBe(true);
  });

  it('keeps sound effects, dropping unknown ones, a once-sound without its moment and a level sound without its level', () => {
    const r = check({
      sounds: [
        { effect: 'drip', when: 'input > 50', size: '0.2' },
        { effect: 'pour', level: 'input / 100', when: 'input > 10', extra: 1 },
        { effect: 'boom', when: '1' },
        { effect: 'thud', level: '1' },
        { effect: 'flame', when: '1' },
        { effect: 'constructor', level: '1' },
        'fizz',
        { effect: 'crackle', level: 0.5 },
      ],
    });
    expect(r.ok && r.spec.board).toEqual({
      sounds: [
        { effect: 'drip', when: 'input > 50', size: '0.2' },
        { effect: 'pour', level: 'input / 100', when: 'input > 10' },
      ],
    });
    const capped = check({ sounds: Array.from({ length: 5 }, () => ({ effect: 'hiss', level: '1' })) });
    expect(capped.ok && capped.spec.board?.sounds?.length).toBe(LIMITS.boardSounds);
    expect(check({ sounds: 'drip' }).ok && (check({ sounds: 'drip' }) as { spec: { board?: unknown } }).spec.board).toBe(undefined);
    const bad = check({ sounds: [{ effect: 'clink', when: 'input >' }] });
    expect(!bad.ok && bad.errors.some((e) => e.startsWith('board.sounds[0].when'))).toBe(true);
  });

  it('names the same sounds as the board protocol, once-sounds first', () => {
    expect(LAB_SOUNDS).toEqual(BOARD_SOUNDS);
    expect(Object.keys(LAB_SOUNDS)).toEqual(Object.keys(BOARD_SOUNDS));
  });

  it('reports an expression that does not parse, with its path', () => {
    const r = check({ tone: 'input +', beepWhen: 'nosuchname > 1' });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.errors.some((e) => e.startsWith('board.tone'))).toBe(true);
      expect(r.errors.some((e) => e.startsWith('board.beepWhen'))).toBe(true);
    }
  });

  it('drops wrong shapes and unknown keys quietly, and fixes colours, titles and the readout index', () => {
    const lab = base();
    const readouts = (lab.readouts as unknown[]).length;
    const r = check({ lights: { color: 'red' }, screen: { title: 'x'.repeat(50), readout: 99 }, motor: 1, buzz: 'input' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.spec.board).toEqual({ screen: { title: 'x'.repeat(20), readout: readouts - 1 } });
    const c = check({ lights: { level: '0.5', color: 'not-a-colour' }, screen: { readout: -3 } });
    expect(c.ok && c.spec.board).toEqual({ lights: { level: '0.5', color: 'gray' }, screen: { readout: 0 } });
    for (const junk of [null, 3, 'lights', [], {}, { lights: 'red', screen: 'big' }]) {
      const j = check(junk);
      expect(j.ok && j.spec.board).toBe(undefined);
    }
  });

  it('a lenient parse drops a broken board section instead of failing', () => {
    const s = sanitizePartialLabSpec({ ...base(), board: { tone: 'input +' } });
    expect(s?.board).toBe(undefined);
  });
});
