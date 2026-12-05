import { Fragment, lazy, Suspense, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, ChevronRight } from 'lucide-react';
import { COURSES, experiencesIn, type CourseId } from '../experiences/registry';
import { CourseArt } from '../course/CourseArt';
import { Safe } from '../course/Safe';
import { courseCount } from '../course/catalog';
import { ButtonLink, revealStyle, useReveal } from '../design';
import { useT } from '../i18n';
import { shellMessages } from './messages';
import { HeroFallback } from './hero/HeroFallback';
import '../course/course.css';
import './home.css';

/** The 3D hero scene (three.js) loads on demand; its still drawing shows meanwhile and cross-fades into it. */
const HeroScene = lazy(() => import('./hero/HeroScene'));

/** The lab whose still reads best at thumbnail size, where it is not the area's first lab. */
const THUMB_IDS: Partial<Record<CourseId, string>> = { 'mixing-matter': 'melt-and-boil' };

/** Home: a hero with a live scene, the starter areas as an indexed list, then community and creator. */
export default function Home() {
  const t = useT(shellMessages);
  const ref = useReveal<HTMLElement>();
  return (
    <main className="home" ref={ref}>
      <Hero />
      <section aria-labelledby="home-starter" className="home-starter home-wrap">
        <h2 id="home-starter" className="home-h2 reveal">{t('home.starter')}</h2>
        <ol className="home-areas">
          {COURSES.map((c, i) => (
            <AreaRow key={c.id} course={c.id} index={i + 1} />
          ))}
        </ol>
      </section>
      <div className="home-more home-wrap">
        <section aria-labelledby="home-community" className="home-more__col reveal" style={revealStyle(0)}>
          <h2 id="home-community" className="home-more__title">
            <Link to="/community" className="home-more__link">
              {t('home.communityTitle')} <ArrowRight size={22} strokeWidth={1.5} aria-hidden="true" />
            </Link>
          </h2>
          <p className="home-more__body">{t('home.communityBody')}</p>
        </section>
        <section aria-labelledby="home-create" className="home-more__col reveal" style={revealStyle(1)}>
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

/** The scene's renderer needs WebGL2; without it the still drawing stays and three.js is never fetched. */
function canWebGL2() {
  try {
    return !!document.createElement('canvas').getContext('webgl2');
  } catch {
    return false;
  }
}

function Hero() {
  const t = useT(shellMessages);
  const [webgl] = useState(() => (typeof document === 'undefined' ? false : canWebGL2()));
  const words = t('home.headline').split(' ');
  return (
    <section className="hero" aria-labelledby="home-title">
      <div className="hero__copy home-wrap">
        <h1 id="home-title" className="hero__title">
          {words.map((w, i) => (
            <Fragment key={i}>
              {i > 0 && ' '}
              <span className="hero__word">
                <span className="text-gradient" style={revealStyle(i)}>{w}</span>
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
      <div className="hero__scene">
        {webgl ? (
          <Safe fallback={<HeroFallback className="hero__canvas" />}>
            <Suspense fallback={<HeroFallback className="hero__canvas" />}>
              <HeroScene className="hero__canvas" />
            </Suspense>
          </Safe>
        ) : (
          <HeroFallback className="hero__canvas" />
        )}
      </div>
    </section>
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
  return (
    <li className="reveal" style={revealStyle(index)}>
      <Link
        to={`/course/${course}`}
        className="home-area spot"
        data-course={course}
        onPointerEnter={on}
        onPointerLeave={off}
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
