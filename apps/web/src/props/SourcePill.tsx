import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { connectBridge, connectSerial, webSerialAvailable } from './kitLink';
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
  const menu = useRef<HTMLDivElement>(null);
  const [up, setUp] = useState(false);
  const [linkError, setLinkError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', away); document.removeEventListener('keydown', esc); };
  }, [open]);

  useLayoutEffect(() => {
    if (!open || !root.current || !menu.current) return setUp(false);
    setUp(opensUp(root.current.getBoundingClientRect(), menu.current.getBoundingClientRect().height, clipBox(root.current)));
  }, [open]);

  const { options, canLink, single } = pillChoices(p.available, p.phoneSupported);
  const choose = async (s: PropSource) => {
    if (s === 'phone' && !p.available.includes('phone')) await p.requestPhone();
    p.select(s);
    setOpen(false);
  };
  const link = async () => {
    setLinkError(null);
    connectBridge();
    if (!webSerialAvailable()) return setOpen(false);
    try {
      await connectSerial();
      setOpen(false);
    } catch (e) {
      setLinkError(e instanceof Error ? e.message : String(e));
    }
  };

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
        <div className="props-pill-menu" ref={menu} data-up={up || undefined} role="group" aria-label={t('source.menu')}>
          {options.map((s) => (
            <button key={s} type="button" className="props-pill-opt" aria-pressed={s === p.source} onClick={() => void choose(s)}>
              {t(LABEL[s])}
            </button>
          ))}
          {canLink && (
            <button type="button" className="props-pill-opt props-pill-link" onClick={() => void link()}>
              {t('source.connect')}
            </button>
          )}
          {linkError && (
            <p className="props-pill-error" role="alert">
              {linkError}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * What the menu offers: the sources this quantity can come from now, and, with no board giving it yet, Connect board
 * (USB, or the bridge on this computer), so a lab never gets stuck on touch. `single`: nothing to choose, no menu.
 */
export function pillChoices(available: readonly PropSource[], phoneSupported: boolean) {
  const options = (['kit', 'phone', 'touch'] as const).filter((s) => (s === 'kit' ? available.includes('kit') : s === 'phone' ? phoneSupported : true));
  const canLink = !available.includes('kit');
  return { options: options as PropSource[], canLink, single: options.length < 2 && !canLink };
}

/** The menu opens upward when the room below the pill (to the edge of what clips it) is too short and above is longer. */
export function opensUp(pill: { top: number; bottom: number }, need: number, clip: { top: number; bottom: number }): boolean {
  const below = clip.bottom - pill.bottom;
  const above = pill.top - clip.top;
  return need > below && above > below;
}

/** The box that clips an element: its nearest ancestor that hides overflow, else the window. */
function clipBox(el: HTMLElement): { top: number; bottom: number } {
  for (let a = el.parentElement; a; a = a.parentElement) {
    const o = getComputedStyle(a);
    if (/(hidden|clip|auto|scroll)/.test(o.overflowY + o.overflow)) {
      const r = a.getBoundingClientRect();
      return { top: Math.max(0, r.top), bottom: Math.min(window.innerHeight, r.bottom) };
    }
  }
  return { top: 0, bottom: window.innerHeight };
}
