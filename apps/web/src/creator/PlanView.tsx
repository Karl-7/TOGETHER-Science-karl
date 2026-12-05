// The plan a teacher checks before a lab is built: a flowchart of the lesson, the board with each module in its
// port, and the parts list with counts. Ports come from assignPorts (code), never from the model.
import { useMemo } from 'react';
import { Hammer, RotateCcw } from 'lucide-react';
import {
  BOARDS, assignPorts, moduleById, partCounts, planBoard, NODE_KINDS,
  type BoardDef, type BoardId, type NodeKind, type Plan, type PortsResult,
} from '@together/labgen/plan';
import { Button, Segmented } from '../design';
import { useT } from '../i18n';
import { creatorMessages } from './messages';
import { LABEL_FONT, LINE_H, layoutFlow, wrapText, type FlowBox } from './flowLayout';

/** A module's name without the part number in brackets. */
const shortName = (id: string) => (moduleById(id)?.name ?? id).split(' (')[0]!;
/** The slot number a port id carries ("port_7" is slot 7). */
const slot = (port: string) => port.replace(/^port_/, '');
/** Ports the board's name counts: module ports plus reserved ones. */
const portCount = (b: BoardDef) => b.ports.length + b.reserved.length;

export interface PlanViewProps {
  plan: Plan;
  onBoard: (board: BoardId) => void;
  onBuild: () => void;
  onStartOver: () => void;
  /** A plan or a build is on its way: the actions wait. */
  busy?: boolean;
}

export function PlanView({ plan, onBoard, onBuild, onStartOver, busy }: PlanViewProps) {
  const t = useT(creatorMessages);
  const boardId = planBoard(plan);
  const board = BOARDS.find((b) => b.id === boardId)!;
  const ports = useMemo(() => assignPorts(boardId, plan.parts), [boardId, plan.parts]);
  return (
    <article className="pv" aria-label={t('plan.eyebrow')}>
      <header className="pv-head">
        <div className="pv-head__text">
          <p className="pv-eyebrow">{t('plan.eyebrow')}</p>
          <h2 className="pv-title">{plan.title}</h2>
          <p className="pv-goal">{plan.goal}</p>
        </div>
        <div className="pv-head__actions">
          <Button variant="secondary" icon={<RotateCcw size={16} />} disabled={busy} onClick={onStartOver}>
            {t('plan.startOver')}
          </Button>
          <Button variant="primary" icon={<Hammer size={16} />} disabled={busy} onClick={onBuild}>
            {t('plan.build')}
          </Button>
        </div>
      </header>
      <div className="pv-body">
        <section className="pv-card pv-card--flow">
          <h3 className="pv-h">{t('plan.flow')}</h3>
          <FlowChart flow={plan.flow} />
          <ul className="pv-legend" aria-label={t('plan.legend')}>
            {NODE_KINDS.filter((k) => k !== 'start' && k !== 'end').map((k) => (
              <li key={k} data-kind={k}>
                <span className="pv-legend__swatch" aria-hidden="true" />
                {t(`plan.kind.${k}`)}
              </li>
            ))}
          </ul>
        </section>
        <div className="pv-side">
          <section className="pv-card">
            <div className="pv-card__head">
              <h3 className="pv-h">{t('plan.board')}</h3>
              <Segmented
                size="sm"
                label={t('plan.boardPick')}
                value={boardId}
                onChange={(v) => onBoard(v)}
                options={[...BOARDS].sort((a, b) => portCount(a) - portCount(b)).map((b) => ({ value: b.id, label: t('plan.boardShort', { n: String(portCount(b)) }), disabled: busy }))}
              />
            </div>
            <p className="pv-board-name">{board.name}</p>
            {!ports.ok && <NoFit ports={ports} onBoard={onBoard} />}
            <BoardDiagram board={board} ports={ports} />
          </section>
          <section className="pv-card">
            <h3 className="pv-h">{t('plan.parts')}</h3>
            <PartsList plan={plan} ports={ports} board={board} />
          </section>
        </div>
      </div>
    </article>
  );
}

