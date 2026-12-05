// Turns a LabSpec (complete, or partial while it is still arriving) into fast per-frame functions.
// Nothing here throws: a broken expression reads as its fallback so a half-built lab still draws.
import { compileExpr, type LabSpec, type SceneObject } from '../spec';

type Scope = Record<string, number>;

export type PartialSpec = Partial<Omit<LabSpec, 'scene' | 'input'>> & {
  input?: Partial<LabSpec['input']>;
  scene?: { background?: LabSpec['scene']['background']; backdrop?: LabSpec['scene']['backdrop']; objects?: Partial<SceneObject>[] };
};

const finite = (v: number, fb: number) => (Number.isFinite(v) ? v : fb);

/** Compile without throwing; non-finite results fall back. Names outside `names` make the expression invalid. */
export function safeExpr(src: unknown, fallback: number, names: ReadonlySet<string>): Compiled {
  if (typeof src === 'number') return () => src;
  if (typeof src !== 'string' || !src.trim()) return () => fallback;
  try {
    const f = compileExpr(src, names);
    return (s) => {
      try {
        return finite(f(s), fallback);
      } catch {
        return fallback;
      }
    };
  } catch {
    return () => fallback;
  }
}

/** Fill every missing part of a spec with a neutral default so the engine can render it. */
export function normalizeSpec(p: PartialSpec | LabSpec | undefined | null): LabSpec {
  const s = (p ?? {}) as PartialSpec;
  const inMin = typeof s.input?.min === 'number' ? s.input.min : 0;
  const inMax = typeof s.input?.max === 'number' && s.input.max !== inMin ? s.input.max : inMin + 1;
  return {
    version: 1,
    id: s.id || 'lab',
    title: s.title || '',
    summary: s.summary || '',
    topic: s.topic || 'other',
    input: {
      kind: s.input?.kind || 'touch',
      label: s.input?.label || 'Input',
      min: inMin,
      max: inMax,
      unit: s.input?.unit ?? '',
    },
    controls: Array.isArray(s.controls) ? s.controls.filter((c) => c && typeof c.id === 'string') : [],
    variables: Array.isArray(s.variables) ? s.variables.filter((v) => v && typeof v.id === 'string') : [],
    scene: {
      background: s.scene?.background || 'lab',
      ...(s.scene?.backdrop ? { backdrop: s.scene.backdrop } : {}),
      objects: (Array.isArray(s.scene?.objects) ? s.scene!.objects : []).filter((o) => o && typeof o.type === 'string') as SceneObject[],
    },
    readouts: Array.isArray(s.readouts) ? s.readouts.filter((r) => r && typeof r.label === 'string') : [],
    why: s.why || '',
    facts: Array.isArray(s.facts) ? s.facts.filter((f) => f && typeof f.text === 'string') : [],
    ...(s.board && typeof s.board === 'object' ? { board: s.board } : {}),
  };
}

type Fields = Record<string, Compiled>;
type Compiled = (scope: Scope) => number;

export interface CompiledObject {
  obj: SceneObject;
  f: Fields;
  /** For a gauge without its own digits: the digits of a readout showing the same expression, so both agree. */
  digits?: number;
}

export interface LabModel {
  spec: LabSpec;
  objects: CompiledObject[];
  readouts: { label: string; unit: string; digits: number; f: Compiled }[];
  /** Compute every variable for this frame. The returned scope is reused between calls. */
  evaluate(input: number, controls: Record<string, number>, t: number): Scope;
}

const EXPR_KEYS: Record<SceneObject['type'], [string, number][]> = {
  body: [['x', 50], ['y', 31], ['w', 6], ['h', 6]],
  line: [['x1', 40], ['y1', 31], ['x2', 60], ['y2', 31], ['width', 0.4]],
  field: [['strength', 0.5]],
  wave: [['amplitude', 4], ['wavelength', 20], ['speed', 10], ['y', 31]],
  particles: [['speed', 8], ['spread', 0.5]],
  liquid: [['level', 0.3], ['x', 40], ['w', 20]],
  gauge: [['value', 0], ['x', 50], ['y', 31]],
  trail: [['x', 50], ['y', 31]],
};

function compileObject(o: SceneObject, names: ReadonlySet<string>): CompiledObject {
  const f: Fields = {};
  const ex = (v: unknown, fb: number) => safeExpr(v, fb, names);
  const rec = o as unknown as Record<string, unknown>;
  for (const [k, fb] of EXPR_KEYS[o.type] ?? []) f[k] = ex(rec[k], fb);
  if (o.type === 'field') {
    f.sx = ex(o.source?.[0], 50);
    f.sy = ex(o.source?.[1], 31);
  }
  if (o.type === 'particles') {
    const r = o.region ?? [];
    f.rx = ex(r[0], 20);
    f.ry = ex(r[1], 12);
    f.rw = ex(r[2], 60);
    f.rh = ex(r[3], 40);
  }
  return { obj: o, f };
}

export function buildModel(input: PartialSpec | LabSpec | null | undefined): LabModel {
  const spec = normalizeSpec(input);
  const names = new Set<string>(['input', 't', ...spec.controls.map((c) => c.id), ...spec.variables.map((v) => v.id)]);
  const vars = spec.variables.map((v) => ({ id: v.id, f: safeExpr(v.expr, 0, names) }));
  const scope: Scope = {};
  return {
    spec,
    objects: spec.scene.objects
      .filter((o) => o.type in EXPR_KEYS)
      .map((o) => {
        const co = compileObject(o, names);
        if (o.type === 'gauge' && o.digits === undefined && typeof o.value === 'string') {
          const same = spec.readouts.find((r) => typeof r.expr === 'string' && r.expr.replace(/\s+/g, '') === o.value.replace(/\s+/g, ''));
          if (same) co.digits = Math.max(0, Math.min(6, Math.round(same.digits ?? 1)));
        }
        return co;
      }),
    readouts: spec.readouts.map((r) => ({
      label: r.label,
      unit: r.unit ?? '',
      digits: Math.max(0, Math.min(6, Math.round(r.digits ?? 1))),
      f: safeExpr(r.expr, 0, names),
    })),
    evaluate(inputValue, controls, t) {
      scope.input = inputValue;
      scope.t = t;
      for (const c of spec.controls) scope[c.id] = controls[c.id] ?? c.value;
      for (const v of vars) scope[v.id] = v.f(scope);
      return scope;
    },
  };
}

/** Starting values for the on-screen controls. */
export function initialControls(spec: LabSpec): Record<string, number> {
  const out: Record<string, number> = {};
  for (const c of spec.controls) out[c.id] = typeof c.value === 'number' ? c.value : c.min;
  return out;
}

/** A readout value as text with its digits. */
export function formatValue(v: number, digits: number): string {
  if (!Number.isFinite(v)) return '-';
  const a = Math.abs(v);
  if (a >= 1e5) return v.toExponential(2);
  return v.toFixed(digits);
}
