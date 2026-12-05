// The Share button in an experiment page's glass bar: copy the page's link, or hand it to the system share sheet where
// copying is refused. The button says how it went for a moment.
import { useState } from 'react';
import { Check, Link2 } from 'lucide-react';
import { useT } from '../i18n';
import { creatorMessages } from './messages';

type Outcome = 'idle' | 'copied' | 'failed';

/** `url` gives the link to share (it may have to be built, e.g. a lab packed into it). */
export function ShareButton({ url, title }: { url: () => string | Promise<string>; title: string }) {
  const t = useT(creatorMessages);
  const [outcome, setOutcome] = useState<Outcome>('idle');
  const share = async () => {
    const link = await url();
    try {
      await navigator.clipboard.writeText(link);
      setOutcome('copied');
    } catch {
      try {
        await navigator.share?.({ title, url: link });
        setOutcome('idle');
        return;
      } catch {
        setOutcome('failed');
      }
    }
    window.setTimeout(() => setOutcome('idle'), 2200);
  };
  return (
    <button type="button" className="lv-btn lv-btn--label" onClick={() => void share()}>
      {outcome === 'copied' ? <Check size={18} strokeWidth={1.75} aria-hidden="true" /> : <Link2 size={18} strokeWidth={1.75} aria-hidden="true" />}
      <span className="lv-btn__text" aria-live="polite">
        {outcome === 'copied' ? t('player.copied') : outcome === 'failed' ? t('action.copyFailed') : t('player.share')}
      </span>
    </button>
  );
}
