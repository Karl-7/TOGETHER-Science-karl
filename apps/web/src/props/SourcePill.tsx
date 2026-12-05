import { useEffect, useRef, useState } from 'react';
import type { PropKind, PropSource } from './types';
import { useProp } from './useProp';
import { usePropsStore } from './store';
import { useT } from '../i18n';
import { propsMessages } from './messages';
import './props.css';

const LABEL: Record<PropSource, 'source.kit' | 'source.phone' | 'source.touch'> = { kit: 'source.kit', phone: 'source.phone', touch: 'source.touch' };

/**
 * Says what is driving the experiment. Tap to choose another source. Describes `kind`, or the
 * most recently mounted prop when no kind is given.
 */
export function SourcePill({ kind, className }: { kind?: PropKind; className?: string }) {
  const newest = usePropsStore((s) => s.active[s.active.length - 1]);
  const k = kind ?? newest;
  if (!k) return null;
  return <Pill kind={k} className={className} />;
}

function Pill({ kind, className }: { kind: PropKind; className?: string }) {
  const t = useT(propsMessages);
  const p = useProp(kind);
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', away); document.removeEventListener('keydown', esc); };
  }, [open]);

  const options: PropSource[] = ['kit', 'phone', 'touch'].filter((s) => {
    if (s === 'kit') return p.available.includes('kit');
    if (s === 'phone') return p.phoneSupported;
    return true;
  }) as PropSource[];
  const choose = async (s: PropSource) => {
    if (s === 'phone' && !p.available.includes('phone')) await p.requestPhone();
    p.select(s);
    setOpen(false);
  };
  const single = options.length < 2;

  return (
    <div className={`props-pill-wrap ${className ?? ''}`} ref={root}>
      <button
        type="button"
        className={`props-pill props-pill--${p.source}`}
        aria-haspopup={single ? undefined : 'true'}
        aria-expanded={single ? undefined : open}
        disabled={single}
        onClick={() => setOpen((o) => !o)}
      >
        <span className="props-pill-dot" aria-hidden="true" />
        {t(LABEL[p.source])}
      </button>
      {open && (
        <div className="props-pill-menu" role="group" aria-label={t('source.menu')}>
          {options.map((s) => (
            <button key={s} type="button" className="props-pill-opt" aria-pressed={s === p.source} onClick={() => void choose(s)}>
              {t(LABEL[s])}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