function NoFit({ ports, onBoard }: { ports: Extract<PortsResult, { ok: false }>; onBoard: (b: BoardId) => void }) {
  const t = useT(creatorMessages);
  const fits = ports.fits ? BOARDS.find((b) => b.id === ports.fits) : undefined;
  const why = ports.why.kind === 'ports' ? 'plan.needPorts' : 'plan.needPairs';
  return (
    <div className="pv-nofit" role="alert">
      <p>
        {t(why, { needed: String(ports.why.needed), available: String(ports.why.available) })} {fits ? '' : t('plan.noBoard')}
      </p>
      {fits && (
        <Button size="sm" variant="secondary" onClick={() => onBoard(fits.id)}>
          {t('plan.useBoard', { board: fits.name })}
        </Button>
      )}
    </div>
  );
}

function boxShape(b: FlowBox) {
  const { x, y, w, h } = b;
  if (b.kind === 'decide') {
    const k = Math.min(18, h / 2);
    return <polygon points={`${x + k},${y} ${x + w - k},${y} ${x + w},${y + h / 2} ${x + w - k},${y + h} ${x + k},${y + h} ${x},${y + h / 2}`} />;
  }
  const r = b.kind === 'start' || b.kind === 'end' ? h / 2 : 8;
  return <rect x={x} y={y} width={w} height={h} rx={r} ry={r} />;
}

export function FlowChart({ flow }: { flow: Plan['flow'] }) {
  const t = useT(creatorMessages);
  const layout = useMemo(() => layoutFlow(flow), [flow]);
  const m = 6;
  return (
    <div className="pv-flow">
      <svg
        className="pv-flow__svg"
        viewBox={`${-m} ${-m} ${layout.width + 2 * m} ${layout.height + 2 * m}`}
        width={layout.width + 2 * m}
        role="img"
        aria-label={t('plan.flowLabel')}
      >
        <defs>
          <marker id="pv-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M0,0 L10,5 L0,10 z" className="pv-arrowhead" />
          </marker>
        </defs>
        {layout.arrows.map((a, i) => (
          <polyline key={`e${i}`} className="pv-edge" data-back={a.back || undefined} points={a.points.map((p) => p.join(',')).join(' ')} markerEnd="url(#pv-arrow)" />
        ))}
        {layout.boxes.map((b) => (
          <g key={b.id} className="pv-node" data-kind={b.kind}>
            <title>{`${t(`plan.kind.${b.kind}` as `plan.kind.${NodeKind}`)}: ${b.lines.join(' ')}`}</title>
            {boxShape(b)}
            <text x={b.x + b.w / 2} y={b.y + b.h / 2 - ((b.lines.length - 1) * LINE_H) / 2} dominantBaseline="central" textAnchor="middle">
              {b.lines.map((l, i) => (
                <tspan key={i} x={b.x + b.w / 2} dy={i === 0 ? 0 : LINE_H}>
                  {l}
                </tspan>
              ))}
            </text>
          </g>
        ))}
        {layout.arrows.map((a, i) =>
          a.label ? (
            <text key={`l${i}`} className="pv-edge-label" x={a.labelAt[0]} y={a.labelAt[1]} textAnchor={a.labelAnchor} dominantBaseline="central" fontSize={LABEL_FONT}>
              {a.label}
            </text>
          ) : null,
        )}
      </svg>
    </div>
  );
}

const CELL_W = 96;
const CELL_H = 58;
const GAP = 8;
const PAD = 12;

