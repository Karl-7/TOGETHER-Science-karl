// The lesson side of a lab experiment: predict first, what to do and the science, whose turn it is, and how
// a class shares its few boards.
import { LessonPanel, PredictPanel, RotationPanel, TurnsPanel } from './lesson';
import type { LabPlan } from './presets';

/** The current value of a named readout, undefined until the engine shows it as a finite number. */
export type Readout = (label: string) => number | undefined;

export function LessonSide({ plan, readout }: { plan: LabPlan; readout: Readout }) {
  return (
    <aside className="ho-side" aria-label="Lesson">
      {plan.predict && <PredictPanel predict={plan.predict} read={readout} />}
      <LessonPanel preset={plan} />
      <TurnsPanel />
      <details>
        <summary>Sharing the boards</summary>
        <RotationPanel />
      </details>
    </aside>
  );
}
