import { useState } from 'react';
import { Field, Input } from '../../../design';
import { useT } from '../../../i18n';
import { groupCount, rotation } from './classroom';
import { lessonMessages } from './messages';
import './lesson.css';

const labels = (n: number, make: (i: number) => string) => Array.from({ length: n }, (_, i) => make(i + 1));

/** Sharing few boards among many groups: which groups measure and which predict, round by round. */
export function RotationPanel() {
  const t = useT(lessonMessages);
  const [children, setChildren] = useState('');
  const [size, setSize] = useState('');
  const [boardsText, setBoardsText] = useState('');
  const [minutesText, setMinutesText] = useState('');

  const count = groupCount(+children, +size);
  const boardCount = Math.floor(+boardsText);
  const minutes = +minutesText;
  const rounds =
    count && boardCount >= 1
      ? rotation(labels(count, (n) => t('rotation.group', { n })), labels(boardCount, (n) => t('rotation.board', { n })))
      : [];

  const plural = (kind: 'groups' | 'boardsCount' | 'rounds', n: number) => t(`rotation.${kind}.${n === 1 ? 'one' : 'other'}`, { n });
  const total = Math.round(rounds.length * minutes * 10) / 10;

  const input = (label: string, value: string, set: (v: string) => void, min: number, step: string) => (
    <Field label={label}>
      <Input type="number" min={min} step={step} value={value} onChange={(e) => set(e.target.value)} />
    </Field>
  );

  return (
    <section className="hl-rotation" aria-label={t('rotation.title')}>
      <h3>{t('rotation.title')}</h3>
      <p className="hl-muted">{t('rotation.help')}</p>
      <div className="hl-row">
        {input(t('rotation.children'), children, setChildren, 1, '1')}
        {input(t('rotation.size'), size, setSize, 1, '1')}
        {input(t('rotation.boards'), boardsText, setBoardsText, 1, '1')}
        {input(t('rotation.minutes'), minutesText, setMinutesText, 0, 'any')}
      </div>
      {rounds.length > 0 && (
        <>
          <p>
            {t('rotation.summary', {
              groups: plural('groups', count),
              boards: plural('boardsCount', boardCount),
              rounds: plural('rounds', rounds.length),
              time: minutes > 0 ? t('rotation.time', { minutes: total }) : '',
            })}
          </p>
          <table className="hl-rotation__table">
            <thead>
              <tr>
                <th />
                {rounds.map((r) => <th key={r.round} scope="col">{t('rotation.round', { n: r.round })}</th>)}
              </tr>
            </thead>
            <tbody>
              {rounds[0]!.slots.map((slot, i) => (
                <tr key={slot.group}>
                  <th scope="row">{slot.group}</th>
                  {rounds.map((r) => {
                    const board = r.slots[i]!.board;
                    return (
                      <td key={r.round} className={board ? 'hl-measures' : 'hl-predicts'}>
                        {board ? t('rotation.measures', { board }) : t('rotation.predicts')}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </section>
  );
}
