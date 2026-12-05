import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import { KIT_LABEL, KitIcon, isKitModule, type KitModuleId } from '../design/kitIcons';
import { useT } from '../i18n';
import { shellMessages } from '../shell/messages';
import { courseMessages } from './messages';
import { Safe, useOnScreen } from './Safe';
import type { CatalogItem } from './catalog';

/** The kit module an id refers to, also for variants such as `scd40_air_quality`. */
export function kitModule(id: string): KitModuleId | undefined {
  if (isKitModule(id)) return id;
  return (Object.keys(KIT_LABEL) as KitModuleId[]).find((k) => id.startsWith(`${k}_`));
}

export const kitName = (id: string) => {
  const m = kitModule(id);
  return m ? KIT_LABEL[m] : id;
};

/** Quiet tags naming the kit modules an experiment uses, each with its pictogram. */
export function NeedsRow({ needs }: { needs: string[] }) {
  const t = useT(courseMessages);
  return (
    <ul className="needs" aria-label={t('uses')}>
      {needs.map((n) => (
        <li key={n} className="needs__item">
          <KitIcon id={kitModule(n) ?? n} size={14} decorative />
          <span>{kitName(n)}</span>
        </li>
      ))}
    </ul>
  );
}

const canHover = () => typeof window !== 'undefined' && window.matchMedia('(hover: hover) and (pointer: fine)').matches;

/** Adds `data-shown` the first time the element scrolls into view, for the staggered entrance. */
function useReveal<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (typeof IntersectionObserver === 'undefined') {
      el.dataset.shown = '';
      return;
    }
    const io = new IntersectionObserver(([e]) => {
      if (e?.isIntersecting) {
        el.dataset.shown = '';
        io.disconnect();
      }
    }, { rootMargin: '0px 0px -8% 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return ref;
}

/**
 * One full-width list row: live preview, name, prompt, what it uses, and a chevron. With a mouse the preview
 * plays while the row is hovered or focused; on touch screens it plays while on screen.
 */
export function ExperimentRow({ item, index = 0 }: { item: CatalogItem; index?: number }) {
  const t = useT(shellMessages);
  const [ref, seen] = useOnScreen<HTMLDivElement>();
  const li = useReveal<HTMLLIElement>();
  const [hover, setHover] = useState(false);
  const [mouse] = useState(canHover);
  const Card = item.entry?.Card;
  const playing = seen && (!mouse || hover);
  const on = () => setHover(true);
  const off = () => setHover(false);
  const body = (
    <>
      <div className="xrow__media" ref={ref}>
        {Card ? (
          <Safe>
            <Card playing={playing} />
          </Safe>
        ) : (
          <div className="xrow__soon" aria-hidden="true" />
        )}
      </div>
      <div className="xrow__text">
        <h2 className="xrow__title">
          {item.title}
          {!Card && <span className="xrow__badge">{t('course.soon')}</span>}
        </h2>
        {item.prompt && <p className="xrow__prompt">{item.prompt}</p>}
        <NeedsRow needs={item.needs} />
      </div>
      {Card && <ChevronRight className="xrow__go" size={18} strokeWidth={1.5} aria-hidden="true" />}
    </>
  );
  // `xcard` stays on the link as a stable hook for end-to-end tests.
  return (
    <li ref={li} className="xlist__item" style={{ '--i': index } as CSSProperties}>
      {Card ? (
        <Link
          to={`/play/${item.id}`}
          className="xrow xcard"
          aria-label={t('course.play', { name: item.title })}
          onPointerEnter={on}
          onPointerLeave={off}
          onFocus={on}
          onBlur={off}
        >
          {body}
        </Link>
      ) : (
        <div className="xrow xrow--soon" role="group" aria-label={`${item.title}. ${t('course.soon')}`}>
          {body}
        </div>
      )}
    </li>
  );
}