export function BoardDiagram({ board, ports }: { board: BoardDef; ports: PortsResult }) {
  const t = useT(creatorMessages);
  const cells = new Map<string, { r: number; c: number }>();
  board.layout.forEach((row, r) => row.forEach((cell, c) => cell && cells.set(cell, { r, c })));
  const at = (port: string) => cells.get(slot(port));
  const cols = Math.max(...board.layout.map((r) => r.length));
  const rect = (r: number, c: number) => ({ x: PAD + c * (CELL_W + GAP), y: PAD + r * (CELL_H + GAP), w: CELL_W, h: CELL_H });
  const width = 2 * PAD + cols * CELL_W + (cols - 1) * GAP;
  const height = 2 * PAD + board.layout.length * CELL_H + (board.layout.length - 1) * GAP;
  const placed = ports.ok ? ports.placements : [];
  const occupied = new Set(placed.flatMap((p) => p.ports));

  const modules = placed.flatMap((p, i) => {
    const spots = p.ports.map(at).filter((s): s is { r: number; c: number } => !!s);
    const [a, b] = spots;
    // A pair of neighbouring cells is drawn as one module spanning both; anything else cell by cell.
    const together = a && b && Math.abs(a.r - b.r) + Math.abs(a.c - b.c) === 1;
    const boxes = together
      ? [(() => {
          const ra = rect(a.r, a.c);
          const rb = rect(b.r, b.c);
          const x = Math.min(ra.x, rb.x);
          const y = Math.min(ra.y, rb.y);
          return { x, y, w: Math.max(ra.x, rb.x) + CELL_W - x, h: Math.max(ra.y, rb.y) + CELL_H - y };
        })()]
      : spots.map((s) => rect(s.r, s.c));
    const name = shortName(p.module);
    return boxes.map((bx, k) => {
      const lines = wrapText(name, (bx.w - 10) / 11).slice(0, 2);
      return (
        <g key={`m${i}-${k}`} className="pv-port pv-port--used" data-module={p.module}>
          <title>{`${p.ports.map(slot).join('+')}: ${moduleById(p.module)?.name ?? p.module}`}</title>
          <rect x={bx.x} y={bx.y} width={bx.w} height={bx.h} rx={8} />
          <text className="pv-port__num" x={bx.x + 7} y={bx.y + 12}>
            {p.ports.map(slot).join('+')}
          </text>
          <text className="pv-port__name" x={bx.x + bx.w / 2} y={bx.y + bx.h / 2 + 6} textAnchor="middle">
            {lines.map((l, j) => (
              <tspan key={j} x={bx.x + bx.w / 2} dy={j === 0 ? (lines.length > 1 ? -6 : 0) : 13}>
                {l}
              </tspan>
            ))}
          </text>
        </g>
      );
    });
  });

  return (
    <svg className="pv-board" viewBox={`0 0 ${width} ${height}`} width={width} role="img" aria-label={t('plan.boardLabel', { board: board.name })}>
      <rect className="pv-board__pcb" x={0} y={0} width={width} height={height} rx={14} />
      {board.layout.flatMap((row, r) =>
        row.map((cell, c) => {
          if (!cell) return null;
          const { x, y, w, h } = rect(r, c);
          const reserved = board.reserved.find((x) => x.label === cell);
          if (reserved)
            return (
              <g key={`${r}-${c}`} className="pv-port pv-port--reserved">
                <title>{t('plan.reserved')}</title>
                <rect x={x} y={y} width={w} height={h} rx={8} />
                <text x={x + w / 2} y={y + h / 2} textAnchor="middle" dominantBaseline="central">
                  {cell}
                </text>
              </g>
            );
          if (occupied.has(`port_${cell}`)) return null;
          return (
            <g key={`${r}-${c}`} className="pv-port pv-port--free">
              <rect x={x} y={y} width={w} height={h} rx={8} />
              <text className="pv-port__num" x={x + 7} y={y + 12}>
                {cell}
              </text>
              <text x={x + w / 2} y={y + h / 2 + 6} textAnchor="middle">
                {t('plan.free')}
              </text>
            </g>
          );
        }),
      )}
      {modules}
    </svg>
  );
}

function PartsList({ plan, ports, board }: { plan: Plan; ports: PortsResult; board: BoardDef }) {
  const t = useT(creatorMessages);
  const counts = partCounts(plan.parts);
  const used = plan.parts.reduce((n, p) => n + (moduleById(p.module)?.ports ?? 0), 0);
  const portsOf = (module: string) =>
    ports.ok
      ? ports.placements
          .filter((p) => p.module === module)
          .map((p) => p.ports.map(slot).join('+'))
          .join(', ')
      : '';
  return (
    <>
      <ul className="pv-parts">
        {counts.map((c) => (
          <li key={c.module} className="pv-part">
            <span className="pv-part__count tnum">{c.count}×</span>
            <span className="pv-part__text">
              <span className="pv-part__name">{moduleById(c.module)?.name ?? c.module}</span>
              <span className="pv-part__purpose">{c.purposes.join('; ')}</span>
            </span>
            {portsOf(c.module) && <span className="pv-part__ports tnum">{t('plan.portsAt', { ports: portsOf(c.module) })}</span>}
          </li>
        ))}
      </ul>
      <p className="pv-total tnum">
        {t('plan.total', { modules: String(plan.parts.length), used: String(used), ports: String(board.ports.length) })}
      </p>
    </>
  );
}
