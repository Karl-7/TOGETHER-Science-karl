/**
 * The quality gate. Every new or edited lab that validates is checked against the shared Lab Standard
 * (`checkLabQuality` in @together/labspec). A lab with error-severity issues, or a score under QUALITY_MIN_SCORE,
 * gets one repair round: the model sees the lab and the issues and answers with a patch.
 */
import { checkLabQuality, compileExprInfo, labScopeNames, LAB_STANDARD, type LabSpec, type QualityIssue, type QualityReport } from '@together/labspec';
import type { PepEntry } from './pep/library';

export type { QualityIssue, QualityReport } from '@together/labspec';

/** Checks a finished lab against the Lab Standard. */
export type QualityChecker = (spec: LabSpec) => QualityReport;

/** A lab scoring under this gets a repair round even without error-severity issues. */
export const QUALITY_MIN_SCORE = 85;
/** At most this many issues go to the model in one repair round, errors first. */
export const MAX_REPAIR_ISSUES = 20;

/** The shared Lab Standard check. */
export const standardCheck = (): QualityChecker => (spec) => checkLabQuality(spec);

/** The points of the Lab Standard, in order. */
export const LAB_STANDARD_ITEMS = LAB_STANDARD;

export const hasErrors = (r: QualityReport) => r.issues.some((i) => i.severity === 'error');

/** True when a report calls for the repair round. */
export const needsRepair = (r: QualityReport) => hasErrors(r) || r.score < QUALITY_MIN_SCORE;

/** The issues to send in a repair round: errors first, then warnings. */
export function issuesToFix(r: QualityReport): QualityIssue[] {
  const rank = (i: QualityIssue) => (i.severity === 'error' ? 0 : 1);
  return [...r.issues].sort((a, b) => rank(a) - rank(b)).slice(0, MAX_REPAIR_ISSUES);
}

// ---------------------------------------------------------------------------------------------
// Textbook coverage: a lab built from a textbook experiment carries out every textbook step, in order, and its
// textbook section names the lab's input, control or variable for the experiment's variables. All decided by code
// from the lab's own `textbook` section and expressions.
// ---------------------------------------------------------------------------------------------

export const TEXTBOOK_CHECK = { id: 'textbook', label: 'Follows the textbook' } as const;

export interface TextbookCoverage {
  issues: QualityIssue[];
  /** Share of the textbook's requirements the lab meets, 0..1: each textbook step, and each variable it has. */
  met: number;
}

/** The names each variable's expression reads, followed through earlier variables. */
function dependsOn(spec: LabSpec): Map<string, Set<string>> {
  const scope = labScopeNames(spec);
  const deps = new Map<string, Set<string>>();
  for (const v of spec.variables) {
    let names: string[] = [];
    try {
      names = compileExprInfo(v.expr, scope).names;
    } catch {
      /* an expression that does not parse reads nothing */
    }
    const all = new Set<string>();
    for (const n of names) {
      all.add(n);
      for (const m of deps.get(n) ?? []) all.add(m);
    }
    deps.set(v.id, all);
  }
  return deps;
}

const readsName = (expr: string, name: string, scope: string[]) => {
  try {
    return compileExprInfo(expr, scope).names.includes(name);
  } catch {
    return false;
  }
};

