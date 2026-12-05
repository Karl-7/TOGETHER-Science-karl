// Deterministic layered layout: one column per node kind, experiments in the middle.
// Rows are ordered by the average position of linked experiments, so edges stay short and calm.
import { COLUMN_ORDER, type AtlasEdge, type AtlasGraph, type NodeKind } from './graph';

export interface Box {
  id: string;
  kind: NodeKind;
  x: number;
  y: number;
  w: number;
  h: number;
  lines: string[];
}

export interface Column {
  kind: NodeKind;
  x: number;
  w: number;
}

export interface Layout {
  width: number;
  height: number;
  columns: Column[];
  boxes: Map<string, Box>;
  /** Row order per column (for keyboard order and the list view). */
  order: Record<NodeKind, string[]>;
}

export const FONT = 15;
const LINE = 19;
const PAD_Y = 7;
const ROW_GAP = 10;
const GAP = 44;
const MARGIN = 16;
export const HEADER = 40;
/** The graph never draws smaller than this, so 15px text stays at or above 12px on screen. */
export const MIN_SCALE = 0.8;

const COL_W: Record<NodeKind, number> = { curriculum: 128, concept: 236, method: 170, experiment: 262, quantity: 168, module: 214 };
const MAX_LINES: Record<NodeKind, number> = { curriculum: 1, concept: 2, method: 2, experiment: 2, quantity: 1, module: 2 };
/** Approximate glyph width in em. */
const EM: Record<NodeKind, number> = { curriculum: 0.6, concept: 0.53, method: 0.53, experiment: 0.53, quantity: 0.55, module: 0.53 };

/** Greedy word wrap to `maxLines`, ellipsis on overflow. Pure and deterministic. */
export function wrap(text: string, maxChars: number, maxLines: number): string[] {
  const all: string[] = [];
  for (const w of text.trim().split(/\s+/)) {
    const last = all[all.length - 1];
    if (last !== undefined && `${last} ${w}`.length <= maxChars) all[all.length - 1] = `${last} ${w}`;
    else all.push(w);
  }
  const cut = (s: string) => (s.length > maxChars ? `${s.slice(0, maxChars - 1).trimEnd()}…` : s);
  const lines = all.slice(0, maxLines).map(cut);
  if (all.length > maxLines && lines.length) {
    const last = lines[lines.length - 1]!.replace(/…$/, '');
    lines[lines.length - 1] = `${last.length >= maxChars ? last.slice(0, maxChars - 1).trimEnd() : last}…`;
  }
  return lines;
}

