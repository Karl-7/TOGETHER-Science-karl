import type { EvidenceClass, SceneBinding, Variable, VariableSource } from '@together/protocol';
import type { BindableTarget, BindingIssue, BindingValidation, SceneTemplate } from './types';
import { checkUnits } from './units';

const ALL: EvidenceClass[] = ['measured', 'derived', 'predicted', 'illustrative'];

/**
 * Evidence classes a source reference may honestly carry, by prefix.
 * A channel is an instrument reading; an analysis node computes from data; a model predicts;
 * `illustrative:` marks drawn or placeholder values. Under-claiming is allowed, over-claiming is not.
 */
export const SOURCE_EVIDENCE: Record<string, EvidenceClass[]> = {
  channel: ['measured', 'derived'],
  var: ALL,
  node: ['derived', 'predicted'],
  model: ['predicted', 'illustrative'],
  illustrative: ['illustrative'],
};

const VARIABLE_EVIDENCE: Record<VariableSource['kind'], EvidenceClass[]> = {
  channel: ['measured', 'derived'],
  manual: ['measured'],
  derived: ['derived'],
  model: ['predicted', 'illustrative'],
  condition: ['measured', 'illustrative'],
};

export function findTarget(template: SceneTemplate, id: string): BindableTarget | undefined {
  return template.targets.find((t) => t.id === id || t.aliases.includes(id));
}

export interface ValidateContext {
  /** Manifest variables, used to refine what a "var:" source may claim. */
  variables?: Variable[];
}

/** Evidence classes a source may carry, or null if the reference is not recognised. */
export function allowedEvidenceForSource(source: string, ctx: ValidateContext = {}): EvidenceClass[] | null {
  const idx = source.indexOf(':');
  if (idx <= 0 || idx === source.length - 1) return null;
  const prefix = source.slice(0, idx);
  const allowed = SOURCE_EVIDENCE[prefix];
  if (!allowed) return null;
  if (prefix === 'var' && ctx.variables) {
    const v = ctx.variables.find((x) => x.id === source.slice(idx + 1));
    if (v) return VARIABLE_EVIDENCE[v.source.kind] ?? allowed;
  }
  return allowed;
}

export function validateBinding(template: SceneTemplate, binding: SceneBinding, ctx: ValidateContext = {}): BindingValidation {
  const issues: BindingIssue[] = [];
  const err = (code: BindingIssue['code'], message: string) =>
    issues.push({ severity: 'error', code, target: binding.target, message });
  const warn = (code: BindingIssue['code'], message: string) =>
    issues.push({ severity: 'warning', code, target: binding.target, message });

  const target = findTarget(template, binding.target);
  if (!target) {
    err('UNKNOWN_TARGET', `"${binding.target}" is not a bindable target of ${template.id}. Targets: ${template.targets.map((t) => t.id).join(', ')}.`);
    return { ok: false, issues };
  }

  const units = checkUnits(binding.unit, target.unit);
  if (!units.ok) {
    if (units.reason === 'unknown-unit') err('UNKNOWN_UNIT', `Unit "${binding.unit}" is not recognised.`);
    else err('DIMENSION_MISMATCH', `"${target.id}" needs a ${target.quantity} (${target.unit}); "${binding.unit}" cannot be converted.`);
  }

  if (target.frame !== null) {
    if (binding.frame === undefined) warn('FRAME_ASSUMED', `No frame given; assuming "${target.frame}".`);
    else if (binding.frame !== target.frame) err('FRAME_MISMATCH', `"${target.id}" is expressed in the "${target.frame}" frame, not "${binding.frame}".`);
  }

  if (!target.allowedEvidence.includes(binding.evidence)) {
    err('EVIDENCE_NOT_ALLOWED', `"${target.id}" accepts ${target.allowedEvidence.join(' or ')} values, not ${binding.evidence}.`);
  }

  const sourceAllowed = allowedEvidenceForSource(binding.source, ctx);
  if (!sourceAllowed) {
    err('UNKNOWN_SOURCE', `Source "${binding.source}" must start with channel:, var:, node:, model: or illustrative:.`);
  } else if (!sourceAllowed.includes(binding.evidence)) {
    err('EVIDENCE_SOURCE_CONFLICT', `Source "${binding.source}" can only be labelled ${sourceAllowed.join(' or ')}, not ${binding.evidence}.`);
  }

  if (ctx.variables && binding.source.startsWith('var:')) {
    const v = ctx.variables.find((x) => x.id === binding.source.slice(4));
    if (!v) err('UNKNOWN_SOURCE', `Variable "${binding.source.slice(4)}" is not declared.`);
    else if (checkUnits(v.unit, binding.unit).ok === false) err('DIMENSION_MISMATCH', `Variable "${v.id}" is in ${v.unit}, binding says ${binding.unit}.`);
  }

  return { ok: !issues.some((i) => i.severity === 'error'), targetId: target.id, issues };
}

/** Validate a full binding list, also flagging two bindings that drive the same target. */
export function validateBindings(template: SceneTemplate, bindings: SceneBinding[], ctx: ValidateContext = {}): BindingValidation[] {
  const seen = new Set<string>();
  return bindings.map((b) => {
    const r = validateBinding(template, b, ctx);
    if (r.targetId) {
      if (seen.has(r.targetId)) {
        r.issues.push({ severity: 'error', code: 'DUPLICATE_TARGET', target: b.target, message: `"${r.targetId}" is already bound.` });
        r.ok = false;
      }
      seen.add(r.targetId);
    }
    return r;
  });
}

const RANK: Record<EvidenceClass, number> = { measured: 3, derived: 2, predicted: 1, illustrative: 0 };

/**
 * Evidence class of a value computed from several inputs: the weakest input wins, and any
 * computation over measured inputs is derived. A single untouched measured input stays measured.
 */
export function combineEvidence(inputs: EvidenceClass[], computed = true): EvidenceClass {
  if (inputs.length === 0) return 'illustrative';
  const weakest = inputs.reduce((a, b) => ((RANK[b] ?? 0) < (RANK[a] ?? 0) ? b : a));
  if (weakest === 'measured' && (computed || inputs.length > 1)) return 'derived';
  return weakest;
}
