// The lab gallery: search, filter by collection, topic and sensor, star labs and sort. Used by Community and Home.
import { useEffect, useId, useMemo, useRef, useState, type ComponentType, type MouseEvent, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { Link, useNavigate, useSearchParams, type NavigateFunction } from 'react-router-dom';
import { Check, Copy, Flag, MoreHorizontal, Search, SlidersHorizontal, Star, Trash2, X } from 'lucide-react';
import { Button, Dialog, Segmented, Sheet, revealStyle, useCountUp, useReveal } from '../design';
import { COURSES, EXPERIENCES, type CourseId } from '../experiences/registry';
import { Safe } from '../course/Safe';
import { LabPreview } from './engine/LabCanvas';
import { TOPICS, type InputKind, type LabTopic } from './spec';
import { FEATURED_LABS } from './featured';
import { canEditLab } from './community';
import { communityItems, sortItems, useCreatorStore, type CommunityItem, type CommunitySort } from './store';
import { useT } from '../i18n';
import { shellMessages } from '../shell/messages';
import { creatorMessages, useRuntimeText } from './messages';
import './gallery.css';

export const TOPIC_LABEL: Record<LabTopic, string> = {
  forces: 'Forces', matter: 'Matter', waves: 'Waves', life: 'Life', earth: 'Earth', space: 'Space', electricity: 'Electricity', light: 'Light', other: 'Other',
};

export const SENSOR_LABEL: Record<InputKind, string> = {
  distance: 'Distance', tilt: 'Tilt', sound: 'Sound', light: 'Light', temperature: 'Temperature', co2: 'CO₂', touch: 'Touch',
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
const STARTER_ART: Record<string, ComponentType<{ playing: boolean }>> = Object.fromEntries(EXPERIENCES.map((e) => [`starter:${e.id}`, e.Card]));

export interface LabGalleryProps {
  /** Include the starter course pack labs. */
  starters?: boolean;
  /** Show at most this many, with no sidebar (Home teaser). */
  limit?: number;
  /** Hide the sidebar (Home teaser). */
  compact?: boolean;
}

type Collection = 'all' | 'featured' | 'community' | 'starter';
const COLLECTIONS: [Collection, 'gallery.all' | 'gallery.featured' | 'gallery.community' | 'gallery.starter'][] = [
  ['all', 'gallery.all'], ['featured', 'gallery.featured'], ['community', 'gallery.community'], ['starter', 'gallery.starter'],
];
const SORTS: { value: CommunitySort; label: 'gallery.mostStarred' | 'gallery.newest' }[] = [{ value: 'votes', label: 'gallery.mostStarred' }, { value: 'newest', label: 'gallery.newest' }];
/** The starter pack course each starter lab belongs to, so its row can name the course in the current language. */
const STARTER_COURSE: Record<string, CourseId> = Object.fromEntries(EXPERIENCES.map((e) => [`starter:${e.id}`, e.course]));
const topicKey = (t: LabTopic) => `topic.${t}` as const;
const sensorKey = (k: InputKind) => `sensor.${k}` as const;
const inCollection = (i: CommunityItem, c: Collection) =>
  c === 'all' || (c === 'starter' ? i.kind === 'starter' : i.kind === 'lab' && (c === 'community' ? i.community : !i.community));
const toggle = <T,>(set: Set<T>, v: T) => {
  const n = new Set(set);
  if (n.has(v)) n.delete(v);
  else n.add(v);
  return n;
};

interface Filters {
  query: string;
  collection: Collection;
  topics: Set<LabTopic>;
  sensors: Set<InputKind>;
  sort: CommunitySort;
}
const NO_FILTERS: Filters = { query: '', collection: 'all', topics: new Set(), sensors: new Set(), sort: 'votes' };
const COLLECTION_IDS = COLLECTIONS.map(([c]) => c);
const SENSOR_IDS = Object.keys(SENSOR_LABEL) as InputKind[];
const list = (v: string | null) => (v ? v.split(',').filter(Boolean) : []);

function readFilters(p: URLSearchParams): Filters {
  const c = p.get('in') as Collection | null;
  return {
    query: p.get('q') ?? '',
    collection: c && COLLECTION_IDS.includes(c) ? c : 'all',
    topics: new Set(list(p.get('topic')).filter((t): t is LabTopic => (TOPICS as readonly string[]).includes(t))),
    sensors: new Set(list(p.get('sensor')).filter((k): k is InputKind => (SENSOR_IDS as string[]).includes(k))),
    sort: p.get('sort') === 'new' ? 'newest' : 'votes',
  };
}

function writeFilters(f: Filters, prev: URLSearchParams): URLSearchParams {
  const p = new URLSearchParams(prev);
  const put = (k: string, v: string) => (v ? p.set(k, v) : p.delete(k));
  put('q', f.query);
  put('in', f.collection === 'all' ? '' : f.collection);
  put('topic', [...f.topics].join(','));
  put('sensor', [...f.sensors].join(','));
  put('sort', f.sort === 'newest' ? 'new' : '');
  return p;
}

type FilterPatch = Partial<Filters> | ((f: Filters) => Partial<Filters>);

/** Search, filters and sort. On the full gallery they live in the address, so Back and shared links keep them. */
function useFilters(inUrl: boolean): [Filters, (patch: FilterPatch) => void] {
  const [params, setParams] = useSearchParams();
  const [local, setLocal] = useState(NO_FILTERS);
  const key = params.toString();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const fromUrl = useMemo(() => readFilters(params), [key]);
  const apply = (cur: Filters, patch: FilterPatch): Filters => ({ ...cur, ...(typeof patch === 'function' ? patch(cur) : patch) });
  const set = (patch: FilterPatch) => {
    if (inUrl) setParams((prev) => writeFilters(apply(readFilters(prev), patch), prev), { replace: true });
    else setLocal((cur) => apply(cur, patch));
  };
  return [inUrl ? fromUrl : local, set];
}

export function LabGallery({ starters = true, limit, compact }: LabGalleryProps) {
  const t = useT(creatorMessages);
  const role = useCreatorStore((s) => s.role);
  const published = useCreatorStore((s) => s.published);
  const votes = useCreatorStore((s) => s.votes);
  const server = useCreatorStore((s) => s.server);
  const remote = useCreatorStore((s) => s.remote);
  const status = useCreatorStore((s) => s.serverStatus);
  const loadServer = useCreatorStore((s) => s.loadServer);
  const [{ query, collection, topics, sensors, sort }, setFilters] = useFilters(!compact && !limit);
  const setQuery = (query: string) => setFilters({ query });
  const setCollection = (collection: Collection) => setFilters({ collection });
  const setSort = (sort: CommunitySort) => setFilters({ sort });
  const [sheet, setSheet] = useState(false);

  const listRef = useReveal<HTMLUListElement>({ threshold: 0.05, rootMargin: '0px 0px -4% 0px' });
  const uid = useId();

  useEffect(() => {
    void loadServer();
  }, [loadServer]);


  const all = useMemo(() => communityItems({ published, votes, server, remote }, starters ? STARTERS : []), [published, votes, server, remote, starters]);
  const q = query.trim().toLowerCase();
  const matchQ = (i: CommunityItem) =>
    !q || `${i.title} ${i.summary} ${TOPIC_LABEL[i.topic]} ${t(topicKey(i.topic))} ${i.kind === 'lab' ? (i.author ?? '') : ''}`.toLowerCase().includes(q);
  const base = all.filter((i) => inCollection(i, collection) && matchQ(i));
  const items = sortItems(
    base.filter((i) => (topics.size === 0 || topics.has(i.topic)) && (sensors.size === 0 || (i.sensor !== undefined && sensors.has(i.sensor)))),
    sort,
  );
  const shown = limit ? items.slice(0, limit) : items;
  const active = (collection !== 'all' ? 1 : 0) + topics.size + sensors.size;
  const filtered = active > 0 || !!q;
  const clear = () => setFilters({ query: '', collection: 'all', topics: new Set(), sensors: new Set() });
  // Shared labs are still on their way: hold their place with quiet skeleton rows.
  const waiting = status !== 'ready' && status !== 'offline' && server.length === 0 && (collection === 'all' || collection === 'community') && !q;

  const search = (
    <label className="lb-search">
      <Search size={16} strokeWidth={1.75} aria-hidden="true" />
      <span className="visually-hidden">{t('gallery.search')}</span>
      <input type="search" data-search placeholder={t('gallery.search')} value={query} onChange={(e) => setQuery(e.target.value)} />
      {!query && (
        <kbd className="lb-search__kbd" aria-hidden="true">
          /
        </kbd>
      )}
      {query && (
        <button type="button" className="lb-search__clear" aria-label={t('gallery.clearSearch')} onClick={() => setQuery('')}>
          <X size={14} aria-hidden="true" />
        </button>
      )}
    </label>
  );

  const groups = (at: string) => (
    <>
      <Group legend={t('gallery.collection')} hideLegend>
        {COLLECTIONS.filter(([c]) => starters || c !== 'starter').map(([c, label]) => (
          <Option
            key={c}
            type="radio"
            name={`lb-collection-${at}`}
            label={t(label)}
            count={all.filter((i) => inCollection(i, c) && matchQ(i)).length}
            checked={collection === c}
            onChange={() => setCollection(c)}
          />
        ))}
      </Group>
      <Group legend={t('gallery.topic')}>
        {TOPICS.filter((tp) => all.some((i) => i.topic === tp)).map((tp) => (
          <Option
            key={tp}
            type="checkbox"
            label={t(topicKey(tp))}
            count={base.filter((i) => i.topic === tp).length}
            checked={topics.has(tp)}
            onChange={() => setFilters((f) => ({ topics: toggle(f.topics, tp) }))}
          />
        ))}
      </Group>
      <Group legend={t('gallery.sensor')}>
        {(Object.keys(SENSOR_LABEL) as InputKind[]).filter((k) => all.some((i) => i.sensor === k)).map((k) => (
          <Option
            key={k}
            type="checkbox"
            label={t(sensorKey(k))}
            count={base.filter((i) => i.sensor === k).length}
            checked={sensors.has(k)}
            onChange={() => setFilters((f) => ({ sensors: toggle(f.sensors, k) }))}
          />
        ))}
      </Group>
    </>
  );

  const list =
    shown.length === 0 && !waiting ? (
      <div className="lb-empty">
        <span className="lb-empty__art" aria-hidden="true">
          {FEATURED_LABS[0] && <LabPreview spec={FEATURED_LABS[0]} />}
        </span>
        <p className="lb-empty__title">{filtered ? t('gallery.noMatch') : t('gallery.noneYet')}</p>
        {filtered && (
          <button type="button" className="lb-textbtn" onClick={clear}>
            {t('gallery.clearFilters')}
          </button>
        )}
      </div>
    ) : (
      <ul className="lb-list" ref={listRef} aria-busy={waiting || undefined}>
        {waiting && <SkeletonRows />}
        {shown.map((it, i) => (
          <LabRow key={it.id} item={it} index={i} creator={role === 'creator'} />
        ))}
      </ul>
    );

  if (compact || limit) return <div className="lb lb--compact">{list}</div>;

  return (
    <div className="lb">
      <aside className="lb-side" aria-label={t('gallery.filters')}>
        {search}
        <div className="lb-groups">{groups(`${uid}side`)}</div>
        {filtered && shown.length > 0 && (
          <button type="button" className="lb-textbtn lb-side__clear" onClick={clear}>
            {t('gallery.clearFilters')}
          </button>
        )}
      </aside>

      <div className="lb-main">
        <div className="lb-phonesearch">{search}</div>
        <div className="lb-toolbar">
          <p className="lb-total" aria-live="polite">
            <Count value={items.length} /> {items.length === 1 ? t('gallery.lab') : t('gallery.labs')}
          </p>
          <div className="lb-toolbar__end">
            <Segmented label={t('gallery.sort')} size="sm" options={SORTS.map((o) => ({ ...o, label: t(o.label) }))} value={sort} onChange={setSort} className="lb-sort" />
            <Button
              size="sm"
              variant="secondary"
              className="lb-filterbtn"
              icon={<SlidersHorizontal size={16} strokeWidth={1.75} />}
              onClick={() => setSheet(true)}
              aria-label={active ? t('gallery.filtersOn', { n: String(active) }) : t('gallery.filters')}
            >
              {t('gallery.filters')}
              {active > 0 && (
                <span className="lb-filterbtn__n tnum" aria-hidden="true">
                  {active}
                </span>
              )}
            </Button>
          </div>
        </div>
        {status === 'offline' && <p className="lb-note">{t('gallery.offline')}</p>}
        {list}
      </div>

      <Sheet
        open={sheet}
        onClose={() => setSheet(false)}
        title={t('gallery.filters')}
        className="lb-sheet"
        footer={
          <>
            {filtered && (
              <Button variant="quiet" onClick={clear}>
                {t('gallery.clear')}
              </Button>
            )}
            <Button variant="primary" onClick={() => setSheet(false)}>
              {items.length === 1 ? t('gallery.show1') : t('gallery.show', { n: String(items.length) })}
            </Button>
          </>
        }
      >
        <div className="lb-groups">{groups(`${uid}sheet`)}</div>
      </Sheet>
    </div>
  );
}

function Group({ legend, hideLegend, children }: { legend: string; hideLegend?: boolean; children: ReactNode }) {
  return (
    <fieldset className="lb-group">
      <legend className={hideLegend ? 'visually-hidden' : undefined}>{legend}</legend>
      {children}
    </fieldset>
  );
}

function Option({
  type,
  name,
  label,
  count,
  checked,
  onChange,
}: {
  type: 'radio' | 'checkbox';
  name?: string;
  label: string;
  count: number;
  checked: boolean;
  onChange: () => void;
}) {
  return (
    <label className="lb-opt" data-empty={(count === 0 && !checked) || undefined}>
      <input className="visually-hidden" type={type} name={name} checked={checked} onChange={onChange} />
      <span className="lb-opt__mark" aria-hidden="true" data-kind={type}>
        {checked && type === 'checkbox' && <Check size={12} strokeWidth={2.5} />}
      </span>
      <span className="lb-opt__label">{label}</span>
      <span className="lb-opt__count tnum">{count}</span>
    </label>
  );
}

function SkeletonRows() {
  const t = useT(creatorMessages);
  return (
    <>
      <li className="visually-hidden">{t('gallery.loading')}</li>
      {[0, 1, 2].map((i) => (
        <li key={i} className="lb-row lb-row--skeleton" aria-hidden="true">
          <span className="lb-thumb skeleton" />
          <span className="lb-text">
            <span className="skeleton lb-bone lb-bone--title" />
            <span className="skeleton lb-bone lb-bone--line" />
            <span className="skeleton lb-bone lb-bone--meta" />
          </span>
        </li>
      ))}
    </>
  );
}

/** A number that ticks to its new value. */
export function Count({ value }: { value: number }) {
  const shown = useCountUp(value, { from: value, duration: 420 });
  return <span className="tnum">{shown}</span>;
}

/** Title of the lab a remix came from, when it is known here. */
export function useRemixTitle(remixOf: string | undefined): string | undefined {
  const server = useCreatorStore((s) => s.server);
  const mine = useCreatorStore((s) => s.mine);
  if (!remixOf) return undefined;
  return (
    server.find((l) => l.id === remixOf)?.spec.title ??
    FEATURED_LABS.find((l) => l.id === remixOf)?.title ??
    mine.find((l) => l.spec.id === remixOf)?.spec.title
  );
}

export interface MenuExtra {
  label: string;
  icon: ReactNode;
  onSelect: () => void;
}

/**
 * More actions for a lab. For a shared lab (`id`): Delete (with a confirm) when this device published it, Report
 * otherwise. `extra` items come first. `onDeleted` runs after the lab has left the community.
 */
export function LabMenu({
  id,
  title,
  className,
  extra = [],
  onDeleted,
}: {
  id?: string;
  title: string;
  className: string;
  extra?: MenuExtra[];
  onDeleted?: () => void;
}) {
  const t = useT(creatorMessages);
  const say = useRuntimeText();
  const deleteShared = useCreatorStore((s) => s.deleteShared);
  const reportShared = useCreatorStore((s) => s.reportShared);
  const owned = !!id && canEditLab(id);
  const [open, setOpen] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [note, setNote] = useState<'' | 'reported' | 'failed'>('');
  const wrap = useRef<HTMLSpanElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;
    wrap.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    const onDown = (e: PointerEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const remove = async () => {
    if (!id) return;
    setBusy(true);
    setError('');
    const r = await deleteShared(id);
    setBusy(false);
    if (!r.ok) {
      setError(r.message);
      return;
    }
    setConfirm(false);
    onDeleted?.();
  };

  return (
    <span className="lb-menu" ref={wrap}>
      <button
        ref={button}
        type="button"
        className={className}
        aria-label={t('menu.moreFor', { title })}
        title={t('action.more')}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen((o) => !o)}
      >
        <MoreHorizontal size={18} strokeWidth={1.75} aria-hidden="true" />
      </button>
      {open && (
        <span className="lb-menu__list" role="menu" id={menuId} aria-label={t('menu.moreFor', { title })}>
          {extra.map((x) => (
            <button
              key={x.label}
              type="button"
              role="menuitem"
              className="lb-menu__item lb-menu__item--extra"
              onClick={() => {
                setOpen(false);
                x.onSelect();
              }}
            >
              {x.icon}
              {x.label}
            </button>
          ))}
          {!id ? null : owned ? (
            <button
              type="button"
              role="menuitem"
              className="lb-menu__item lb-menu__item--danger"
              onClick={() => {
                setOpen(false);
                setConfirm(true);
              }}
            >
              <Trash2 size={16} strokeWidth={1.75} aria-hidden="true" />
              {t('menu.delete')}
            </button>
          ) : (
            <button
              type="button"
              role="menuitem"
              className="lb-menu__item"
              disabled={note === 'reported'}
              onClick={async () => {
                setOpen(false);
                button.current?.focus();
                setNote((await reportShared(id)) ? 'reported' : 'failed');
              }}
            >
              <Flag size={16} strokeWidth={1.75} aria-hidden="true" />
              {note === 'reported' ? t('menu.reported') : t('menu.report')}
            </button>
          )}
        </span>
      )}
      <span className="visually-hidden" role="status">
        {note === 'reported' ? t('menu.reported') : note === 'failed' ? t('menu.reportFailed') : ''}
      </span>
      {owned && (
        <Dialog
          open={confirm}
          onClose={() => setConfirm(false)}
          title={t('menu.confirmTitle')}
          description={t('menu.confirmBody')}
          size="sm"
          footer={
            <>
              <Button variant="quiet" onClick={() => setConfirm(false)}>
                {t('menu.cancel')}
              </Button>
              <Button variant="primary" className="lb-danger" disabled={busy} onClick={() => void remove()}>
                {busy ? t('menu.deleting') : t('menu.delete')}
              </Button>
            </>
          }
        >
          {error && (
            <p className="lb-menu__error" role="alert">
              {say(error)}
            </p>
          )}
        </Dialog>
      )}
    </span>
  );
}

const canHover = () => typeof window !== 'undefined' && !!window.matchMedia?.('(hover: hover) and (pointer: fine)').matches;

/**
 * Thumbnails mount once they come near the screen, settle for a moment and hold a still frame. They play while hovered or focused
 * (mouse and keyboard) or while the row crosses the middle of the screen (touch), and stop off-screen.
 */
function useThumb() {
  const ref = useRef<HTMLLIElement>(null);
  const [near, setNear] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (typeof IntersectionObserver === 'undefined') {
      setNear(true);
      setSeen(true);
      return;
    }
    const nearIo = new IntersectionObserver(([e]) => {
      if (e?.isIntersecting) {
        setNear(true);
        nearIo.disconnect();
      }
    }, { rootMargin: '300px 0px' });
    nearIo.observe(el);
    // The settling moment runs once the row is actually on screen (canvases do not draw off-screen).
    const seenIo = new IntersectionObserver(([e]) => {
      if (e?.isIntersecting) {
        setSeen(true);
        seenIo.disconnect();
      }
    }, { threshold: 0.25 });
    seenIo.observe(el);
    let centerIo: IntersectionObserver | null = null;
    const on = () => setPlaying(true);
    const off = () => setPlaying(false);
    if (canHover()) {
      el.addEventListener('pointerenter', on);
      el.addEventListener('pointerleave', off);
      el.addEventListener('focusin', on);
      el.addEventListener('focusout', off);
    } else {
      centerIo = new IntersectionObserver(([e]) => setPlaying(!!e?.isIntersecting), { rootMargin: '-38% 0px -38% 0px' });
      centerIo.observe(el);
    }
    return () => {
      nearIo.disconnect();
      seenIo.disconnect();
      centerIo?.disconnect();
      el.removeEventListener('pointerenter', on);
      el.removeEventListener('pointerleave', off);
      el.removeEventListener('focusin', on);
      el.removeEventListener('focusout', off);
    };
  }, []);
  // A short warm-up once mounted lets the scene settle into a representative still frame.
  const [warm, setWarm] = useState(false);
  useEffect(() => {
    if (!seen) return;
    setWarm(true);
    const t = window.setTimeout(() => setWarm(false), 1400);
    return () => window.clearTimeout(t);
  }, [seen]);
  return { ref, near, playing: playing || warm, hot: playing };
}

