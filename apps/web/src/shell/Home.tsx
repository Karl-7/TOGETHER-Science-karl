import { Component, lazy, Suspense, type ReactNode } from 'react';
import { ArrowRight } from 'lucide-react';
import { ButtonLink, Disclosure, EvidenceSwatch } from '../design';
import { common, useT } from '../i18n';
import { shellMessages } from './messages';
import { NeedList } from './TopBar';

export const HERO_EXPERIMENT = '/lab/mechanics.pendulum-period';
export const HERO_DEMO = `${HERO_EXPERIMENT}?demo=1`;

const HeroScene = lazy(() => import('./HeroScene'));

/**
 * Home: the instrument working (an interactive rehearsal preview), one sentence of value, one dominant action,
 * an honest way in without a kit, and what a measured run needs.
 */
export default function Home() {
  const t = useT(shellMessages);
  return (
    <main className="home">
      <section className="home-hero" aria-labelledby="home-title">
        <div className="home-hero__text">
          <h1 id="home-title" className="home-title">{t('home.title')}</h1>
          <p className="home-lede">{t('home.lede')}</p>
          <div className="home-actions">
            <ButtonLink to={HERO_EXPERIMENT} variant="primary" size="lg" iconEnd={<ArrowRight />} className="home-start">
              {t('home.start')}
            </ButtonLink>
            <ButtonLink to={HERO_DEMO} variant="secondary" size="lg" className="home-example">
              {t('home.example')}
            </ButtonLink>
          </div>
          <Disclosure summary={t('need.title')} className="home-need">
            <NeedList />
            <p className="home-need__nokit">{t('need.noKit')}</p>
          </Disclosure>
        </div>
        <HeroVisual />
      </section>
    </main>
  );
}

/** Live scene on rehearsal data, labelled as such. Falls back to a line drawing while loading or without WebGL. */
function HeroVisual() {
  return (
    <div className="home-visual">
      <SceneBoundary fallback={<PendulumFigure />}>
        <Suspense fallback={<PendulumFigure />}>
          <HeroScene />
        </Suspense>
      </SceneBoundary>
    </div>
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

/** Line drawing of an apparatus: a pendulum swinging past a distance sensor. Not data. */
function PendulumFigure() {
  const t = useT(shellMessages);
  const tc = useT(common);
  return (
    <figure className="home-figure">
      <div className="home-figure__art">
        <svg viewBox="0 0 400 360" role="img" aria-labelledby="fig-title" className="home-figure__svg">
          <title id="fig-title">{t('home.figureTitle')}</title>
          <line x1="120" y1="40" x2="280" y2="40" className="fig-ink" strokeWidth="3" strokeLinecap="round" />
          <path d="M 122 254.3 A 228 228 0 0 0 278 254.3" className="fig-faint" strokeDasharray="1.5 6" strokeLinecap="round" fill="none" />
          <g className="fig-swing">
            <line x1="200" y1="40" x2="200" y2="255" className="fig-ink" strokeWidth="1.25" />
            <circle cx="200" cy="268" r="14" className="fig-bob" />
          </g>
          <circle cx="200" cy="40" r="3.5" className="fig-fill" />
          <rect x="178" y="318" width="44" height="18" rx="4" className="fig-ink" fill="none" strokeWidth="1.5" />
          <circle cx="200" cy="318" r="2.5" className="fig-fill" />
          <path d="M 200 316 L 184 292 M 200 316 L 216 292" className="fig-faint" strokeDasharray="1.5 4" strokeLinecap="round" />
          <line x1="60" y1="336" x2="340" y2="336" className="fig-faint" strokeWidth="1" />
        </svg>
      </div>
      <figcaption className="home-figure__cap ts-evtag ts-evtag--illustrative">
        <EvidenceSwatch kind="illustrative" />
        <span className="ts-evtag__label">{tc('evidence.illustrative')}</span>
      </figcaption>
    </figure>
  );
}
