// The lab gallery: search, filter by topic and sensor, star labs and sort. Used by Community and Home.
import { useEffect, useMemo, useState, type ComponentType } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Copy, Search, SlidersHorizontal, Star } from 'lucide-react';
import { Sheet } from '../design';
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
  /** Show at most this many, with no sidebar (Home teaser). */
  limit?: number;
  /** Hide the sidebar (Home teaser). */
  compact?: boolean;
}

type Collection = 'all' | 'featured' | 'community' | 'starter';
const COLLECTIONS: [Collection, string][] = [['all', 'All'], ['featured', 'Featured'], ['community', 'Community'], ['starter', 'Starter pack']];
const inCollection = (i: CommunityItem, c: Collection) =>
  c === 'all' || (c === 'starter' ? i.kind === 'starter' : i.kind === 'lab' && (c === 'community' ? i.community : !i.community));
const toggle = <T,>(set: Set<T>, v: T) => {
  const n = new Set(set);
  if (n.has(v)) n.delete(v);
  else n.add(v);
  return n;
};

export function LabGallery({ starters = true, limit, compact }: LabGalleryProps) {
  const role = useCreatorStore((s) => s.role);
  const published = useCreatorStore((s) => s.published);
  const votes = useCreatorStore((s) => s.votes);
  const server = useCreatorStore((s) => s.server);
  const remote = useCreatorStore((s) => s.remote);
  const loadServer = useCreatorStore((s) => s.loadServer);
  const [query, setQuery] = useState('');
  const [collection, setCollection] = useState<Collection>('all');
  const [topics, setTopics] = useState<Set<LabTopic>>(new Set());
  const [sensors, setSensors] = useState<Set<InputKind>>(new Set());
  const [sort, setSort] = useState<CommunitySort>('votes');
  const [sheet, setSheet] = useState(false);

  useEffect(() => {
    void loadServer();
  }, [loadServer]);

  const all = useMemo(() => communityItems({ published, votes, server, remote }, starters ? STARTERS : []), [published, votes, server, remote, starters]);
  const q = query.trim().toLowerCase();
  const matchQ = (i: CommunityItem) => !q || `${i.title} ${i.summary} ${TOPIC_LABEL[i.topic]}`.toLowerCase().includes(q);
  const base = all.filter((i) => inCollection(i, collection) && matchQ(i));
  const items = sortItems(
    base.filter((i) => (topics.size === 0 || topics.has(i.topic)) && (sensors.size === 0 || (i.sensor !== undefined && sensors.has(i.sensor)))),
    sort,
  );
  const shown = limit ? items.slice(0, limit) : items;
  const filtered = collection !== 'all' || topics.size > 0 || sensors.size > 0 || !!q;

  const filters = (
    <div className="gal-filters">
      <label className="gal-search">
        <Search size={16} aria-hidden="true" />
        <span className="visually-hidden">Search labs</span>
        <input type="search" placeholder="Search labs" value={query} onChange={(e) => setQuery(e.target.value)} />
      </label>
      <fieldset className="gal-sec">
        <legend>Collection</legend>
        {COLLECTIONS.filter(([c]) => starters || c !== 'starter').map(([c, label]) => (
          <label key={c} className="gal-opt">
            <input type="radio" name="gal-collection" checked={collection === c} onChange={() => setCollection(c)} />
            <span>{label}</span>
            <span className="gal-count tnum">{all.filter((i) => inCollection(i, c) && matchQ(i)).length}</span>
          </label>
        ))}
      </fieldset>
      <fieldset className="gal-sec">
        <legend>Topic</legend>
        {TOPICS.filter((t) => all.some((i) => i.topic === t)).map((t) => (
          <label key={t} className="gal-opt">
            <input type="checkbox" checked={topics.has(t)} onChange={() => setTopics((s) => toggle(s, t))} />
            <span>{TOPIC_LABEL[t]}</span>
            <span className="gal-count tnum">{base.filter((i) => i.topic === t).length}</span>
          </label>
        ))}
      </fieldset>
      <fieldset className="gal-sec">
        <legend>Sensor</legend>
        {(Object.keys(SENSOR_LABEL) as InputKind[]).map((k) => (
          <label key={k} className="gal-opt">
            <input type="checkbox" checked={sensors.has(k)} onChange={() => setSensors((s) => toggle(s, k))} />
            <span>{SENSOR_LABEL[k]}</span>
            <span className="gal-count tnum">{base.filter((i) => i.sensor === k).length}</span>
          </label>
        ))}
      </fieldset>
      <fieldset className="gal-sec">
        <legend>Sort</legend>
        {([['votes', 'Most starred'], ['newest', 'Newest']] as [CommunitySort, string][]).map(([v, label]) => (
          <label key={v} className="gal-opt">
            <input type="radio" name="gal-sort" checked={sort === v} onChange={() => setSort(v)} />
            <span>{label}</span>
          </label>
        ))}
      </fieldset>
      {filtered && (
        <button
          type="button"
          className="cr-btn cr-btn--quiet gal-clear"
          onClick={() => {
            setQuery('');
            setCollection('all');
            setTopics(new Set());
            setSensors(new Set());
          }}
        >
          Clear filters
        </button>
      )}
    </div>
  );

  const grid =
    shown.length === 0 ? (
      <p className="gal-empty">No matches</p>
    ) : (
      <ul className="gal-grid">
        {shown.map((it) => (
          <li key={it.id}>
            <ItemCard item={it} creator={role === 'creator'} />
          </li>
        ))}
      </ul>
    );

  if (compact || limit) return <div className="gal gal--compact">{grid}</div>;

  return (
    <div className="gal">
      <aside className="gal-side" aria-label="Filters">
        {filters}
      </aside>
      <div className="gal-main">
        <div className="gal-head">
          <p className="gal-total" aria-live="polite">
            {items.length} {items.length === 1 ? 'lab' : 'labs'}
          </p>
          <button type="button" className="cr-btn cr-btn--secondary gal-filterbtn" onClick={() => setSheet(true)}>
            <SlidersHorizontal size={16} aria-hidden="true" />
            Filters
          </button>
        </div>
        {grid}
      </div>
      <Sheet open={sheet} onClose={() => setSheet(false)} title="Filters">
        {filters}
      </Sheet>
    </div>
  );
}

