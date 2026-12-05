// Science Atlas: curriculum, prerequisites, methods, experiments, quantities and instruments as one
// graph. Every line comes from package or registry metadata, and its source is shown with it.
// On phones the same data is a list, with each item's relationships opening under it.
import { useEffect, useMemo, useState, type KeyboardEvent } from 'react';
import { Link } from 'react-router-dom';
import { Segmented, Tag, cx, useCompact } from '../design';
import { useT, type TFunction } from '../i18n';
import { useInventory, useRegistry } from '../library/data/inventory';
import { useAtlasManifests } from './useAtlasData';
import { COLUMN_ORDER, availability, buildAtlas, focusOf, type AtlasEdge, type AtlasGraph, type EdgeKind, type Focus, type Role } from './graph';
import { FONT, HEADER, MIN_SCALE, edgePath, layoutAtlas, type Layout } from './layout';
import { atlasMessages } from './messages';
import './atlas.css';

type View = 'graph' | 'list';
type Filter = 'all' | 'kit';
type T = TFunction<typeof atlasMessages>;

const ROLE_KEY: Partial<Record<Role, 'role.before' | 'role.after'>> = { before: 'role.before', after: 'role.after' };

interface Ctx {
  graph: AtlasGraph;
  focus?: Focus;
  avail?: { nodes: Set<string>; edges: Set<string> };
  selected?: string;
  select: (id: string | undefined) => void;
  t: T;
}

const touches = (e: AtlasEdge, id: string) => e.from === id || e.to === id;
const hasUnreviewed = (graph: AtlasGraph, id: string) => graph.edges.some((e) => e.unreviewed && touches(e, id));

export default function AtlasPage() {
  const t = useT(atlasMessages);
  const compact = useCompact();
  const { manifests, loading } = useAtlasManifests();
  const registry = useRegistry();
  const owned = useInventory((s) => s.owned);
  const setOwned = useInventory((s) => s.setOwned);

  const graph = useMemo(() => buildAtlas(manifests, registry), [manifests, registry]);
  const layout = useMemo(() => layoutAtlas(graph), [graph]);

  const [view, setView] = useState<View>('graph');
  const [filter, setFilter] = useState<Filter>('all');
  const [selected, setSelected] = useState<string>();
  const [hover, setHover] = useState<string>();
  const shown: View = compact ? 'list' : view;

  const ownedIds = useMemo(() => new Set(Object.keys(owned).filter((k) => (owned[k] ?? 0) > 0)), [owned]);
  const avail = useMemo(() => (filter === 'kit' ? availability(graph, ownedIds) : undefined), [filter, graph, ownedIds]);
  const focus = useMemo(() => (selected && graph.byId.has(selected) ? focusOf(graph, selected) : undefined), [graph, selected]);

  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => e.key === 'Escape' && setSelected(undefined);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const select = (id: string | undefined) => setSelected((cur) => (cur === id ? undefined : id));
  const ctx: Ctx = { graph, focus, avail, selected, select, t };
  const experiments = graph.nodes.filter((n) => n.kind === 'experiment');
  const runnable = avail ? experiments.filter((n) => avail.nodes.has(n.id)).length : experiments.length;

  const kit = filter === 'kit' && (
    <section className="at-kit" aria-label={t('myKit')}>
      <h2>
        {t('myKit')} <span className="at-count tnum">{t('runnable', { n: runnable, total: experiments.length })}</span>
      </h2>
      <ul>
        {registry.map(({ descriptor: d, described }) => (
          <li key={d.id}>
            <label className="at-check">
              <input
                type="checkbox"
                checked={(owned[d.id] ?? 0) > 0}
                onChange={(e) => setOwned(d.id, e.target.checked ? Math.max(1, owned[d.id] ?? 0) : 0)}
              />
              <span className={cx(!described && 'at-muted')}>{d.name}</span>
            </label>
          </li>
        ))}
      </ul>
    </section>
  );

  const stage = loading ? (
    <p className="at-muted at-pad">{t('loading')}</p>
  ) : shown === 'graph' ? (
    <GraphView ctx={ctx} layout={layout} hover={hover} setHover={setHover} />
  ) : (
    <ListView ctx={ctx} layout={layout} inline={compact} />
  );

  return (
    <main className={cx('at', compact && 'is-compact')}>
      <header className="at-head">
        <h1>{t('title')}</h1>
        <div className="at-controls">
          <Segmented<Filter>
            label={t('kitFilter')}
            size="sm"
            value={filter}
            onChange={setFilter}
            options={[{ value: 'all', label: t('all') }, { value: 'kit', label: t('myKit') }]}
          />
          {!compact && (
            <Segmented<View>
              label={t('view')}
              size="sm"
              value={view}
              onChange={setView}
              options={[{ value: 'graph', label: t('graph') }, { value: 'list', label: t('list') }]}
            />
          )}
        </div>
      </header>

      {compact ? (
        <div className="at-phone">
          {kit && <div className="at-panel">{kit}</div>}
          <section className="at-stage" aria-label={t('list')}>
            {stage}
          </section>
          <div className="at-panel">
            <Legend t={t} />
          </div>
        </div>
      ) : (
        <div className="at-body">
          <aside className="at-panel" aria-label={t('details')}>
            {kit}
            {selected ? <Details ctx={ctx} /> : <p className="at-hint at-muted">{t('selectHint')}</p>}
            <Legend t={t} />
            {hover && <EdgeSource ctx={ctx} edge={graph.edges.find((e) => e.id === hover)} />}
          </aside>
          <section className="at-stage" aria-label={shown === 'graph' ? t('graph') : t('list')}>
            {stage}
          </section>
        </div>
      )}
    </main>
  );
}

