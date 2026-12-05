// Every lab anyone can play: published labs, featured labs and the starter course pack.
import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Plus, Star } from 'lucide-react';
import { ButtonLink } from '../design';
import { COURSES, EXPERIENCES } from '../experiences/registry';
import { LabGallery } from './LabGallery';
import { LabPreview } from './engine/LabCanvas';
import { communityItems, sortItems, useCreatorStore, type CommunityLab, type SavedLab } from './store';
import { useT } from '../i18n';
import { shellMessages } from '../shell/messages';
import { creatorMessages } from './messages';
import './gallery.css';

export default function CommunityPage() {
  const t = useT(creatorMessages);
  const ts = useT(shellMessages);
  const role = useCreatorStore((s) => s.role);
  const mine = useCreatorStore((s) => s.mine);

  return (
    <main className="lb-page">
      <header className="lb-head">
        <div className="lb-head__text">
          <h1 className="lb-head__title">{ts('nav.community')}</h1>
          <p className="lb-head__lead">{t('community.lead')}</p>
          {role === 'creator' ? (
            <ButtonLink to="/create" variant="primary" icon={<Plus size={16} strokeWidth={1.75} />}>
              {t('community.newLab')}
            </ButtonLink>
          ) : (
            <ButtonLink to="/create" variant="secondary">
              {t('pitch.go')}
            </ButtonLink>
          )}
        </div>
        <Spotlight />
      </header>

      {role === 'creator' && mine.length > 0 && <MyLabs labs={mine} />}

      <LabGallery />

      <section className="lb-section" aria-labelledby="courses-title">
        <h2 id="courses-title" className="lb-eyebrow">
          {t('gallery.starter')}
        </h2>
        <ul className="lb-links">
          {COURSES.map((c) => {
            const n = EXPERIENCES.filter((e) => e.course === c.id).length;
            return (
              <li key={c.id}>
                <Link to={`/course/${c.id}`} className="lb-link" style={{ ['--ac' as string]: c.accent }}>
                  <span className="lb-link__dot" aria-hidden="true" />
                  <span className="lb-link__name">{ts(`course.${c.id}` as 'course.forces-fields')}</span>
                  <span className="lb-link__meta tnum">{n === 1 ? ts('home.count1') : ts('home.count', { n: String(n) })}</span>
                  <ArrowRight className="lb-link__arrow" size={16} strokeWidth={1.75} aria-hidden="true" />
                </Link>
              </li>
            );
          })}
        </ul>
      </section>
    </main>
  );
}

/** The most starred lab, running live beside the page title. */
function Spotlight() {
  const t = useT(creatorMessages);
  const published = useCreatorStore((s) => s.published);
  const votes = useCreatorStore((s) => s.votes);
  const server = useCreatorStore((s) => s.server);
  const remote = useCreatorStore((s) => s.remote);
  const top = useMemo(
    () => sortItems(communityItems({ published, votes, server, remote }), 'votes').find((i): i is CommunityLab => i.kind === 'lab'),
    [published, votes, server, remote],
  );
  if (!top) return null;
  const href = `/lab/${encodeURIComponent(top.id)}`;
  return (
    <figure className="lb-spot">
      <Link to={href} className="lb-spot__media" tabIndex={-1} aria-hidden="true">
        <LabPreview spec={top.spec} />
      </Link>
      <figcaption className="lb-spot__cap">
        <Link to={href} className="lb-spot__title">
          {top.title}
        </Link>
        {top.votes > 0 && (
          <span className="lb-spot__stars tnum" aria-label={top.votes === 1 ? t('community.stars1') : t('community.stars', { n: String(top.votes) })}>
            <Star size={14} strokeWidth={1.75} aria-hidden="true" />
            {top.votes}
          </span>
        )}
      </figcaption>
    </figure>
  );
}

function MyLabs({ labs }: { labs: SavedLab[] }) {
  const t = useT(creatorMessages);
  return (
    <section className="lb-section lb-section--mine" aria-labelledby="mine-title">
      <h2 id="mine-title" className="lb-eyebrow">
        {t('community.mine')}
      </h2>
      <ul className="lb-links">
        {labs.map((l) => (
          <li key={l.spec.id}>
            <Link to={`/lab/${encodeURIComponent(l.spec.id)}`} className="lb-link">
              <span className="lb-link__name">{l.spec.title}</span>
              <span className="lb-link__meta">{t(`topic.${l.spec.topic}`)}</span>
              <ArrowRight className="lb-link__arrow" size={16} strokeWidth={1.75} aria-hidden="true" />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
