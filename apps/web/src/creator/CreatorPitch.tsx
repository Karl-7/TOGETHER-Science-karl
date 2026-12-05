// The Creator plan, in one line, and a switch to try it on this device.
import { Button } from '../design';
import { useT } from '../i18n';
import { creatorMessages } from './messages';
import { useCreatorStore } from './store';

export function CreatorPitch({ compact, onDone }: { compact?: boolean; onDone?: () => void }) {
  const t = useT(creatorMessages);
  const setRole = useCreatorStore((s) => s.setRole);
  return (
    <section className={`pitch ${compact ? 'pitch--compact' : ''}`} aria-labelledby={compact ? undefined : 'pitch-title'}>
      {!compact && (
        <h1 id="pitch-title" className="pitch__title">
          {t('pitch.title')}
        </h1>
      )}
      <p className="pitch__lead">{t('pitch.lead')}</p>
      <div className="pitch__go">
        <Button
          variant="primary"
          size={compact ? 'md' : 'lg'}
          onClick={() => {
            setRole('creator');
            onDone?.();
          }}
        >
          {t('pitch.go')}
        </Button>
        <span className="pitch__note">{t('pitch.note')}</span>
      </div>
    </section>
  );
}
