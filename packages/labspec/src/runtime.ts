/**
 * compileLab: turns a validated LabSpec into fast per-frame evaluation. Every expression is compiled once;
 * each frame, `scope()` computes the variables in order from the input, the controls and the time, and the
 * compiled scene and readout expressions read from that scope.
 */
import { compileExpr, type CompiledExpr, type Scope } from './expr';
import type { LabSpec } from './types';
import { labScopeNames } from './validate';

export interface LabRuntime {
  /** Names every expression may read. */
  readonly names: readonly string[];
  /** Starting control values, keyed by control id. */
  initialControls(): Record<string, number>;
  /** Compute the full scope (input, t, controls, variables) for one frame. The input is clamped to its range. */
  scope(input: number, controls: Readonly<Record<string, number>>, t: number): Record<string, number>;
  /** Compile (once, then cached) an expression of this lab. Invalid expressions evaluate to 0. */
  expr(src: string): CompiledExpr;
}

export function compileLab(spec: LabSpec): LabRuntime {
  const names = labScopeNames(spec);
  const nameSet = new Set(names);
  const cache = new Map<string, CompiledExpr>();
  const expr = (src: string): CompiledExpr => {
    let fn = cache.get(src);
    if (!fn) {
      try {
        fn = compileExpr(src, nameSet);
      } catch {
        fn = () => 0;
      }
      cache.set(src, fn);
    }
    return fn;
  };
  const vars = spec.variables.map((v) => ({ id: v.id, fn: expr(v.expr) }));
  const { min, max } = spec.input;

  return {
    names,
    initialControls: () => Object.fromEntries(spec.controls.map((c) => [c.id, c.value])),
    scope(input, controls, t) {
      const s: Record<string, number> = Object.create(null);
      s.input = Number.isFinite(input) ? Math.min(max, Math.max(min, input)) : min;
      s.t = Number.isFinite(t) ? t : 0;
      for (const c of spec.controls) {
        const v = Object.prototype.hasOwnProperty.call(controls, c.id) ? controls[c.id] : c.value;
        s[c.id] = typeof v === 'number' && Number.isFinite(v) ? Math.min(c.max, Math.max(c.min, v)) : c.value;
      }
      for (const v of vars) s[v.id] = v.fn(s as Scope);
      return s;
    },
    expr,
  };
}