function ItemCard({ item, creator }: { item: CommunityItem; creator: boolean }) {
  const navigate = useNavigate();
  const star = useCreatorStore((s) => s.star);
  const remix = useCreatorStore((s) => s.remix);
  const [ref, seen] = useOnScreen<HTMLDivElement>();
  const href = item.kind === 'lab' ? `/lab/${encodeURIComponent(item.id)}` : item.href;
  const Poster = item.kind === 'starter' ? STARTER_CARD[item.id] : undefined;

  return (
    <article className="gc">
      <Link to={href} className="gc-link" aria-label={`Open ${item.title}`}>
        <div className={`gc-art ${item.kind === 'starter' ? 'gc-art--starter' : ''}`} ref={ref}>
          {item.kind === 'lab' ? (
            <LabPreview spec={item.spec} playing={seen} />
          ) : Poster ? (
            <Safe>
              <Poster playing={seen} />
            </Safe>
          ) : null}
        </div>
      </Link>
      <div className="gc-body">
        <div className="gc-text">
          <h3 className="gc-title">
            <Link to={href}>{item.title}</Link>
          </h3>
          {item.summary && <p className="gc-summary">{item.summary}</p>}
          <p className="gc-meta">
            {TOPIC_LABEL[item.topic]}
            {item.sensor && ` · ${SENSOR_LABEL[item.sensor]}`}
            {item.kind === 'lab' && item.mine ? ' · Yours' : ''}
          </p>
        </div>
        <div className="gc-actions">
          <button type="button" className="gc-star" aria-pressed={item.voted} aria-label={`${item.voted ? 'Unstar' : 'Star'} ${item.title}`} onClick={() => void star(item.id)}>
            <Star size={15} aria-hidden="true" fill={item.voted ? 'currentColor' : 'none'} />
            <span className="tnum">{item.votes}</span>
          </button>
          {creator && item.kind === 'lab' && (
            <button
              type="button"
              className="gc-star"
              aria-label={`Remix ${item.title}`}
              title="Remix"
              onClick={() => {
                const id = remix(item.spec);
                navigate(`/lab/${encodeURIComponent(id)}`);
              }}
            >
              <Copy size={15} aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
    </article>
  );
}
