import { Component, lazy, Suspense, type ReactNode } from 'react';
import { ArrowRight, CircleDashed, Play, Radio } from 'lucide-react';
import { ButtonLink, EvidenceSwatch } from '../design';
import { common, useLocale, useT } from '../i18n';
import { useStation } from '../state';
import { shellMessages } from './messages';

export const HERO_EXPERIMENT = '/lab/mechanics.pendulum-period';
export const HERO_DEMO = `${HERO_EXPERIMENT}?demo=1`;

const HeroScene = lazy(() => import('./HeroScene'));

const STEPS = [
  { title: 'home.step1' },
  { title: 'home.step2' },
  { title: 'home.step3', body: 'home.step3Body' },
] as const;

export default function Home() {
  const t = useT(shellMessages);
  return (
    <main className="home">
      <section className="home-hero" aria-labelledby="home-title">
        <div className="home-hero__text">
          <h1 id="home-title" className="home-title">
            <span>{t('home.title1')}</span> <span>{t('home.title2')}</span> <span>{t('home.title3')}</span>
          </h1>
          <p className="home-lede">{t('home.lede')}</p>
          <div className="home-actions">
            <ButtonLink to={HERO_EXPERIMENT} variant="primary" size="lg" iconEnd={<ArrowRight />}>
              {t('home.tryLive')}
            </ButtonLink>
            <ButtonLink to={HERO_DEMO} variant="secondary" size="lg" icon={<Play />}>
              {t('home.watch')}
            </ButtonLink>
          </div>
          <p className="home-links">
            <ButtonLink to="/library" variant="quiet" size="sm">{t('home.browse')}</ButtonLink>
            <ButtonLink to="/studio" variant="quiet" size="sm">{t('home.create')}</ButtonLink>
          </p>
          <StationHint />
        </div>
        <HeroVisual />
      </section>

      <section className="home-steps" aria-labelledby="home-how">
        <h2 id="home-how" className="home-eyebrow">{t('home.how')}</h2>
        <ol className="home-steps__list">
          {STEPS.map((s, i) => (
            <li key={s.title} className="home-step">
              <span className="home-step__n num" aria-hidden="true">{i + 1}</span>
              <h3 className="home-step__title">{t(s.title)}</h3>
              {'body' in s && <p className="home-step__body">{t(s.body)}</p>}
            </li>
          ))}
        </ol>
      </section>
    </main>
  );
}

function StationHint() {
  const t = useT(shellMessages);
  const { formatQuantity } = useLocale();
  const link = useStation((s) => s.link);
  const latest = useStation((s) => s.latest);
  const streaming = useStation((s) => s.streaming);
  if (link === 'probing') return <p className="home-hint" aria-live="polite">&nbsp;</p>;
  const connected = link === 'bridge' || link === 'feed';
  return (
    <p className="home-hint" data-connected={connected || undefined} aria-live="polite">
      <span className="home-hint__icon" aria-hidden="true">
        {connected ? <Radio size={16} /> : <CircleDashed size={16} />}
      </span>
      {connected ? (
        <>
          <span>{t('station.connectedLong')}</span>
          {latest && streaming && (
            <span className="home-hint__reading num">
              {latest.value === null ? t('station.noTarget') : formatQuantity(latest.value, latest.unit)}
            </span>
          )}
        </>
      ) : (
        <span>{t('station.explore')}</span>
      )}
    </p>
  );
}

/** Live scene on rehearsal data, labelled as such. Falls back to the line drawing while loading or without WebGL. */
function HeroVisual() {
  const t = useT(shellMessages);
  const tc = useT(common);
  return (
    <figure className="home-figure home-scene">
      <SceneBoundary fallback={<PendulumFigure />}>
        <Suspense fallback={<PendulumFigure />}>
          <HeroScene label={t('home.sceneAlt')} />
          <figcaption className="home-scene__cap">
            <span className="ts-source ts-source--synthetic-fixture ts-source--sm">
              <span className="ts-source__icon" aria-hidden="true"><CircleDashed size={13} /></span>
              <span className="ts-source__label">{tc('source.rehearsal')}</span>
            </span>
          </figcaption>
        </Suspense>
      </SceneBoundary>
    </figure>
  );
}

class SceneBoundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

/** Line drawing of the hero apparatus: a pendulum swinging past a distance sensor. Not data. */
function PendulumFigure() {
  const t = useT(shellMessages);
  const tc = useT(common);
  return (
    <div className="home-figure__art">
      <svg viewBox="0 0 400 360" role="img" aria-labelledby="fig-title" className="home-figure__svg">
        <title id="fig-title">{t('home.figureTitle')}</title>
        {/* support */}
        <line x1="120" y1="40" x2="280" y2="40" className="fig-ink" strokeWidth="3" strokeLinecap="round" />
        {/* swing path */}
        <path d="M 122 254.3 A 228 228 0 0 0 278 254.3" className="fig-faint" strokeDasharray="1.5 6" strokeLinecap="round" fill="none" />
        {/* pendulum */}
        <g className="fig-swing">
          <line x1="200" y1="40" x2="200" y2="255" className="fig-ink" strokeWidth="1.25" />
          <circle cx="200" cy="268" r="14" className="fig-bob" />
        </g>
        <circle cx="200" cy="40" r="3.5" className="fig-fill" />
        {/* sensor on the bench, looking up */}
        <rect x="178" y="318" width="44" height="18" rx="4" className="fig-ink" fill="none" strokeWidth="1.5" />
        <circle cx="200" cy="318" r="2.5" className="fig-fill" />
        <path d="M 200 316 L 184 292 M 200 316 L 216 292" className="fig-faint" strokeDasharray="1.5 4" strokeLinecap="round" />
        <line x1="60" y1="336" x2="340" y2="336" className="fig-faint" strokeWidth="1" />
      </svg>
      <span className="home-figure__cap ts-evtag ts-evtag--illustrative">
        <EvidenceSwatch kind="illustrative" />
        <span className="ts-evtag__label">{tc('evidence.illustrative')}</span>
      </span>
    </div>
  );
}
