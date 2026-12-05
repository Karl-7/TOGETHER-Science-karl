import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { COURSES, EXPERIENCES } from '../experiences/registry';
import { CourseArt } from '../course/CourseArt';
import { Safe, useOnScreen } from '../course/Safe';
import { courseCount } from '../course/catalog';
import { useT } from '../i18n';
import { shellMessages } from './messages';
import '../course/course.css';

/** Home: a hero with one live experiment, the starter courses, then community and creator entry points. */
export default function Home() {
  const t = useT(shellMessages);
  return (
    <main className="home">
      <Hero />
      <section aria-labelledby="home-courses" className="home__courses">
        <h2 id="home-courses" className="home__label">{t('home.starter')}</h2>
        <ul className="tiles">
          {COURSES.map((c) => {
            const n = courseCount(c.id);
            const name = t(`course.${c.id}` as 'course.forces-fields');
            return (
              <li key={c.id}>
                <Link to={`/course/${c.id}`} className="tile" data-course={c.id} aria-label={t('course.open', { name })}>
                  <span className="tile__art" aria-hidden="true"><CourseArt course={c.id} /></span>
                  <span className="tile__name">{name}</span>
                  <span className="tile__count">{n === 1 ? t('course.count1') : t('course.count', { n })}</span>
                  <span className="tile__go" aria-hidden="true"><ArrowRight size={24} /></span>
                </Link>
              </li>
            );
          })}
        </ul>
      </section>
      <section className="home__strip" aria-label={t('nav.community')}>
        <div className="home__panel">
          <h2>{t('home.communityTitle')}</h2>
          <p>{t('home.communityBody')}</p>
          <Link to="/community" className="home__link">{t('home.communityLink')} <ArrowRight size={16} aria-hidden="true" /></Link>
        </div>
        <div className="home__panel">
          <h2>{t('home.createTitle')}</h2>
          <p>{t('home.createBody')}</p>
          <Link to="/create" className="home__link">{t('home.createLink')} <ArrowRight size={16} aria-hidden="true" /></Link>
        </div>
      </section>
    </main>
  );
}

function Hero() {
  const t = useT(shellMessages);
  const [ref, seen] = useOnScreen<HTMLAnchorElement>();
  const featured = EXPERIENCES.find((e) => e.id === 'magnets') ?? EXPERIENCES[0];
  const Card = featured?.Card;
  const target = featured ? `/play/${featured.id}` : '/course/forces-fields';
  return (
    <section className="hero" aria-labelledby="home-title">
      <div className="hero__copy">
        <h1 id="home-title" className="hero__title">{t('home.headline')}</h1>
        <p className="hero__sub">{t('home.sub')}</p>
        <div className="hero__ctas">
          <Link to="/community" className="bigbtn bigbtn--hero">{t('home.explore')}</Link>
          <Link to="/create" className="bigbtn bigbtn--ghost">{t('home.createLink')}</Link>
        </div>
      </div>
      <Link to={target} className="hero__stage" ref={ref} aria-label={featured ? featured.title : t('home.courses')} tabIndex={-1}>
        {Card ? (
          <Safe fallback={<HeroArt />}>
            <Card playing={seen} />
          </Safe>
        ) : (
          <HeroArt />
        )}
      </Link>
    </section>
  );
}

/** Stand-in picture while no stage is registered: two magnets and their bending field. */
function HeroArt() {
  return (
    <div className="hero__art" data-course="forces-fields" aria-hidden="true">
      <CourseArt course="forces-fields" />
    </div>
  );
}
