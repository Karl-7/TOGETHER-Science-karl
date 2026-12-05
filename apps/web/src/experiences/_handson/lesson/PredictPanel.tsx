import { useState } from 'react';
import { Button, Field, Input } from '../../../design';
import { useT } from '../../../i18n';
import { lessonMessages } from './messages';
import { describeDifference, makeTrial, parsePrediction, withUnit, type Trial } from './predict';
import type { LessonPredict } from './types';
import './lesson.css';

export interface PredictPanelProps {
  predict: LessonPredict;
  /** The live readout with this label (`predict.read`), or undefined while it has not appeared. */
  read: (label: string) => number | undefined;
  /** Decimals for showing the readout and the difference; the number as it is when omitted. */
  digits?: number;
}

/** Write a prediction, lock it, then record each trial beside it. */
export function PredictPanel({ predict, read, digits }: PredictPanelProps) {
  const t = useT(lessonMessages);
  const [text, setText] = useState('');
  const [locked, setLocked] = useState<number | null>(null);
  const [trials, setTrials] = useState<Trial[]>([]);
  const [message, setMessage] = useState<'' | 'predict.afterLock' | 'predict.needNumber' | 'predict.noReading' | 'predict.recorded'>('');

  const lock = () => {
    const v = parsePrediction(text);
    if (v === null) return setMessage('predict.needNumber');
    setLocked(v);
    setMessage('predict.afterLock');
  };

  const record = () => {
    if (locked === null) return;
    const trial = makeTrial(trials.length + 1, locked, read(predict.read));
    if (!trial) return setMessage('predict.noReading');
    setTrials([...trials, trial]);
    setMessage('predict.recorded');
  };

  const again = () => {
    setLocked(null);
    setText('');
    setMessage('');
  };

  return (
    <section className="hl-predict" aria-label={t('predict.title')}>
      <h3>{t('predict.title')}</h3>
      <p>{predict.ask}</p>
      {locked === null ? (
        <form
          className="hl-row"
          onSubmit={(e) => {
            e.preventDefault();
            lock();
          }}
        >
          <Field label={t('predict.label')} hideLabel unit={predict.unit}>
            <Input type="number" step="any" inputMode="decimal" value={text} onChange={(e) => setText(e.target.value)} />
          </Field>
          <Button type="submit" variant="primary">{t('predict.lock')}</Button>
        </form>
      ) : (
        <p className="hl-locked">{t('predict.locked', { value: withUnit(locked, predict.unit) })}</p>
      )}
      <div className="hl-row">
        <Button disabled={locked === null} onClick={record}>{t('predict.record')}</Button>
        {locked !== null && <Button size="sm" variant="quiet" onClick={again}>{t('predict.again')}</Button>}
      </div>
      <p className="hl-muted" role="status">{message && t(message)}</p>
      {trials.length > 0 && (
        <table className="hl-book">
          <thead>
            <tr>
              <th scope="col">{t('predict.trial')}</th>
              <th scope="col">{t('predict.predicted')}</th>
              <th scope="col">{t('predict.measured')}</th>
              <th scope="col">{t('predict.difference')}</th>
            </tr>
          </thead>
          <tbody>
            {trials.map((tr) => (
              <tr key={tr.n}>
                <td>{tr.n}</td>
                <td className="tnum">{withUnit(tr.predicted, predict.unit)}</td>
                <td className="tnum">{withUnit(tr.measured, predict.unit, digits)}</td>
                <td className="tnum">{describeDifference(tr, predict.unit, digits)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
