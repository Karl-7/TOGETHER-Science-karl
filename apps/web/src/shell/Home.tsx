import { Fragment, lazy, Suspense, useLayoutEffect, useRef, useState, type ComponentType, type CSSProperties, type PointerEvent } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, ChevronRight } from 'lucide-react';
import { COURSES, EXPERIENCES, experiencesIn, type CourseId, type ExperienceEntry } from '../experiences/registry';
import { CourseArt } from '../course/CourseArt';
import { Safe, useOnScreen } from '../course/Safe';
import { courseCount } from '../course/catalog';
import { ButtonLink } from '../design';
import { useT } from '../i18n';
import { shellMessages } from './messages';
import '../course/course.css';
import './home.css';

/** The 3D hero scene, loaded on demand. Found by glob so Home still builds while the scene is absent. */
type SceneModule = { default: ComponentType<{ className?: string }>; HeroFallback?: ComponentType };
const loadScene = Object.values(import.meta.glob<SceneModule>('./hero/HeroScene.tsx'))[0];
const HeroScene = loadScene ? lazy(loadScene) : null;
const HeroSceneFallback = loadScene
  ? lazy(() => loadScene().then((m) => ({ default: m.HeroFallback ?? (() => null) })))
  : null;

/** Labs the hero can preview when there is no 3D scene, one per area, in this order. Missing ids are skipped. */
const PREVIEW_IDS = ['magnets', 'see-sound', 'careful-pour', 'earthquake'];

/** The lab whose still reads best at thumbnail size, where it is not the area's first lab. */
const THUMB_IDS: Partial<Record<CourseId, string>> = { 'mixing-matter': 'melt-and-boil' };

const delay = (i: number) => ({ '--i': i }) as CSSProperties;

/** Home: a hero with a live scene, the starter areas as an indexed list, then community and creator. */
export default function Home() {
  const t = useT(shellMessages);
  const ref = useReveal<HTMLElement>();
  return (
    <main className="home" ref={ref}>
      <Hero />
      <section aria-labelledby="home-starter" className="home-starter home-wrap">
        <h2 id="home-starter" className="home-h2" data-reveal="">{t('home.starter')}</h2>
        <ol className="home-areas">
          {COURSES.map((c, i) => (
            <AreaRow key={c.id} course={c.id} index={i + 1} />
          ))}
        </ol>
      </section>
      <div className="home-more home-wrap">
        <section aria-labelledby="home-community" className="home-more__col" data-reveal="" style={delay(0)}>
          <h2 id="home-community" className="home-more__title">
            <Link to="/community" className="home-more__link">
              {t('home.communityTitle')} <ArrowRight size={22} strokeWidth={1.5} aria-hidden="true" />
            </Link>
          </h2>
          <p className="home-more__body">{t('home.communityBody')}</p>
        </section>
        <section aria-labelledby="home-create" className="home-more__col" data-reveal="" style={delay(1)}>
          <h2 id="home-create" className="home-more__title">
            <Link to="/create" className="home-more__link">
              {t('home.createTitle')} <ArrowRight size={22} strokeWidth={1.5} aria-hidden="true" />
            </Link>
          </h2>
          <p className="home-more__body">{t('home.createBody')}</p>
        </section>
      </div>
    </main>
  );
}

/**
 * Scroll reveal: children marked `data-reveal` rise into place the first time they come on screen.
 * Content stays visible without script; the hidden start state applies only once the observer is running.
 */
function useReveal<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  useLayoutEffect(() => {
    const root = ref.current;
    if (!root || typeof IntersectionObserver === 'undefined') return;
    const items = Array.from(root.querySelectorAll<HTMLElement>('[data-reveal]'));
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          (e.target as HTMLElement).dataset.reveal = 'in';
          io.unobserve(e.target);
        }
      },
      { rootMargin: '0px 0px -8% 0px', threshold: 0.12 },
    );
    root.dataset.revealReady = '';
    items.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, []);
  return ref;
}

function canWebGL() {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') ?? c.getContext('webgl'));
  } catch {
    return false;
  }
}

function Hero() {
  const t = useT(shellMessages);
  const [webgl] = useState(() => (typeof document === 'undefined' ? false : canWebGL()));
  const words = t('home.headline').split(' ');
  return (
    <section className="hero" aria-labelledby="home-title" data-scene={HeroScene ? '3d' : 'lab'}>
      <div className="hero__copy home-wrap">
        <h1 id="home-title" className="hero__title">
          {words.map((w, i) => (
            <Fragment key={i}>
              {i > 0 && ' '}
              <span className="hero__word">
                <span style={delay(i)}>{w}</span>
              </span>
            </Fragment>
          ))}
        </h1>
        <div className="hero__aside">
          <p className="hero__sub">{t('home.sub')}</p>
          <div className="hero__ctas">
            <ButtonLink to="/community" variant="primary">{t('home.explore')}</ButtonLink>
            <ButtonLink to="/create" variant="secondary">{t('home.createLink')}</ButtonLink>
          </div>
        </div>
      </div>
      {HeroScene ? (
        <div className="hero__scene">
          <Safe fallback={<LabPreview />}>
            <Suspense fallback={<div className="hero__wait" aria-hidden="true" />}>
              {webgl || !HeroSceneFallback ? <HeroScene className="hero__canvas" /> : <HeroSceneFallback />}
            </Suspense>
          </Safe>
        </div>
      ) : (
        <LabPreview />
      )}
    </section>
  );
}

