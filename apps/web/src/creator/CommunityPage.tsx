// Every lab anyone can play: published labs, featured labs and the starter course pack.
import { Link } from 'react-router-dom';
import { ArrowRight, Plus } from 'lucide-react';
import { COURSES, EXPERIENCES } from '../experiences/registry';
import { LabGallery, TOPIC_LABEL } from './LabGallery';
import { useCreatorStore, type SavedLab } from './store';
import './creator.css';

export default function CommunityPage() {
  const role = useCreatorStore((s) => s.role);
  const mine = useCreatorStore((s) => s.mine);

  return (
    <main className="cm">
      <header className="cm-head">
        <div>
          <h1 className="cm-title">Community labs</h1>
          <p className="cm-lead">Hands-on labs anyone can play with the kit, a phone or touch.</p>
        </div>
        {role === 'creator' ? (
          <Link to="/create" className="cr-btn cr-btn--primary">
            <Plus size={18} aria-hidden="true" />
            New lab
          </Link>
        ) : (
          <Link to="/create" className="cr-btn cr-btn--secondary">
            Become a Creator
          </Link>
        )}
      </header>

      {role === 'creator' && mine.length > 0 && <MyLabs labs={mine} />}

      <LabGallery />

      <section className="cm-courses" aria-labelledby="courses-title">
        <h2 id="courses-title">Starter course pack</h2>
        <ul className="cm-course-list">
          {COURSES.map((c) => (
            <li key={c.id}>
              <Link to={`/course/${c.id}`} className="cm-course" style={{ ['--ac' as string]: c.accent }}>
                <span className="cm-course__dot" aria-hidden="true" />
                <span className="cm-course__name">{c.title}</span>
                <span className="cm-course__count">{EXPERIENCES.filter((e) => e.course === c.id).length} labs</span>
                <ArrowRight size={18} aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}

function MyLabs({ labs }: { labs: SavedLab[] }) {
  return (
    <section className="cm-mine" aria-labelledby="mine-title">
      <h2 id="mine-title">My labs</h2>
      <ul className="cm-mine__list">
        {labs.map((l) => (
          <li key={l.spec.id}>
            <Link to={`/lab/${encodeURIComponent(l.spec.id)}`} className="cm-mine__item">
              <span className="cm-mine__title">{l.spec.title}</span>
              <span className="cm-mine__meta">{TOPIC_LABEL[l.spec.topic]}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
