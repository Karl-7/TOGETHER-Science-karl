// Advanced: the whole manifest as YAML, shown only on request. Editing happens in a labelled text
// area with its own scroll; nothing changes until the text parses as a valid experiment.
import { useState } from 'react';
import { stringify } from 'yaml';
import { Button, Field, TextArea } from '../design';
import { useT } from '../i18n';
import { studioMessages } from './messages';
import type { Manifest } from './model';
import { exportYaml } from './PublishPanel';
import { readManifest } from './StartPanel';

export function YamlPanel({ m, onApply, onDirty }: { m: Manifest; onApply: (next: Manifest) => void; onDirty: (dirty: boolean) => void }) {
  const t = useT(studioMessages);
  const [text, setText] = useState<string>();
  const [error, setError] = useState<string>();
  const editing = text !== undefined;

  async function apply() {
    setError(undefined);
    try {
      const next = await readManifest(text ?? '');
      onApply(next);
      setText(undefined);
      onDirty(false);
    } catch (e) {
      setError(t('yaml.invalid', { reason: (e as Error).message }));
    }
  }

  return (
    <section className="st-yaml-wrap" aria-label={t('yaml.title')}>
      <div className="st-actions">
        {editing ? (
          <>
            <Button variant="primary" onClick={() => void apply()}>{t('yaml.apply')}</Button>
            <Button variant="quiet" onClick={() => { setText(undefined); setError(undefined); onDirty(false); }}>{t('yaml.cancel')}</Button>
          </>
        ) : (
          <>
            <Button onClick={() => { setText(stringify(m)); onDirty(true); }}>{t('yaml.edit')}</Button>
            <Button variant="quiet" onClick={() => exportYaml(m)}>{t('yaml.download')}</Button>
          </>
        )}
      </div>
      {error && <p className="st-bad" role="alert">{error}</p>}
      {editing ? (
        <Field label={t('yaml.editorLabel')}>
          <TextArea className="st-yaml st-mono" value={text} spellCheck={false} autoCapitalize="off" autoCorrect="off" onChange={(e) => setText(e.target.value)} />
        </Field>
      ) : (
        <pre className="st-yaml" tabIndex={0} aria-label={t('yaml.label')}>{stringify(m)}</pre>
      )}
    </section>
  );
}
