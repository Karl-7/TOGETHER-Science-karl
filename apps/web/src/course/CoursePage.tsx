import { Link, useParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { useT } from '../i18n';
import { shellMessages } from '../shell/messages';
import { CourseArt } from './CourseArt';
import { ExperimentCard } from './ExperimentCard';
import { catalogFor, courseById } from './catalog';
import './course.css';

export default function CoursePage() {
  const t = useT(shellMessages);
  const { courseId } = useParams();
  const course = courseById(courseId);
  if (!course) {
    return (
      <main className="page page--center">
        <h1 className="page__title">{t('course.none')}</h1>
        <Link className="bigbtn" to="/">{t('course.all')}</Link>
      </main>
    );
  }
  const items = catalogFor(course.id);
  const name = t(`course.${course.id}` as 'course.forces-fields');
  return (
    <main className="page course" data-course={course.id}>
      <header className="course__head">
        <Link to="/" className="roundback" aria-label={t('course.all')}>
          <ArrowLeft size={28} aria-hidden="true" />
        </Link>
        <h1 className="page__title">{name}</h1>
        <div className="course__art" aria-hidden="true"><CourseArt course={course.id} /></div>
      </header>
      <ul className="course__grid">
        {items.map((it, i) => (
          <li key={it.id}>
            <ExperimentCard item={it} number={i + 1} />
          </li>
        ))}
      </ul>
    </main>
  );
}
