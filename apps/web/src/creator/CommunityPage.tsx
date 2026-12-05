// Every lab anyone can play: published labs, examples and the starter course pack.
import { useMemo, useState, type ComponentType } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, Copy, Plus, ThumbsUp } from 'lucide-react';
import { COURSES, EXPERIENCES, type CourseId } from '../experiences/registry';
import { Safe, useOnScreen } from '../course/Safe';
import { LabPreview } from './engine/LabCanvas';
import { TOPICS, type LabTopic } from './spec';
import { communityItems, sortItems, useCreatorStore, type CommunityItem, type CommunitySort, type SavedLab } from './store';
import './creator.css';

const COURSE_TOPIC: Record<CourseId, LabTopic> = {
  'forces-fields': 'forces',
  'mixing-matter': 'matter',
  'sound-waves': 'waves',
  'air-life': 'life',
  'earth-space': 'earth',
};

export const TOPIC_LABEL: Record<LabTopic, string> = {
  forces: 'Forces',
  matter: 'Matter',
  waves: 'Waves',
  life: 'Life',
  earth: 'Earth',
  space: 'Space',
  electricity: 'Electricity',
  light: 'Light',
  other: 'Other',
};

const STARTERS = EXPERIENCES.map((e) => ({
  id: `starter:${e.id}`,
  title: e.title,
  summary: COURSES.find((c) => c.id === e.course)?.title ?? '',
  topic: COURSE_TOPIC[e.course],
  href: `/play/${e.id}`,
}));
const STARTER_CARD: Record<string, ComponentType<{ playing: boolean }>> = Object.fromEntries(EXPERIENCES.map((e) => [`starter:${e.id}`, e.Card]));

export default function CommunityPage() {
  const role = useCreatorStore((s) => s.role);
  const published = useCreatorStore((s) => s.published);
  const votes = useCreatorStore((s) => s.votes);
  const mine = useCreatorStore((s) => s.mine);
  const [topic, setTopic] = useState<LabTopic | 'all'>('all');
  const [sort, setSort] = useState<CommunitySort>('votes');

  const all = useMemo(() => communityItems({ published, votes }, STARTERS), [published, votes]);
  const topics = useMemo(() => TOPICS.filter((t) => all.some((i) => i.topic === t)), [all]);
  const items = useMemo(() => sortItems(topic === 'all' ? all : all.filter((i) => i.topic === topic), sort), [all, topic, sort]);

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

      <div className="cm-filters">
        <div className="cm-topics" role="group" aria-label="Topic">
          <button type="button" className="cm-topic" aria-pressed={topic === 'all'} onClick={() => setTopic('all')}>
            All
          </button>
          {topics.map((t) => (
            <button key={t} type="button" className="cm-topic" aria-pressed={topic === t} onClick={() => setTopic(t)}>
              {TOPIC_LABEL[t]}
            </button>
          ))}
        </div>
        <label className="cm-sort">
          <span className="visually-hidden">Sort by</span>
          <select value={sort} onChange={(e) => setSort(e.target.value as CommunitySort)}>
            <option value="votes">Works well</option>
            <option value="newest">Newest</option>
          </select>
        </label>
      </div>

      <ul className="cm-grid">
        {items.map((it) => (
          <li key={it.id}>
            <ItemCard item={it} creator={role === 'creator'} />
          </li>
        ))}
      </ul>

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

function ItemCard({ item, creator }: { item: CommunityItem; creator: boolean }) {
  const navigate = useNavigate();
  const toggleVote = useCreatorStore((s) => s.toggleVote);
  const remix = useCreatorStore((s) => s.remix);
  const [ref, seen] = useOnScreen<HTMLDivElement>();
  const href = item.kind === 'lab' ? `/lab/${encodeURIComponent(item.id)}` : item.href;
  const Poster = item.kind === 'starter' ? STARTER_CARD[item.id] : undefined;

  return (
    <article className="cm-card">
      <Link to={href} className="cm-card__link" aria-label={`Open ${item.title}`}>
        <div className="cm-card__art" ref={ref}>
          {item.kind === 'lab' ? (
            <LabPreview spec={item.spec} playing={seen} />
          ) : Poster ? (
            <Safe>
              <Poster playing={seen} />
            </Safe>
          ) : null}
        </div>
        <div className="cm-card__body">
          <span className="cm-card__meta">
            {TOPIC_LABEL[item.topic]}
            {item.kind === 'starter' && ' · Starter pack'}
            {item.kind === 'lab' && item.mine && ' · Yours'}
          </span>
          <h3 className="cm-card__title">{item.title}</h3>
          {item.summary && <p className="cm-card__summary">{item.summary}</p>}
        </div>
      </Link>
      <div className="cm-card__actions">
        <button
          type="button"
          className="cm-vote"
          aria-pressed={item.voted}
          aria-label={`Works well${item.votes ? `, ${item.votes}` : ''}`}
          onClick={() => toggleVote(item.id)}
        >
          <ThumbsUp size={16} aria-hidden="true" />
          Works well{item.votes > 0 && <span className="tnum"> {item.votes}</span>}
        </button>
        {creator && item.kind === 'lab' && (
          <button
            type="button"
            className="cm-remix"
            onClick={() => {
              const id = remix(item.spec);
              navigate(`/lab/${encodeURIComponent(id)}`);
            }}
          >
            <Copy size={16} aria-hidden="true" />
            Remix
          </button>
        )}
      </div>
    </article>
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
