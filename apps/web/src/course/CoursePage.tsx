import { Link, useParams } from 'react-router-dom';
import { ChevronLeft } from 'lucide-react';
import { ButtonLink, useReveal } from '../design';
import { useT } from '../i18n';
import { shellMessages } from '../shell/messages';
import { AreaStrip } from './AreaStrip';
import { ExperimentRow } from './ExperimentRow';
import { catalogFor, courseById } from './catalog';
import { courseMessages } from './messages';
import './course.css';

export default function CoursePage() {
  const t = useT(shellMessages);
  const tc = useT(courseMessages);
  const { courseId } = useParams();
  const course = courseById(courseId);
  const listRef = useReveal<HTMLUListElement>();
  if (!course) {
    return (
      <main className="page page--center course-missing">
        <p className="ts-eyebrow">{tc('eyebrow')}</p>
        <h1 className="course__title">{t('course.none')}</h1>
        <ButtonLink to="/" variant="secondary">{t('course.all')}</ButtonLink>
      </main>
    );
  }
  const items = catalogFor(course.id);
  const name = t(`course.${course.id}` as 'course.forces-fields');
  return (
    <main className="page course" data-course={course.id}>
      <header className="course__head">
        <Link to="/" className="course__crumb">
          <ChevronLeft size={16} strokeWidth={1.75} aria-hidden="true" />
          {tc('eyebrow')}
        </Link>
        <h1 className="course__title">{name}</h1>
        <p className="course__desc">{tc(`desc.${course.id}` as 'desc.forces-fields')}</p>
      </header>
      <div className="course__strip">
        <AreaStrip course={course.id} />
      </div>
      <ul className="xlist" ref={listRef}>
        {items.map((it, i) => (
          <ExperimentRow key={it.id} item={it} index={i} />
        ))}
      </ul>
    </main>
  );
}
