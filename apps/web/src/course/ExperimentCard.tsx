import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { KIT_LABEL, KitIcon, isKitModule } from '../design/kitIcons';
import { useT } from '../i18n';
import { shellMessages } from '../shell/messages';
import { Safe, useOnScreen } from './Safe';
import type { CatalogItem } from './catalog';

/** Pictograms of the kit modules an experiment needs. Each has a visible short name beside it. */
export function NeedsRow({ needs, labels = true }: { needs: string[]; labels?: boolean }) {
  const t = useT(shellMessages);
  return (
    <ul className="needs" aria-label={t('course.needs')}>
      {needs.map((n) => (
        <li key={n} className="needs__item">
          <KitIcon id={n} size={32} decorative />
          {labels && <span>{isKitModule(n) ? KIT_LABEL[n] : n}</span>}
        </li>
      ))}
    </ul>
  );
}

/** A big card: looping mini picture on top, then name, goal and what you need. */
export function ExperimentCard({ item, number }: { item: CatalogItem; number?: number }) {
  const t = useT(shellMessages);
  const [ref, seen] = useOnScreen<HTMLDivElement>();
  const Card = item.entry?.Card;
  const body = (
    <>
      <div className="xcard__art" ref={ref}>
        {Card ? (
          <Safe>
            <Card playing={seen} />
          </Safe>
        ) : (
          <div className="xcard__soon" aria-hidden="true">
            <span className="xcard__dots"><i /><i /><i /></span>
          </div>
        )}
        {number !== undefined && <span className="xcard__num" aria-hidden="true">{number}</span>}
        {!Card && <span className="xcard__tag">{t('course.soon')}</span>}
      </div>
      <div className="xcard__body">
        <h3 className="xcard__title">{item.title}</h3>
        <p className="xcard__goal">{item.goal}</p>
        <NeedsRow needs={item.needs} />
      </div>
      {Card && (
        <span className="xcard__go" aria-hidden="true">
          <ArrowRight size={26} />
        </span>
      )}
    </>
  );
  return Card ? (
    <Link to={`/play/${item.id}`} className="xcard" aria-label={t('course.play', { name: item.title })}>
      {body}
    </Link>
  ) : (
    <div className="xcard xcard--soon" role="group" aria-label={`${item.title}. ${t('course.soon')}`}>
      {body}
    </div>
  );
}
