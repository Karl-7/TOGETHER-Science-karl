/**
 * The quality gate. Every new or edited lab that validates is checked against the shared Lab Standard
 * (`checkLabQuality` in @together/labspec). A lab with error-severity issues, or a score under QUALITY_MIN_SCORE,
 * gets one repair round: the model sees the lab and the issues and answers with a patch.
 */
import { checkLabQuality, LAB_STANDARD, type LabSpec, type QualityIssue, type QualityReport } from '@together/labspec';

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
