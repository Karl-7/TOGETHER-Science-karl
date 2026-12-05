// The lab sheet beside a 3D chemistry experiment, laid out the way the PEP textbooks lay out a lab: aim, principle
// and equipment, the steps (the current one marked; it moves on when it is done in the scene), the observation and
// data table filled in from what happened, and at the end the conclusion, discussion and cautions. On a wide screen
// it is a column on the left; on a phone (`compact`) it is a card at the top with the current step, that opens to
// the whole sheet, and opens by itself when the conclusion arrives.
import { forwardRef, useEffect, useRef, useState, type ReactNode } from 'react';
import { useT } from '../../i18n';
import type { StepState } from './lesson';
import { lessonMessages } from './lessonMessages';
import './lesson.css';

export interface LessonStep {
  text: string;
  /** What was seen or noted while doing it, shown under it once there is something. */
  note?: string;
  state: StepState;
}

export interface LessonTable {
  head: readonly ReactNode[];
  rows: readonly (readonly ReactNode[])[];
  /** A last row set apart, e.g. the mean. */
  foot?: readonly ReactNode[];
}

export interface LessonPanelProps {
  title: string;
  aim: string;
  principle: string;
  equipment: string;
  steps: readonly LessonStep[];
  /** A line of observations above the table. */
  observation?: string;
  table: LessonTable;
  /** The conclusion, once the steps are done. */
  conclusion?: ReactNode;
  discussion: readonly string[];
  cautions: readonly string[];
  /** Buttons under the sheet (another run, start again). */
  actions?: ReactNode;
  compact: boolean;
}

export const LessonPanel = forwardRef<HTMLElement, LessonPanelProps>(function LessonPanel(p, ref) {
  const t = useT(lessonMessages);
  const current = p.steps.findIndex((s) => s.state === 'current');
  const started = p.steps.some((s) => s.state === 'done');
  const finished = p.conclusion !== undefined;
  // principle and equipment are open to read before the first step, then fold away to leave room for the data
  const [before, setBefore] = useState(true);
  useEffect(() => setBefore(!started), [started]);
  // on a phone the whole sheet opens when there is a conclusion to read
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(finished), [finished]);
  // and the conclusion is brought into view when it arrives
  const end = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = end.current;
    const box = el?.closest<HTMLElement>('.lesson-body, .lesson');
    if (finished && el && box) box.scrollTop += el.getBoundingClientRect().top - box.getBoundingClientRect().top - el.offsetHeight / 4;
  }, [finished, open, p.compact]);

  const step = current >= 0 ? p.steps[current]! : null;
  const sheet = (
    <>
      <section>
        <h3>{t('lesson.aim')}</h3>
        <p>{p.aim}</p>
      </section>
      <details open={before} onToggle={(e) => setBefore((e.currentTarget as HTMLDetailsElement).open)}>
        <summary>{t('lesson.before')}</summary>
        <h3>{t('lesson.principle')}</h3>
        <p>{p.principle}</p>
        <h3>{t('lesson.equipment')}</h3>
        <p>{p.equipment}</p>
      </details>
      <section>
        <h3>{t('lesson.steps')}</h3>
        <ol className="lesson-steps">
          {p.steps.map((s, k) => (
            <li key={k} className={s.state} aria-current={s.state === 'current' ? 'step' : undefined}>
              <span>{s.text}</span>
              {s.note && <small>{s.note}</small>}
            </li>
          ))}
        </ol>
      </section>
      <section>
        <h3>{t('lesson.data')}</h3>
        {p.observation && <p className="lesson-obs">{p.observation}</p>}
        <table className="lesson-table">
          <thead>
            <tr>
              {p.table.head.map((h, k) => (
                <th key={k} scope="col">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {p.table.rows.map((row, i) => (
              <tr key={i}>
                {row.map((c, k) => (
                  <td key={k}>{c}</td>
                ))}
              </tr>
            ))}
          </tbody>
          {p.table.foot && (
            <tfoot>
              <tr>
                {p.table.foot.map((c, k) => (
                  <td key={k}>{c}</td>
                ))}
              </tr>
            </tfoot>
          )}
        </table>
      </section>
      {finished && (
        <>
          <section ref={end} className="lesson-conclusion" role="status">
            <h3>{t('lesson.conclusion')}</h3>
            {p.conclusion}
          </section>
          <section>
            <h3>{t('lesson.discussion')}</h3>
            <ul>
              {p.discussion.map((d, k) => (
                <li key={k}>{d}</li>
              ))}
            </ul>
            <h3>{t('lesson.cautions')}</h3>
            <ul>
              {p.cautions.map((d, k) => (
                <li key={k}>{d}</li>
              ))}
            </ul>
          </section>
        </>
      )}
      {p.actions && <div className="lesson-actions">{p.actions}</div>}
    </>
  );

  if (!p.compact) {
    return (
      <aside ref={ref} className="lesson" aria-label={`${t('lesson.sheet')}: ${p.title}`}>
        <h2>{p.title}</h2>
        {sheet}
      </aside>
    );
  }
  return (
    <aside ref={ref} className={`lesson compact${open ? ' open' : ''}`} aria-label={`${t('lesson.sheet')}: ${p.title}`}>
      <button type="button" className="lesson-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
        <b>{step ? t('lesson.stepOf', { k: current + 1, n: p.steps.length }) : t('lesson.allDone')}</b>
        <span>{open ? t('lesson.close') : t('lesson.open')}</span>
      </button>
      {open ? (
        <div className="lesson-body">{sheet}</div>
      ) : (
        step && (
          <p className="lesson-now">
            {step.text}
            {step.note && <small>{step.note}</small>}
          </p>
        )
      )}
    </aside>
  );
});