// ---- Graph ----------------------------------------------------------------------------------

function nodeState(ctx: Ctx, id: string) {
  const role = ctx.focus?.nodes.get(id);
  return { role, lit: Boolean(role), dim: Boolean(ctx.focus) && !role, off: Boolean(ctx.avail) && !ctx.avail!.nodes.has(id) };
}

function onActivate(fn: () => void) {
  return (e: KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      fn();
    }
  };
}

function GraphView({ ctx, layout, hover, setHover }: { ctx: Ctx; layout: Layout; hover?: string; setHover: (id?: string) => void }) {
  const { graph, focus, avail, t } = ctx;
  // Lit edges are drawn last so they sit on top.
  const edges = [...graph.edges].sort((a, b) => Number(focus?.edges.has(a.id) ?? 0) - Number(focus?.edges.has(b.id) ?? 0));
  return (
    <svg
      className={cx('at-svg', focus && 'has-focus')}
      viewBox={`0 0 ${layout.width} ${layout.height}`}
      style={{ minWidth: Math.round(layout.width * MIN_SCALE) }}
      role="group"
      aria-label={t('graphLabel')}
      onClick={(e) => e.target === e.currentTarget && ctx.select(undefined)}
    >
      <defs>
        <marker id="at-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M0,1 L9,5 L0,9 z" fill="context-stroke" />
        </marker>
      </defs>
      {layout.columns.map((c) => (
        <text key={c.kind} className="at-colhead" x={c.x} y={HEADER - 18}>
          {t(`col.${c.kind}`)}
        </text>
      ))}
      <g>
        {edges.map((e) => {
          const a = layout.boxes.get(e.from);
          const b = layout.boxes.get(e.to);
          if (!a || !b) return null;
          const d = edgePath(a, b, e.kind === 'follows');
          return (
            <g
              key={e.id}
              className={cx(
                'at-edge',
                `k-${e.kind}`,
                e.unreviewed && 'is-unreviewed',
                focus?.edges.has(e.id) && 'is-lit',
                avail && !avail.edges.has(e.id) && 'is-off',
                hover === e.id && 'is-hover',
              )}
            >
              <path className="at-edge-line" d={d} markerEnd={e.kind === 'follows' ? 'url(#at-arrow)' : undefined} />
              <path className="at-edge-hit" d={d} onMouseEnter={() => setHover(e.id)} onMouseLeave={() => setHover(undefined)} />
            </g>
          );
        })}
      </g>
      <g>
        {COLUMN_ORDER.flatMap((k) => layout.order[k]).map((id) => {
          const b = layout.boxes.get(id)!;
          const n = graph.byId.get(id)!;
          const s = nodeState(ctx, id);
          const pill = (b.kind === 'curriculum' || b.kind === 'method' || b.kind === 'quantity') && b.lines.length === 1;
          const rx = pill ? b.h / 2 : 8;
          const label = `${t(`kind.${b.kind}`)}: ${n.label}${b.kind === 'curriculum' && hasUnreviewed(graph, id) ? `, ${t('unreviewed')}` : ''}${s.off ? `, ${t('notInKit')}` : ''}`;
          return (
            <g
              key={id}
              className={cx('at-node', `k-${b.kind}`, s.lit && 'is-lit', s.dim && 'is-dim', s.off && 'is-off', ctx.selected === id && 'is-selected', n.described === false && 'is-bare')}
              transform={`translate(${b.x},${b.y})`}
              tabIndex={0}
              role="button"
              aria-pressed={ctx.selected === id}
              aria-label={label}
              onClick={() => ctx.select(id)}
              onKeyDown={onActivate(() => ctx.select(id))}
            >
              {b.lines[b.lines.length - 1]?.endsWith('…') && <title>{n.label}</title>}
              <rect className="at-ring" x={-5} y={-5} width={b.w + 10} height={b.h + 10} rx={rx + 5} />
              <rect className="at-box" width={b.w} height={b.h} rx={rx} />
              <text x={pill ? 14 : 10} y={7 + FONT} fontSize={FONT}>
                {b.lines.map((l, i) => (
                  <tspan key={i} x={pill ? 14 : 10} dy={i ? 19 : 0}>
                    {l}
                  </tspan>
                ))}
              </text>
              {s.role && ROLE_KEY[s.role] && (
                <text className="at-role" x={-8} y={b.h / 2 + 5} textAnchor="end">
                  {t(ROLE_KEY[s.role]!)}
                </text>
              )}
            </g>
          );
        })}
      </g>
    </svg>
  );
}