export function checkTextbookCoverage(spec: LabSpec, entry: PepEntry): TextbookCoverage {
  const issues: QualityIssue[] = [];
  const add = (code: string, path: string, message: string, fix: string) => issues.push({ code, severity: 'error', path, message, fix });
  const n = entry.steps.length;
  const v = entry.variables;
  const required = n + (v.independent ? 1 : 0) + (v.dependent ? 1 : 0);
  const tb = spec.textbook;
  if (!tb) {
    add('textbook', '/textbook', `The lab does not show how it follows the textbook experiment ${entry.title.en}.`, `Add /textbook with id "${entry.id}", steps covering textbook steps 1 to ${n} in order, independent, dependent and adapted.`);
    return { issues, met: 0 };
  }
  let met = 0;

  // Steps: every textbook step is carried out, and in the textbook's order.
  const numbers = tb.steps.map((s) => s.step).filter((k) => k > 0);
  entry.steps.forEach((s, i) => {
    if (numbers.includes(i + 1)) met++;
    else add('textbook-step', '/textbook/steps', `The procedure leaves out textbook step ${i + 1}: ${s.en}`, `Add a step { text, step: ${i + 1} } to /textbook/steps after the steps for textbook step ${i}, saying how the student does it with this lab.`);
  });
  let last = 0;
  const outOfOrder = tb.steps.findIndex((s) => {
    if (s.step === 0) return false;
    if (s.step < last) return true;
    last = s.step;
    return false;
  });
  if (outOfOrder >= 0) add('textbook-order', `/textbook/steps/${outOfOrder}`, 'The procedure does not follow the textbook order.', 'Reorder /textbook/steps so the textbook step numbers never go down.');
  const tooHigh = tb.steps.findIndex((s) => s.step > n);
  if (tooHigh >= 0) add('textbook-step', `/textbook/steps/${tooHigh}`, `Step ${tooHigh + 1} names textbook step ${tb.steps[tooHigh]!.step}, but the textbook has ${n}.`, `Set its step to the textbook step it carries out (1 to ${n}), or 0 for a step of the lab's own.`);

  // Variables: the independent one is what the student changes (the input, time or a control); the dependent one is
  // what the lab computes from it (or the board measures), shown by a readout.
  const controls = spec.controls.map((c) => c.id);
  const independentOk = tb.independent === 'input' || tb.independent === 't' || controls.includes(tb.independent);
  if (v.independent) {
    if (independentOk) met++;
    else add('textbook-independent', '/textbook/independent', `The lab does not say which of its inputs is the textbook's independent variable, ${v.independent.en}.`, `Set /textbook/independent to "input", "t" or the id of the control that sets ${v.independent.en}${controls.length ? ` (controls: ${controls.join(', ')})` : ''}; add that control if the lab has none.`);
  }
  if (v.dependent) {
    const scope = labScopeNames(spec);
    const variable = spec.variables.some((x) => x.id === tb.dependent);
    const problems: string[] = [];
    if (tb.dependent !== 'input' && !variable) problems.push(`/textbook/dependent is not "input" or a variable id`);
    if (variable && independentOk && !dependsOn(spec).get(tb.dependent)?.has(tb.independent)) problems.push(`${tb.dependent} does not change with ${tb.independent}`);
    if ((tb.dependent === 'input' || variable) && !spec.readouts.some((r) => readsName(r.expr, tb.dependent, scope))) problems.push(`no readout shows ${tb.dependent}`);
    if (problems.length === 0) met++;
    else add('textbook-dependent', '/textbook/dependent', `The lab does not measure the textbook's dependent variable, ${v.dependent.en}: ${problems.join('; ')}.`, `Compute ${v.dependent.en} in a variable that follows the independent variable, name it in /textbook/dependent, and show it in a readout.`);
  }

  // A lab read from a board sensor says which textbook instrument the sensor stands in for.
  if (spec.input.kind !== 'touch' && !tb.adapted) {
    issues.push({ code: 'textbook-adapted', severity: 'warning', path: '/textbook/adapted', message: 'The lab does not say which textbook instrument the board sensor stands in for.', fix: `Write /textbook/adapted: one sentence naming the ${spec.input.kind} sensor and the textbook instrument it replaces.` });
  }
  return { issues, met: required ? met / required : 1 };
}

/**
 * The Lab Standard report with the textbook check added as one more check, weighted like the average check: the
 * score becomes the mean of the old score over its checks and the share of textbook requirements met.
 */
export function withTextbookCoverage(report: QualityReport, coverage: TextbookCoverage): QualityReport {
  const n = report.checks.length;
  const passed = coverage.issues.every((i) => i.severity !== 'error');
  return {
    ...report,
    score: Math.round((report.score * n + 100 * coverage.met) / (n + 1)),
    checks: [...report.checks, { ...TEXTBOOK_CHECK, passed }],
    issues: [...coverage.issues, ...report.issues],
  };
}
