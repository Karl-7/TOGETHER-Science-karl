import { useState } from 'react';
import { Button, Field, Input } from '../../../design';
import { useT } from '../../../i18n';
import { lessonMessages } from './messages';
import { ROLE_KEYS, loadNames, parseNames, saveNames, whoHas } from './turns';
import './lesson.css';

/** Names of the children and whose turn it is; the jobs move one child along each turn. */
export function TurnsPanel() {
  const t = useT(lessonMessages);
  const [names, setNames] = useState<string[]>(() => loadNames());
  const [text, setText] = useState(() => names.join(', '));
  const [turn, setTurn] = useState(0);

  const commit = (value: string) => {
    const next = parseNames(value);
    setNames(next);
    setTurn(0);
    saveNames(next);
  };

  return (
    <section className="hl-turns" aria-label={t('turns.title')}>
      <h3>
        {t('turns.title')}{' '}
        {names.length > 0 && <span className="hl-muted">{t('turns.now', { turn: turn + 1, name: whoHas(names, turn, 0) })}</span>}
      </h3>
      <Field label={t('turns.names')}>
        <Input
          type="text"
          value={text}
          placeholder={t('turns.placeholder')}
          onChange={(e) => setText(e.target.value)}
          onBlur={() => commit(text)}
          onKeyDown={(e) => e.key === 'Enter' && commit(text)}
        />
      </Field>
      {names.length > 0 && (
        <>
          <ol className="hl-roles">
            {ROLE_KEYS.map((k, j) => (
              <li key={k}>
                <b>{whoHas(names, turn, j)}</b> {t(`turns.role.${k}`)}
              </li>
            ))}
          </ol>
          <Button size="sm" onClick={() => setTurn(turn + 1)}>{t('turns.next')}</Button>
        </>
      )}
    </section>
  );
}