// ---- List (keyboard alternative, and the phone view) -------------------------------------------

function ListView({ ctx, layout, inline }: { ctx: Ctx; layout: Layout; inline: boolean }) {
  const { t } = ctx;
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
    const items = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('button.at-item')];
    const i = items.indexOf(document.activeElement as HTMLButtonElement);
    if (i < 0) return;
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1 : i + (e.key === 'ArrowDown' ? 1 : -1);
    const target = items[Math.max(0, Math.min(items.length - 1, next))];
    if (target) {
      e.preventDefault();
      target.focus();
    }
  };
  return (
    <div className="at-list" onKeyDown={onKeyDown}>
      {COLUMN_ORDER.map((k) => (
        <section key={k}>
          <h2>
            {t(`col.${k}`)} <span className="at-count tnum">{layout.order[k].length}</span>
          </h2>
          <ul>
            {layout.order[k].map((id) => {
              const n = ctx.graph.byId.get(id)!;
              const s = nodeState(ctx, id);
              const open = ctx.selected === id;
              return (
                <li key={id}>
                  <button
                    type="button"
                    className={cx('at-item', s.lit && 'is-lit', s.dim && 'is-dim', s.off && 'is-off')}
                    aria-pressed={open}
                    {...(inline ? { 'aria-expanded': open } : {})}
                    onClick={() => ctx.select(id)}
                  >
                    <span>{n.label}</span>
                    {s.role && ROLE_KEY[s.role] && <span className="at-tag">{t(ROLE_KEY[s.role]!)}</span>}
                    {k === 'curriculum' && hasUnreviewed(ctx.graph, id) && <span className="at-tag at-tag-dotted">{t('unreviewed')}</span>}
                    {s.role && !ROLE_KEY[s.role] && s.role !== 'selected' && <span className="sr-only">{t('linked')}</span>}
                    {s.off && <span className="sr-only">{t('notInKit')}</span>}
                  </button>
                  {inline && open && (
                    <div className="at-inline">
                      <Details ctx={ctx} inline />
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}

// ---- Panel ----------------------------------------------------------------------------------

const GROUP_ORDER: EdgeKind[] = ['follows', 'curriculum', 'prerequisite', 'method', 'quantity', 'capability', 'observes'];

function Details({ ctx, inline = false }: { ctx: Ctx; inline?: boolean }) {
  const { graph, selected, avail, t } = ctx;
  const n = selected ? graph.byId.get(selected) : undefined;
  if (!n) return null;

  const edges = graph.edges.filter((e) => touches(e, n.id));
  const m = n.manifest;
  const off = avail && !avail.nodes.has(n.id);
  const unreviewed = n.kind === 'curriculum' && edges.some((e) => e.unreviewed);
  const missing =
    off && m
      ? m.apparatus.requires
          .filter((r) => !r.accepts.some((c) => graph.nodes.some((x) => x.module && avail!.nodes.has(x.id) && x.module.channels.some((ch) => ch.id === c))))
          .flatMap((r) => graph.nodes.filter((x) => x.module?.channels.some((ch) => r.accepts.includes(ch.id))).map((x) => x.label))
      : [];

  const kitLine =
    n.kind === 'module'
      ? off
        ? t('notInKitTitle')
        : t('inKit')
      : n.kind === 'experiment'
        ? off
          ? t('needs', { m: [...new Set(missing)].join(' / ') || t('aModule') })
          : t('runnableOne')
        : off
          ? t('notRunnable')
          : t('reachable');

  return (
    <section className="at-details" aria-live="polite">
      {!inline && <p className="at-eyebrow">{t(`kind.${n.kind}`)}</p>}
      <h2 className={cx(inline && 'sr-only')}>{n.label}</h2>
      {(n.kind === 'curriculum' || n.kind === 'method') && n.detail && <p className="at-muted">{n.detail}</p>}
      {unreviewed && (
        <p className="at-unreviewed">
          <Tag className="at-tag-dotted">{t('unreviewed')}</Tag> {t('unreviewedNote')}
        </p>
      )}
      {n.url && (
        <p>
          <a className="at-link" href={n.url} target="_blank" rel="noopener noreferrer">
            {t('readFramework')}
          </a>
        </p>
      )}
      {n.module && (
        <p className="at-muted">{n.described ? t('channels', { n: n.module.channels.length, status: n.module.status }) : t('noChannels')}</p>
      )}
      {avail && <p className={cx('at-kitline', off && 'is-off')}>{kitLine}</p>}
      {m && (
        <p>
          <Link className="at-link" to={`/lab/${m.id}`}>
            {t('openLab')}
          </Link>
        </p>
      )}
      {GROUP_ORDER.map((k) => {
        const group = edges.filter((e) => e.kind === k);
        if (!group.length) return null;
        const blocks =
          k === 'follows'
            ? [[t('doFirst'), group.filter((e) => e.to === n.id)] as const, [t('next'), group.filter((e) => e.from === n.id)] as const]
            : [[k === 'curriculum' && n.kind === 'curriculum' ? t('col.experiment') : t(`edge.${k}`), group] as const];
        return blocks.map(([label, list]) =>
          list.length ? (
            <div className="at-group" key={`${k}-${label}`}>
              <h3>{label}</h3>
              <ul>
                {list.map((e) => {
                  const other = graph.byId.get(e.from === n.id ? e.to : e.from)!;
                  return (
                    <li key={e.id}>
                      <button type="button" className="at-ref" onClick={() => ctx.select(other.id)}>
                        {other.label}
                      </button>
                      {e.unreviewed && n.kind !== 'curriculum' && <span className="at-tag at-tag-dotted">{t('unreviewed')}</span>}
                      <ul className="at-sources" aria-label={t('source')}>
                        {e.sources.map((s) => (
                          <li key={s}>{m && s.startsWith(`${m.id} `) ? s.slice(m.id.length + 1) : s}</li>
                        ))}
                      </ul>
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : null,
        );
      })}
    </section>
  );
}

function Legend({ t }: { t: T }) {
  const rows = [
    ['at-legend-solid', t('legend.declared')],
    ['at-legend-dash', t('legend.named')],
    ['at-legend-dot', t('legend.unreviewed')],
  ] as const;
  return (
    <section className="at-legend" aria-label={t('legend')}>
      {rows.map(([cls, text]) => (
        <p key={cls}>
          <svg width="28" height="8" aria-hidden="true">
            <line x1="0" y1="4" x2="28" y2="4" className={cls} />
          </svg>
          {text}
        </p>
      ))}
    </section>
  );
}

function EdgeSource({ ctx, edge }: { ctx: Ctx; edge?: AtlasEdge }) {
  if (!edge) return null;
  const { graph, t } = ctx;
  return (
    <section className="at-hover" aria-live="polite">
      <p className="at-eyebrow">
        {t(`edge.${edge.kind}`)}
        {edge.unreviewed && <span className="at-tag at-tag-dotted">{t('unreviewed')}</span>}
      </p>
      <p className="at-hover-pair">
        {graph.byId.get(edge.from)?.label} → {graph.byId.get(edge.to)?.label}
      </p>
      <ul className="at-sources">
        {edge.sources.map((s) => (
          <li key={s}>{s}</li>
        ))}
      </ul>
    </section>
  );
}