type DocWithTransition = Document & { startViewTransition?: (cb: () => Promise<void> | void) => { finished: Promise<void>; ready: Promise<void> } };

/** Open a lab with its thumbnail growing into the player stage, where the browser can. */
function openWithTransition(e: MouseEvent<HTMLAnchorElement>, href: string, thumb: HTMLElement | null, navigate: NavigateFunction) {
  const doc = document as DocWithTransition;
  if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || !doc.startViewTransition || !thumb) return;
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
  e.preventDefault();
  thumb.style.setProperty('view-transition-name', 'lab-stage');
  const vt = doc.startViewTransition(async () => {
    thumb.style.removeProperty('view-transition-name');
    flushSync(() => navigate(href));
    // The player loads lazily: hold the old frame until its stage is in the page (at most about half a second).
    // Rendering is paused during this callback, so wait on timers rather than animation frames.
    for (let i = 0; i < 40 && !document.querySelector('.lv-stage, .lv-skeleton'); i++) await new Promise((r) => window.setTimeout(r, 15));
  });
  const reset = () => thumb.style.removeProperty('view-transition-name');
  vt.ready.catch(reset);
  vt.finished.catch(reset);
}

function LabRow({ item, index, creator }: { item: CommunityItem; index: number; creator: boolean }) {
  const t = useT(creatorMessages);
  const ts = useT(shellMessages);
  const navigate = useNavigate();
  const star = useCreatorStore((s) => s.star);
  const remix = useCreatorStore((s) => s.remix);
  const { ref, near, playing, hot } = useThumb();
  const thumb = useRef<HTMLSpanElement>(null);
  const [pop, setPop] = useState(0);
  const href = item.kind === 'lab' ? `/lab/${encodeURIComponent(item.id)}` : item.href;
  const Poster = item.kind === 'starter' ? STARTER_ART[item.id] : undefined;
  const shared = useCreatorStore((s) => item.kind === 'lab' && s.server.some((l) => l.id === item.id));
  const remixed = useRemixTitle(item.kind === 'lab' ? item.remixOf : undefined);
  const by = item.kind === 'lab' ? (item.mine ? t('gallery.yours') : item.author ? t('gallery.by', { author: item.author }) : item.community ? '' : t('gallery.featured')) : t('gallery.starter');
  const course = item.kind === 'starter' ? STARTER_COURSE[item.id] : undefined;
  const summary = course ? ts(`course.${course}` as 'course.forces-fields') : item.summary;

  return (
    <li className="lb-row spot reveal" style={revealStyle(index % 12)} ref={ref} data-playing={hot || undefined}>
      <span className={`lb-thumb${item.kind === 'starter' ? ' lb-thumb--starter' : ''}`} ref={thumb} aria-hidden="true">
        {near &&
          (item.kind === 'lab' ? (
            <LabPreview spec={item.spec} playing={playing} />
          ) : Poster ? (
            <Safe>
              <Poster playing={playing} />
            </Safe>
          ) : null)}
      </span>
      <span className="lb-text">
        <Link
          to={href}
          className="lb-title"
          data-no-transition={item.kind === 'lab' ? '' : undefined}
          onClick={item.kind === 'lab' ? (e) => openWithTransition(e, href, thumb.current, navigate) : undefined}
        >
          {item.title}
        </Link>
        {summary && <span className="lb-summary">{summary}</span>}
        <span className="lb-meta">
          <span className="lb-tag">{t(topicKey(item.topic))}</span>
          {item.sensor && <span>{t(sensorKey(item.sensor))}</span>}
          {by && <span>{by}</span>}
          {remixed && <span className="lb-meta__remix">{t('player.remixOf', { title: remixed })}</span>}
        </span>
      </span>
      <span className="lb-actions">
        {creator && item.kind === 'lab' && (
          <button
            type="button"
            className="lb-act"
            aria-label={t('gallery.remix', { title: item.title })}
            title={t('player.remix')}
            onClick={() => {
              const id = remix(item.spec);
              navigate(`/lab/${encodeURIComponent(id)}`);
            }}
          >
            <Copy size={16} strokeWidth={1.75} aria-hidden="true" />
          </button>
        )}
        <button
          type="button"
          className="lb-act lb-star"
          aria-pressed={item.voted}
          aria-label={t(item.voted ? 'gallery.unstar' : 'gallery.star', { title: item.title })}
          data-pop={pop > 0 || undefined}
          onClick={() => {
            if (!item.voted) setPop((n) => n + 1);
            void star(item.id);
          }}
        >
          <span key={pop} className="lb-star__icon" aria-hidden="true">
            <Star size={16} strokeWidth={1.75} fill={item.voted ? 'currentColor' : 'none'} />
          </span>
          {item.votes > 0 && <Count value={item.votes} />}
        </button>
        {shared && <LabMenu id={item.id} title={item.title} className="lb-act" />}
      </span>
    </li>
  );
}
