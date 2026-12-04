// Science Atlas: curriculum, prerequisites, methods, experiments, quantities and instruments as one
// graph. Every line comes from package or registry metadata, and its source is shown on hover.
import { useEffect, useMemo, useState, type KeyboardEvent } from 'react';
import { Link } from 'react-router-dom';
import { Segmented, cx } from '../design';
import { useInventory, useRegistry } from '../library/data/inventory';
import { useAtlasManifests } from './useAtlasData';
import {
  COLUMN_LABEL,
  COLUMN_ORDER,
  EDGE_LABEL,
  availability,
  buildAtlas,
  focusOf,
  type AtlasEdge,
  type AtlasGraph,
  type EdgeKind,
  type Focus,
  type NodeKind,
  type Role,
} from './graph';
import { FONT, HEADER, edgePath, layoutAtlas, type Layout } from './layout';
import './atlas.css';

type View = 'graph' | 'list';
type Filter = 'all' | 'kit';

const KIND_NAME: Record<NodeKind, string> = {
  curriculum: 'Curriculum',
  concept: 'Prerequisite',
  method: 'Method',
  experiment: 'Experiment',
  quantity: 'Quantity',
  module: 'Instrument',
};

const ROLE_TEXT: Partial<Record<Role, string>> = { before: 'do first', after: 'next' };

interface Ctx {
  graph: AtlasGraph;
  focus?: Focus;
  avail?: { nodes: Set<string>; edges: Set<string> };
  selected?: string;
  select: (id: string | undefined) => void;
}

