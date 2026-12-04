import { ArrowRight, CircleDashed, Radio } from 'lucide-react';
import { ButtonLink, EvidenceTag } from '../design';
import { useStation } from '../state';

export const HERO_EXPERIMENT = '/lab/mechanics.pendulum-period';

const STEPS = [
  { title: 'Plug in an instrument' },
  { title: 'Run a real experiment' },
  { title: 'Share it as a package', body: 'Any classroom can install and run it.' },
];

export default function Home() {
  return (
    <main className="home">
      <section className="home-hero" aria-labelledby="home-title">
        <div className="home-hero__text">
          <h1 id="home-title" className="home-title">
            <span>Real experiments.</span> <span>Real measurements.</span> <span>Every classroom.</span>
          </h1>
          <p className="home-lede">
            Students predict, measure a real object, and test the result against a model.
          </p>
          <div className="home-actions">
            <ButtonLink to={HERO_EXPERIMENT} variant="primary" size="lg" iconEnd={<ArrowRight />}>
              Start the pendulum experiment
            </ButtonLink>
            <div className="home-actions__secondary">
              <ButtonLink to="/library" variant="secondary">Browse experiments</ButtonLink>
              <ButtonLink to="/studio" variant="quiet">Create an experiment</ButtonLink>
            </div>
          </div>
          <StationHint />
        </div>
        <PendulumFigure />
      </section>

      <section className="home-steps" aria-labelledby="home-how">
        <h2 id="home-how" className="home-eyebrow">How it works</h2>
        <ol className="home-steps__list">
          {STEPS.map((s, i) => (
            <li key={s.title} className="home-step">
              <span className="home-step__n num" aria-hidden="true">{i + 1}</span>
              <h3 className="home-step__title">{s.title}</h3>
              {s.body && <p className="home-step__body">{s.body}</p>}
            </li>
          ))}
        </ol>
      </section>
    </main>
  );
}

function StationHint() {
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
          <span>Instrument connected</span>
          {latest && streaming && (
            <span className="home-hint__reading num">
              {latest.value === null ? 'no target in range' : `${latest.value} ${latest.unit}`}
            </span>
          )}
        </>
      ) : (
        <span>Explore in rehearsal mode.</span>
      )}
    </p>
  );
}

/** Line drawing of the hero apparatus: a pendulum swinging past a distance sensor. Not data. */
function PendulumFigure() {
  return (
    <figure className="home-figure">
      <svg viewBox="0 0 400 360" role="img" aria-labelledby="fig-title" className="home-figure__svg">
        <title id="fig-title">A pendulum swinging past a distance sensor</title>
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
      <figcaption className="home-figure__cap">
        <EvidenceTag kind="illustrative" />
      </figcaption>
    </figure>
  );
}
