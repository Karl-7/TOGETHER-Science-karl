// The lesson side of a lab experiment: what to do, the science, what to think about. A plain stand-in so the
// experiment is usable now; the lesson panels in ./lesson (LessonPanel, PredictPanel, TurnsPanel, RotationPanel)
// take this place when they land.
import { useEffect, useState } from 'react';
import type { LabPlan } from './presets';

/** The current value of a named readout, undefined until the engine shows it as a finite number. */
export type Readout = (label: string) => number | undefined;

/** How often the prediction's live value is refreshed, ms: the board screen's rate (four a second). */
const REFRESH_MS = 250;

export function LessonSide({ plan, readout }: { plan: LabPlan; readout: Readout }) {
  return (
    <aside className="ho-side" aria-label="Lesson">
      <h2 className="ho-side__title">{plan.title}</h2>
      {plan.summary && <p>{plan.summary}</p>}
      {plan.honesty && <p className="ho-honesty">{plan.honesty}</p>}
      {plan.predict && <Predict plan={plan} readout={readout} />}
      <Section title="Do it" items={plan.steps} ordered />
      {plan.explanation && (
        <>
          <h3>The science</h3>
          <p>{plan.explanation}</p>
        </>
      )}
      <Section title="Think about it" items={plan.questions} />
    </aside>
  );
}

function Section({ title, items, ordered }: { title: string; items: string[]; ordered?: boolean }) {
  if (!items.length) return null;
  const List = ordered ? 'ol' : 'ul';
  return (
    <>
      <h3>{title}</h3>
      <List>
        {items.map((s, i) => (
          <li key={i}>{s}</li>
        ))}
      </List>
    </>
  );
}

function Predict({ plan, readout }: { plan: LabPlan; readout: Readout }) {
  const q = plan.predict!;
  const [now, setNow] = useState<number | undefined>(undefined);
  useEffect(() => {
    const t = setInterval(() => setNow(readout(q.read)), REFRESH_MS);
    return () => clearInterval(t);
  }, [readout, q.read]);
  return (
    <div className="ho-predict">
      <h3>Predict first</h3>
      <p>{q.ask}</p>
      <p className="ho-muted">
        {q.read}: {now === undefined ? 'not measured yet' : `${now.toLocaleString()} ${q.unit}`}
      </p>
    </div>
  );
}
