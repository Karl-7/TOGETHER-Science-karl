// The star in an experiment page's glass bar: one shared count for featured labs, starter experiments and published
// labs (store.star), with the small pop when it is given.
import { useEffect, useState } from 'react';
import { Star } from 'lucide-react';
import { useT } from '../i18n';
import { creatorMessages } from './messages';
import { Count } from './LabGallery';
import { useCreatorStore } from './store';
import './gallery.css';

/** `id` is the star key (a lab id, or starter:<experience id>); `count` overrides the stored shared count. */
export function StarButton({ id, title, count }: { id: string; title: string; count?: number }) {
  const t = useT(creatorMessages);
  const voted = useCreatorStore((s) => !!s.votes[id]);
  const shared = useCreatorStore((s) => s.shared[id]);
  const star = useCreatorStore((s) => s.star);
  const [pop, setPop] = useState(0);
  useEffect(() => {
    const s = useCreatorStore.getState();
    if (s.serverStatus === 'idle') void s.loadServer();
  }, []);
  const stars = count ?? shared ?? (voted ? 1 : 0);
  return (
    <button
      type="button"
      className="lv-btn lv-btn--count lv-star lb-star"
      aria-pressed={voted}
      aria-label={t(voted ? 'gallery.unstar' : 'gallery.star', { title })}
      data-pop={pop > 0 || undefined}
      onClick={() => {
        if (!voted) setPop((n) => n + 1);
        void star(id);
      }}
    >
      <span key={pop} className="lb-star__icon" aria-hidden="true">
        <Star size={18} strokeWidth={1.75} fill={voted ? 'currentColor' : 'none'} />
      </span>
      {stars > 0 && (
        <span aria-hidden="true">
          <Count value={stars} />
        </span>
      )}
    </button>
  );
}
