// The lab gallery: search, filter by topic and sensor, star labs and sort. Used by Community and Home.
import { useMemo, useState, type ComponentType } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Copy, Search, Star } from 'lucide-react';
import { COURSES, EXPERIENCES, type CourseId } from '../experiences/registry';
import { Safe, useOnScreen } from '../course/Safe';
import { LabPreview } from './engine/LabCanvas';
import { TOPICS, type InputKind, type LabTopic } from './spec';
import { communityItems, sortItems, useCreatorStore, type CommunityItem, type CommunitySort } from './store';
import './creator.css';

export const TOPIC_LABEL: Record<LabTopic, string> = {
  forces: 'Forces', matter: 'Matter', waves: 'Waves', life: 'Life', earth: 'Earth', space: 'Space', electricity: 'Electricity', light: 'Light', other: 'Other',
};

export const SENSOR_LABEL: Record<InputKind, string> = {
  distance: 'Distance', tilt: 'Tilt', sound: 'Sound', light: 'Light', temperature: 'Temperature', co2: 'CO₂', touch: 'Touch only',
};

const COURSE_TOPIC: Record<CourseId, LabTopic> = {
  'forces-fields': 'forces', 'mixing-matter': 'matter', 'sound-waves': 'waves', 'air-life': 'life', 'earth-space': 'earth',
};

function sensorFromNeeds(needs: string[]): InputKind | undefined {
  const n = needs.join(' ').toLowerCase();
  if (n.includes('distance')) return 'distance';
  if (n.includes('imu') || n.includes('tilt') || n.includes('accel')) return 'tilt';
  if (n.includes('mic') || n.includes('sound')) return 'sound';
  if (n.includes('temp')) return 'temperature';
  if (n.includes('co2')) return 'co2';
  if (n.includes('light')) return 'light';
  return undefined;
}

const STARTERS = EXPERIENCES.map((e) => ({
  id: `starter:${e.id}`,
  title: e.title,
  summary: COURSES.find((c) => c.id === e.course)?.title ?? '',
  topic: COURSE_TOPIC[e.course],
  href: `/play/${e.id}`,
  sensor: sensorFromNeeds(e.needs),
}));
const STARTER_CARD: Record<string, ComponentType<{ playing: boolean }>> = Object.fromEntries(EXPERIENCES.map((e) => [`starter:${e.id}`, e.Card]));

export interface LabGalleryProps {
  /** Include the starter course pack labs. */
  starters?: boolean;
  /** Show at most this many (Home). */
  limit?: number;
  /** Hide search and filters (Home teaser). */
  compact?: boolean;
}

export function LabGallery({ starters = true, limit, compact }: LabGalleryProps) {
  const role = useCreatorStore((s) => s.role);
  const published = useCreatorStore((s) => s.published);
  const votes = useCreatorStore((s) => s.votes);
  const [query, setQuery] = useState('');
  const [topic, setTopic] = useState<LabTopic | 'all'>('all');
  const [sensor, setSensor] = useState<InputKind | 'all'>('all');
  const [sort, setSort] = useState<CommunitySort>('votes');

  const all = useMemo(() => communityItems({ published, votes }, starters ? STARTERS : []), [published, votes, starters]);
  const topics = useMemo(() => TOPICS.filter((t) => all.some((i) => i.topic === t)), [all]);
  const sensors = useMemo(() => (Object.keys(SENSOR_LABEL) as InputKind[]).filter((k) => all.some((i) => i.sensor === k)), [all]);
  const items = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = all.filter(
      (i) =>
        (topic === 'all' || i.topic === topic) &&
        (sensor === 'all' || i.sensor === sensor) &&
        (!q || `${i.title} ${i.summary} ${TOPIC_LABEL[i.topic]}`.toLowerCase().includes(q)),
    );
    const sorted = sortItems(list, sort);
    return limit ? sorted.slice(0, limit) : sorted;
  }, [all, query, topic, sensor, sort, limit]);

  return (
    <div className="gal">
      {!compact && (
        <div className="gal-controls">
          <label className="gal-search">
            <Search size={18} aria-hidden="true" />
            <span className="visually-hidden">Search labs</span>
            <input type="search" placeholder="Search labs" value={query} onChange={(e) => setQuery(e.target.value)} />
          </label>
          <div className="gal-row">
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
            <div className="gal-selects">
              <label className="cm-sort">
                <span className="visually-hidden">Sensor</span>
                <select value={sensor} onChange={(e) => setSensor(e.target.value as InputKind | 'all')}>
                  <option value="all">Any sensor</option>
                  {sensors.map((k) => (
                    <option key={k} value={k}>
                      {SENSOR_LABEL[k]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="cm-sort">
                <span className="visually-hidden">Sort by</span>
                <select value={sort} onChange={(e) => setSort(e.target.value as CommunitySort)}>
                  <option value="votes">Most starred</option>
                  <option value="newest">Newest</option>
                </select>
              </label>
            </div>
          </div>
        </div>
      )}
      {items.length === 0 ? (
        <p className="gal-empty">No labs match. Try another search or filter.</p>
      ) : (
        <ul className="cm-grid">
          {items.map((it) => (
            <li key={it.id}>
              <ItemCard item={it} creator={role === 'creator'} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function ItemCard({ item, creator }: { item: CommunityItem; creator: boolean }) {
  const navigate = useNavigate();
  const toggleVote = useCreatorStore((s) => s.toggleVote);
  const remix = useCreatorStore((s) => s.remix);
  const [ref, seen] = useOnScreen<HTMLDivElement>();
  const href = item.kind === 'lab' ? `/lab/${encodeURIComponent(item.id)}` : item.href;
  const Poster = item.kind === 'starter' ? STARTER_CARD[item.id] : undefined;
  const tag = item.kind === 'starter' ? 'Starter pack' : item.mine ? 'Yours' : 'Featured';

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
            {item.sensor && ` · ${SENSOR_LABEL[item.sensor]}`} · {tag}
          </span>
          <h3 className="cm-card__title">{item.title}</h3>
          {item.summary && <p className="cm-card__summary">{item.summary}</p>}
        </div>
      </Link>
      <div className="cm-card__actions">
        <button type="button" className="cm-vote" aria-pressed={item.voted} aria-label={item.voted ? 'Unstar' : 'Star'} onClick={() => toggleVote(item.id)}>
          <Star size={16} aria-hidden="true" fill={item.voted ? 'currentColor' : 'none'} />
          <span className="tnum">{item.votes}</span>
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