export function layoutAtlas(graph: AtlasGraph): Layout {
  const byKind = (k: NodeKind) => graph.nodes.filter((n) => n.kind === k);
  const neighbours = new Map<string, string[]>();
  const link = (a: string, b: string) => {
    neighbours.set(a, [...(neighbours.get(a) ?? []), b]);
    neighbours.set(b, [...(neighbours.get(b) ?? []), a]);
  };
  graph.edges.filter((e: AtlasEdge) => e.kind !== 'follows').forEach((e) => link(e.from, e.to));

  const famOrder = (id: string) => graph.byId.get(id)?.manifest?.family ?? '';
  const experiments = byKind('experiment')
    .map((n) => n.id)
    .sort((a, b) => famOrder(a).localeCompare(famOrder(b)) || graph.byId.get(a)!.label.localeCompare(graph.byId.get(b)!.label));
  const rank = new Map(experiments.map((id, i) => [id, i]));

  /** Average rank among neighbours that already have a rank; undefined when none do. */
  const bary = (id: string, ranks: Map<string, number>) => {
    const r = (neighbours.get(id) ?? []).map((n) => ranks.get(n)).filter((v): v is number => v !== undefined);
    return r.length ? r.reduce((s, v) => s + v, 0) / r.length : undefined;
  };
  const sortBy = (ids: string[], ranks: Map<string, number>) =>
    ids
      .map((id) => ({ id, b: bary(id, ranks), label: graph.byId.get(id)!.label }))
      .sort((a, b) => (a.b ?? Infinity) - (b.b ?? Infinity) || a.label.localeCompare(b.label))
      .map((x) => x.id);

  const order = {} as Record<NodeKind, string[]>;
  order.experiment = experiments;
  for (const k of ['curriculum', 'concept', 'method'] as const) order[k] = sortBy(byKind(k).map((n) => n.id), rank);
  // Quantities used by experiments first, then modules by experiments (or by quantities), then
  // quantities only an instrument observes, placed next to their instruments.
  const qIds = byKind('quantity').map((n) => n.id);
  const usedQ = sortBy(qIds.filter((id) => bary(id, rank) !== undefined), rank);
  const qRank = new Map(usedQ.map((id, i) => [id, i]));
  const modIds = byKind('module').map((n) => n.id);
  const modScore = (id: string) => {
    const e = bary(id, rank);
    if (e !== undefined) return e;
    const q = bary(id, qRank);
    return q !== undefined ? (q / Math.max(1, usedQ.length)) * experiments.length + 0.5 : undefined;
  };
  order.module = modIds
    .map((id) => ({ id, s: modScore(id), d: graph.byId.get(id)!.described ? 0 : 1, label: graph.byId.get(id)!.label }))
    .sort((a, b) => a.d - b.d || (a.s ?? Infinity) - (b.s ?? Infinity) || a.label.localeCompare(b.label))
    .map((x) => x.id);
  const mRank = new Map(order.module.map((id, i) => [id, (i / Math.max(1, order.module.length)) * usedQ.length]));
  const restQ = sortBy(qIds.filter((id) => !qRank.has(id)), mRank);
  order.quantity = [...usedQ, ...restQ];

  const columns: Column[] = [];
  let x = MARGIN;
  for (const k of COLUMN_ORDER) {
    columns.push({ kind: k, x, w: COL_W[k] });
    x += COL_W[k] + GAP;
  }
  const width = x - GAP + MARGIN;

  const boxes = new Map<string, Box>();
  const heights: Record<string, number> = {};
  for (const col of columns) {
    let y = 0;
    const maxChars = Math.floor((col.w - 20) / (FONT * EM[col.kind]));
    for (const id of order[col.kind]) {
      const lines = wrap(graph.byId.get(id)!.label, maxChars, MAX_LINES[col.kind]);
      const h = lines.length * LINE + PAD_Y * 2;
      boxes.set(id, { id, kind: col.kind, x: col.x, y, w: col.w, h, lines });
      y += h + ROW_GAP;
    }
    heights[col.kind] = Math.max(0, y - ROW_GAP);
  }
  const tallest = Math.max(0, ...Object.values(heights));
  // Centre each column vertically under its header.
  for (const b of boxes.values()) b.y += HEADER + (tallest - (heights[b.kind] ?? 0)) / 2;
  return { width, height: HEADER + tallest + MARGIN * 2, columns, boxes, order };
}

/** Smooth path between two boxes; `follows` loops on the right side of the experiment column. */
export function edgePath(a: Box, b: Box, follows: boolean): string {
  if (follows) {
    const x = a.x + a.w;
    const y1 = a.y + a.h / 2;
    const y2 = b.y + b.h / 2;
    const k = 26 + Math.min(40, Math.abs(y2 - y1) * 0.18);
    return `M${x},${y1} C${x + k},${y1} ${x + k},${y2} ${x + 4},${y2}`;
  }
  const x1 = a.x + a.w;
  const y1 = a.y + a.h / 2;
  const x2 = b.x;
  const y2 = b.y + b.h / 2;
  const dx = Math.max(30, (x2 - x1) * 0.45);
  return `M${x1},${y1} C${x1 + dx},${y1} ${x2 - dx},${y2} ${x2},${y2}`;
}