/** A running lab, edge to edge, with a choice of labs to preview and a link into the one showing. */
function LabPreview() {
  const t = useT(shellMessages);
  const previews = PREVIEW_IDS.map((id) => EXPERIENCES.find((e) => e.id === id)).filter((e): e is ExperienceEntry => !!e);
  const [pick, setPick] = useState(0);
  const featured = previews[pick] ?? EXPERIENCES[0];
  return (
    <figure className="hero__media">
      <div className="hero__frame home-wrap">
        <Stage key={featured?.id ?? 'art'} entry={featured} />
        {featured && (
          <Link to={`/play/${featured.id}`} className="hero__chip" aria-label={t('course.play', { name: featured.title })}>
            {t('home.openLab')} <ArrowRight size={16} strokeWidth={1.75} aria-hidden="true" />
          </Link>
        )}
      </div>
      {featured && (
        <figcaption className="hero__caption home-wrap">
          {previews.length > 1 ? (
            <div className="hero__picks" role="group" aria-label={t('home.preview')}>
              {previews.map((e, i) => (
                <button key={e.id} type="button" className="hero__pick" aria-pressed={i === pick} onClick={() => setPick(i)}>
                  {e.title}
                </button>
              ))}
            </div>
          ) : (
            <span className="hero__now">{featured.title}</span>
          )}
          <Link to={`/play/${featured.id}`} className="home-link hero__open" aria-label={t('course.play', { name: featured.title })}>
            {t('home.openLab')} <ArrowRight size={16} strokeWidth={1.75} aria-hidden="true" />
          </Link>
        </figcaption>
      )}
    </figure>
  );
}

/** The running lab. Falls back to the course drawing if the lab cannot draw. */
function Stage({ entry }: { entry?: ExperienceEntry }) {
  const [ref, seen] = useOnScreen<HTMLAnchorElement>();
  const Card = entry?.Card;
  const fallback = <StageArt course={entry?.course ?? 'forces-fields'} />;
  return (
    <Link to={entry ? `/play/${entry.id}` : '/course/forces-fields'} className="hero__stage" ref={ref} tabIndex={-1} aria-hidden="true">
      {Card ? (
        <Safe fallback={fallback}>
          <Card playing={seen} />
        </Safe>
      ) : (
        fallback
      )}
    </Link>
  );
}

function StageArt({ course }: { course: CourseId }) {
  return (
    <div className="hero__art" data-course={course}>
      <CourseArt course={course} />
    </div>
  );
}

/** One starter area: a still from one of its labs (it plays on hover), the name, its labs and a count. */
function AreaRow({ course, index }: { course: CourseId; index: number }) {
  const t = useT(shellMessages);
  const [active, setActive] = useState(false);
  const labs = experiencesIn(course);
  const lead = labs.find((e) => e.id === THUMB_IDS[course]) ?? labs[0];
  const Card = lead?.Card;
  const n = courseCount(course);
  const name = t(`course.${course}` as 'course.forces-fields');
  const on = () => setActive(true);
  const off = () => setActive(false);
  // The highlight follows the pointer across the row.
  const track = (e: PointerEvent<HTMLAnchorElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    e.currentTarget.style.setProperty('--mx', `${e.clientX - r.left}px`);
    e.currentTarget.style.setProperty('--my', `${e.clientY - r.top}px`);
  };
  return (
    <li data-reveal="" style={delay(index)}>
      <Link
        to={`/course/${course}`}
        className="home-area"
        data-course={course}
        onPointerEnter={on}
        onPointerLeave={off}
        onPointerMove={track}
        onFocus={on}
        onBlur={off}
      >
        <span className="home-area__thumb" aria-hidden="true">
          {Card ? (
            <Safe fallback={<CourseArt course={course} />}>
              <Card playing={active} />
            </Safe>
          ) : (
            <CourseArt course={course} />
          )}
        </span>
        <span className="home-area__text">
          <span className="home-area__name">{name}</span>
          {labs.length > 0 && <span className="home-area__labs">{labs.map((e) => e.title).join(' · ')}</span>}
        </span>
        <span className="home-area__count">{n === 1 ? t('home.count1') : t('home.count', { n })}</span>
        <ChevronRight className="home-area__go" size={18} strokeWidth={1.5} aria-hidden="true" />
      </Link>
    </li>
  );
}
