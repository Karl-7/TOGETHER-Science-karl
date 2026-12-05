// The Creator plan, in one line, and a switch to try it on this device.
import { Button } from '../design';
import { useCreatorStore } from './store';

export function CreatorPitch({ compact, onDone }: { compact?: boolean; onDone?: () => void }) {
  const setRole = useCreatorStore((s) => s.setRole);
  return (
    <section className={`pitch ${compact ? 'pitch--compact' : ''}`} aria-labelledby={compact ? undefined : 'pitch-title'}>
      {!compact && (
        <>
          <p className="pitch__eyebrow">Creator</p>
          <h1 id="pitch-title" className="pitch__title">
            Build your own labs
          </h1>
        </>
      )}
      <p className="pitch__lead">Describe a lab. Watch it appear. Share it.</p>
      <div className="pitch__go">
        <Button
          variant="primary"
          size={compact ? 'md' : 'lg'}
          onClick={() => {
            setRole('creator');
            onDone?.();
          }}
        >
          Become a Creator
        </Button>
        <span className="pitch__note">Preview, no payment</span>
      </div>
    </section>
  );
}
