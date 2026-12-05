// The Creator plan: what it adds, and a switch to try it on this device.
import { Check, Sparkles } from 'lucide-react';
import { useCreatorStore } from './store';

const FEATURES = [
  'Describe a lab by voice or text and watch it build live',
  'Change any lab by asking, with undo for every step',
  'Save your labs and publish them to the community',
  'Remix any community lab into your own version',
];

export function CreatorPitch({ compact, onDone }: { compact?: boolean; onDone?: () => void }) {
  const setRole = useCreatorStore((s) => s.setRole);
  return (
    <section className={`pitch ${compact ? 'pitch--compact' : ''}`} aria-labelledby="pitch-title">
      <span className="pitch__badge">
        <Sparkles size={16} aria-hidden="true" />
        Creator
      </span>
      <h2 id="pitch-title" className="pitch__title">
        Build your own labs
      </h2>
      <p className="pitch__lead">Everyone can play every lab. Creators can make new ones.</p>
      <ul className="pitch__list">
        {FEATURES.map((f) => (
          <li key={f}>
            <Check size={18} aria-hidden="true" />
            {f}
          </li>
        ))}
      </ul>
      <button
        type="button"
        className="cr-btn cr-btn--primary cr-btn--lg"
        onClick={() => {
          setRole('creator');
          onDone?.();
        }}
      >
        Become a Creator
      </button>
      <p className="pitch__note">Preview: switches this device to the Creator role. No payment is taken.</p>
    </section>
  );
}