export default function AtlasPage() {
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

  const ownedIds = useMemo(() => new Set(Object.keys(owned).filter((k) => (owned[k] ?? 0) > 0)), [owned]);
  const avail = useMemo(() => (filter === 'kit' ? availability(graph, ownedIds) : undefined), [filter, graph, ownedIds]);
  const focus = useMemo(() => (selected && graph.byId.has(selected) ? focusOf(graph, selected) : undefined), [graph, selected]);

  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => e.key === 'Escape' && setSelected(undefined);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const select = (id: string | undefined) => setSelected((cur) => (cur === id ? undefined : id));
  const ctx: Ctx = { graph, focus, avail, selected, select };
  const experiments = graph.nodes.filter((n) => n.kind === 'experiment');
  const runnable = avail ? experiments.filter((n) => avail.nodes.has(n.id)).length : experiments.length;

  return (
    <main className="at">
      <header className="at-head">
        <h1>Atlas</h1>
        <div className="at-controls">
          <Segmented<Filter>
            label="Modules"
            size="sm"
            value={filter}
            onChange={setFilter}
            options={[{ value: 'all', label: 'All' }, { value: 'kit', label: 'My kit' }]}
          />
          <Segmented<View>
            label="View"
            size="sm"
            value={view}
            onChange={setView}
            options={[{ value: 'graph', label: 'Graph' }, { value: 'list', label: 'List' }]}
          />
        </div>
      </header>

      <div className="at-body">
        <aside className="at-panel" aria-label="Details">
          {filter === 'kit' && (
            <section className="at-kit" aria-label="My kit">
              <h2>
                My kit <span className="at-count">{runnable}/{experiments.length} runnable</span>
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
          )}
          <Details ctx={ctx} />
          <Legend />
          {hover && <EdgeSource graph={graph} edge={graph.edges.find((e) => e.id === hover)} />}
        </aside>

        <section className="at-stage" aria-label={view === 'graph' ? 'Graph' : 'List'}>
          {loading ? (
            <p className="at-muted at-pad">Loading…</p>
          ) : view === 'graph' ? (
            <GraphView ctx={ctx} layout={layout} hover={hover} setHover={setHover} />
          ) : (
            <ListView ctx={ctx} layout={layout} />
          )}
        </section>
      </div>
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
  const { graph, focus, avail } = ctx;
  // Lit edges are drawn last so they sit on top.
  const edges = [...graph.edges].sort((a, b) => Number(focus?.edges.has(a.id) ?? 0) - Number(focus?.edges.has(b.id) ?? 0));
  return (
    <svg
      className={cx('at-svg', focus && 'has-focus')}
      viewBox={`0 0 ${layout.width} ${layout.height}`}
      style={{ minWidth: Math.round(layout.width * 0.66) }}
      role="group"
      aria-label="Science Atlas graph"
      onClick={(e) => e.target === e.currentTarget && ctx.select(undefined)}
    >
      <defs>
        <marker id="at-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M0,1 L9,5 L0,9 z" fill="context-stroke" />
        </marker>
      </defs>
      {layout.columns.map((c) => (
        <text key={c.kind} className="at-colhead" x={c.x} y={HEADER - 18}>
          {COLUMN_LABEL[c.kind]}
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
          const pill = b.kind === 'curriculum' || b.kind === 'method' || b.kind === 'quantity';
          return (
            <g
              key={id}
              className={cx('at-node', `k-${b.kind}`, s.lit && 'is-lit', s.dim && 'is-dim', s.off && 'is-off', ctx.selected === id && 'is-selected', n.described === false && 'is-bare')}
              transform={`translate(${b.x},${b.y})`}
              tabIndex={0}
              role="button"
              aria-pressed={ctx.selected === id}
              aria-label={`${KIND_NAME[b.kind]}: ${n.label}${s.off ? ', not in kit' : ''}`}
              onClick={() => ctx.select(id)}
              onKeyDown={onActivate(() => ctx.select(id))}
            >
              {b.lines[b.lines.length - 1]?.endsWith('…') && <title>{n.label}</title>}
              <rect width={b.w} height={b.h} rx={pill ? b.h / 2 : 8} />
              <text x={pill ? 14 : 10} y={7 + FONT} fontSize={b.kind === 'method' ? FONT - 1 : FONT}>
                {b.lines.map((l, i) => (
                  <tspan key={i} x={pill ? 14 : 10} dy={i ? 19 : 0}>
                    {l}
                  </tspan>
                ))}
              </text>
              {s.role && ROLE_TEXT[s.role] && (
                <text className="at-role" x={-8} y={b.h / 2 + 5} textAnchor="end">
                  {ROLE_TEXT[s.role]}
                </text>
              )}
            </g>
          );
        })}
      </g>
    </svg>
  );
}

// ---- List (keyboard alternative) ------------------------------------------------------------

function ListView({ ctx, layout }: { ctx: Ctx; layout: Layout }) {
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
    const items = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('button.at-item')];
    const i = items.indexOf(document.activeElement as HTMLButtonElement);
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
            {COLUMN_LABEL[k]} <span className="at-count">{layout.order[k].length}</span>
          </h2>
          <ul>
            {layout.order[k].map((id) => {
              const n = ctx.graph.byId.get(id)!;
              const s = nodeState(ctx, id);
              return (
                <li key={id}>
                  <button
                    type="button"
                    className={cx('at-item', s.lit && 'is-lit', s.dim && 'is-dim', s.off && 'is-off')}
                    aria-pressed={ctx.selected === id}
                    onClick={() => ctx.select(id)}
                  >
                    <span className={cx(k === 'method' && 'at-mono')}>{n.label}</span>
                    {s.role && ROLE_TEXT[s.role] && <span className="at-tag">{ROLE_TEXT[s.role]}</span>}
                    {s.role && !ROLE_TEXT[s.role] && s.role !== 'selected' && <span className="sr-only">linked</span>}
                    {s.off && <span className="sr-only">not in kit</span>}
                  </button>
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

function Details({ ctx }: { ctx: Ctx }) {
  const { graph, selected, avail } = ctx;
  const n = selected ? graph.byId.get(selected) : undefined;
  if (!n) {
    return null;
  }

  const edges = graph.edges.filter((e) => e.from === n.id || e.to === n.id);
  const m = n.manifest;
  const off = avail && !avail.nodes.has(n.id);
  const missing =
    off && m
      ? m.apparatus.requires
          .filter((r) => !r.accepts.some((c) => graph.nodes.some((x) => x.module && avail!.nodes.has(x.id) && x.module.channels.some((ch) => ch.id === c))))
          .flatMap((r) => graph.nodes.filter((x) => x.module?.channels.some((ch) => r.accepts.includes(ch.id))).map((x) => x.label))
      : [];

  return (
    <section className="at-details" aria-live="polite">
      <p className="at-eyebrow">{KIND_NAME[n.kind]}</p>
      <h2 className={cx(n.kind === 'method' && 'at-mono')}>{n.label}</h2>
      {n.kind === 'curriculum' && <p className="at-muted">{n.detail}</p>}
      {n.module && <p className="at-muted">{n.described ? `${n.module.channels.length} channels · ${n.module.status}` : 'No channels'}</p>}
      {avail && (
        <p className={cx('at-kitline', off && 'is-off')}>
          {n.kind === 'module'
            ? off
              ? 'Not in kit'
              : 'In kit'
            : n.kind === 'experiment'
              ? off
                ? `Needs ${[...new Set(missing)].join(' or ') || 'a module'}`
                : 'Runnable'
              : off
                ? 'Not runnable'
                : 'Reachable'}
        </p>
      )}
      {m && (
        <p>
          <Link className="at-link" to={`/lab/${m.id}`}>
            Open in Lab
          </Link>
        </p>
      )}
      {GROUP_ORDER.map((k) => {
        const group = edges.filter((e) => e.kind === k);
        if (!group.length) return null;
        const title = k === 'follows' ? undefined : EDGE_LABEL[k];
        const before = group.filter((e) => e.to === n.id);
        const after = group.filter((e) => e.from === n.id);
        const blocks = k === 'follows' ? [['Do first', before] as const, ['Next', after] as const] : [[title!, group] as const];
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
                        <span className={cx(other.kind === 'method' && 'at-mono')}>{other.label}</span>
                      </button>
                      <ul className="at-sources">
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

function Legend() {
  return (
    <section className="at-legend" aria-label="Legend">
      <p>
        <svg width="28" height="8" aria-hidden="true">
          <line x1="0" y1="4" x2="28" y2="4" className="at-legend-solid" />
        </svg>
        Declared
      </p>
      <p>
        <svg width="28" height="8" aria-hidden="true">
          <line x1="0" y1="4" x2="28" y2="4" className="at-legend-dash" />
        </svg>
        Named in prerequisite
      </p>
    </section>
  );
}

function EdgeSource({ graph, edge }: { graph: AtlasGraph; edge?: AtlasEdge }) {
  if (!edge) return null;
  return (
    <section className="at-hover" aria-live="polite">
      <p className="at-eyebrow">{EDGE_LABEL[edge.kind]}</p>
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
