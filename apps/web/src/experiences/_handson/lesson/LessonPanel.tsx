import type { ReactNode } from 'react';
import { Button } from '../../../design';
import { useT } from '../../../i18n';
import { lessonMessages } from './messages';
import type { LessonPreset, LessonReagent } from './types';
import './lesson.css';

export interface LessonPanelProps {
  preset: LessonPreset;
}

const CHANNELS = ['lights', 'motor', 'speaker', 'screen', 'page'] as const;
type Channel = (typeof CHANNELS)[number];
const isChannel = (c: string): c is Channel => (CHANNELS as readonly string[]).includes(c);

/** The lesson text: what to do, what to look for, the science, questions, pitfalls. Printable on its own. */
export function LessonPanel({ preset }: LessonPanelProps) {
  const t = useT(lessonMessages);
  const reagents = preset.reagents ?? [];
  const taken = new Set(reagents.map((r) => `button${r.button}`));
  const otherControls = (preset.controls ?? []).filter((c) => !taken.has(c.control));
  const design = preset.design;

  const controlName = (control: string): string => {
    const m = /^button(\d+)$/.exec(control);
    if (m) return t('control.button', { n: Number(m[1]) });
    return control === 'knob' ? t('control.knob') : control;
  };

  const list = (title: string, items: readonly string[] | undefined, ordered: boolean): ReactNode => {
    if (!items?.length) return null;
    const Tag = ordered ? 'ol' : 'ul';
    return (
      <section className="hl-section">
        <h3>{title}</h3>
        <Tag>{items.map((s, i) => <li key={i}>{s}</li>)}</Tag>
      </section>
    );
  };

  return (
    <article className="hl-lesson" aria-label={preset.title}>
      <div className="hl-lesson__head">
        <h2>{preset.title}</h2>
        <Button className="hl-noprint" size="sm" onClick={() => window.print()}>{t('lesson.print')}</Button>
      </div>
      {preset.summary && <p>{preset.summary}</p>}
      {preset.honesty && (
        <p className="hl-honesty"><strong>{t('lesson.honesty')}. </strong>{preset.honesty}</p>
      )}
      {design && (
        <section className="hl-section">
          <dl className="hl-facts">
            <dt>{t('lesson.goal')}</dt><dd>{design.goal}</dd>
            <dt>{t('lesson.realLab')}</dt><dd>{design.real_lab}</dd>
            <dt>{t('lesson.boardIs')}</dt><dd>{design.board_is}</dd>
          </dl>
        </section>
      )}
      {list(t('lesson.setup'), preset.setup, true)}
      {preset.hands && (
        <section className="hl-section">
          <h3>{t('lesson.hands')}</h3>
          <p>{preset.hands}</p>
        </section>
      )}
      {(reagents.length > 0 || otherControls.length > 0) && (
        <section className="hl-section">
          <h3>{t('lesson.controls')}</h3>
          <dl className="hl-facts">
            {reagents.map((r) => (
              <Reagent key={r.button} reagent={r} label={controlName(`button${r.button}`)} />
            ))}
            {otherControls.map((c) => (
              <div key={c.control} className="hl-facts__row">
                <dt>{controlName(c.control)}</dt>
                <dd>{c.role}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}
      {design ? (
        <section className="hl-section">
          <h3>{t('lesson.stepBeside')}</h3>
          <table className="hl-steps">
            <thead>
              <tr>
                <th scope="col">{t('lesson.step')}</th>
                <th scope="col">{t('lesson.realLab')}</th>
                <th scope="col">{t('lesson.onBoard')}</th>
              </tr>
            </thead>
            <tbody>
              {design.steps.map((s, i) => (
                <tr key={i}>
                  <td><span className="hl-steps__n">{i + 1}.</span> {s.step}</td>
                  <td>{s.real}</td>
                  <td>
                    <ul className="hl-feedback">
                      {s.feedback.map((f, j) => (
                        <li key={j}>
                          <b>{isChannel(f.channel) ? t(`channel.${f.channel}`) : f.channel}</b> {f.show}
                        </li>
                      ))}
                    </ul>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ) : (
        list(t('lesson.steps'), preset.steps, true)
      )}
      {preset.explanation && (
        <section className="hl-section">
          <h3>{t('lesson.science')}</h3>
          <p>{preset.explanation}</p>
        </section>
      )}
      {list(t('lesson.questions'), preset.questions, false)}
      {list(t('lesson.pitfalls'), preset.pitfalls, false)}
    </article>
  );
}

function Reagent({ reagent, label }: { reagent: LessonReagent; label: string }) {
  return (
    <div className="hl-facts__row">
      <dt>{label}</dt>
      <dd>
        <i className="hl-swatch" style={{ background: reagent.flame_color ?? reagent.color }} aria-hidden="true" />
        {reagent.name}
      </dd>
    </div>
  );
}
