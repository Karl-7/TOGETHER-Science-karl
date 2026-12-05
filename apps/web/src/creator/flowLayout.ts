// Lays out a plan's flowchart top to bottom: layers by longest path from the start, loops drawn as back edges up
// the right-hand side. Pure geometry in SVG pixels; PlanView draws it.
import type { NodeKind, Plan } from '@together/labgen/plan';

/** Drawing settings (pixels). Text width is estimated from the font size: wide (CJK) characters take a full em. */
const BOX_W = 232;
const FONT = 13;
export const LINE_H = 17;
const PAD_X = 14;
const PAD_Y = 10;
const H_GAP = 28;
const V_GAP = 40;
const RAIL_GAP = 18;
/** Edge labels are drawn at this font size. */
export const LABEL_FONT = 11;

export interface FlowBox {
  id: string;
  kind: NodeKind;
  lines: string[];
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface FlowArrow {
  from: string;
  to: string;
  label?: string;
  /** Polyline ending at the target's edge. */
  points: [number, number][];
  /** Where the label sits, and whether it starts there (beside a vertical line) or is centred on it. */
  labelAt: [number, number];
  labelAnchor: 'start' | 'middle';
  /** A loop back to an earlier step. */
  back: boolean;
}

export interface FlowLayout {
  boxes: FlowBox[];
  arrows: FlowArrow[];
  width: number;
  height: number;
}

const wide = (ch: string) => (ch.codePointAt(0) ?? 0) >= 0x2e80;
const emWidth = (s: string) => [...s].reduce((n, ch) => n + (wide(ch) ? 1 : 0.56), 0);

/** Wrap text to lines of at most `em` font-size units: at spaces, or anywhere between wide characters. */
export function wrapText(text: string, em: number): string[] {
  const lines: string[] = [];
  let line = '';
  // Tokens: runs of narrow non-space characters, single wide characters, spaces.
  for (const tok of text.match(/[⺀-￿]|[^\s⺀-￿]+|\s+/gu) ?? []) {
    if (/^\s+$/.test(tok)) {
      if (line) line += ' ';
      continue;
    }
    if (line && emWidth(line + tok) > em) {
      lines.push(line.trimEnd());
      line = '';
    }
    line += tok;
  }
  if (line.trim()) lines.push(line.trimEnd());
  return lines.length ? lines : [''];
}

export function layoutFlow(flow: Plan['flow']): FlowLayout {
  const ids = flow.nodes.map((n) => n.id);
  const out = new Map<string, Plan['flow']['edges']>(ids.map((id) => [id, []]));
  for (const e of flow.edges) out.get(e.from)?.push(e);

  // Depth-first from the start (then from anything unreached) to find back edges and a topological order.
  const back = new Set<Plan['flow']['edges'][number]>();
  const state = new Map<string, 'open' | 'done'>();
  const post: string[] = [];
  const visit = (id: string) => {
    state.set(id, 'open');
    for (const e of out.get(id) ?? []) {
      const s = state.get(e.to);
      if (s === 'open') back.add(e);
      else if (!s) visit(e.to);
    }
    state.set(id, 'done');
    post.push(id);
  };
  const start = flow.nodes.find((n) => n.kind === 'start')?.id;
  if (start) visit(start);
  for (const id of ids) if (!state.has(id)) visit(id);
  const order = post.reverse();

  // Longest-path layers over the forward edges.
  const layer = new Map<string, number>(ids.map((id) => [id, 0]));
  for (const id of order) for (const e of out.get(id) ?? []) if (!back.has(e)) layer.set(e.to, Math.max(layer.get(e.to)!, layer.get(id)! + 1));
  const layers: string[][] = [];
  for (const id of order) (layers[layer.get(id)!] ??= []).push(id);

  // One top-down pass ordering each layer by the mean position of its parents.
  const pos = new Map<string, number>();
  const parents = new Map<string, string[]>(ids.map((id) => [id, []]));
  for (const e of flow.edges) if (!back.has(e)) parents.get(e.to)?.push(e.from);
  for (const row of layers) {
    const key = (id: string) => {
      const ps = parents.get(id)!.filter((p) => pos.has(p));
      return ps.length ? ps.reduce((n, p) => n + pos.get(p)!, 0) / ps.length : order.indexOf(id);
    };
    row.sort((a, b) => key(a) - key(b));
    row.forEach((id, i) => pos.set(id, i - (row.length - 1) / 2));
  }

  const node = new Map(flow.nodes.map((n) => [n.id, n]));
  const textEm = (BOX_W - 2 * PAD_X) / FONT;
  const lines = new Map(flow.nodes.map((n) => [n.id, wrapText(n.text, n.kind === 'decide' ? textEm * 0.8 : textEm)]));
  const height = (id: string) => lines.get(id)!.length * LINE_H + 2 * PAD_Y;
  const rowWidth = (row: string[]) => row.length * BOX_W + (row.length - 1) * H_GAP;
  const inner = Math.max(...layers.map(rowWidth));

  const boxes = new Map<string, FlowBox>();
  let y = 0;
  for (const row of layers) {
    const rowH = Math.max(...row.map(height));
    let x = (inner - rowWidth(row)) / 2;
    for (const id of row) {
      const h = height(id);
      boxes.set(id, { id, kind: node.get(id)!.kind, lines: lines.get(id)!, x, y: y + (rowH - h) / 2, w: BOX_W, h });
      x += BOX_W + H_GAP;
    }
    y += rowH + V_GAP;
  }

  let rails = 0;
  const arrows: FlowArrow[] = flow.edges.map((e) => {
    const a = boxes.get(e.from)!;
    const b = boxes.get(e.to)!;
    const label = e.label;
    if (back.has(e) || b.y <= a.y) {
      // Up the right-hand side, into the target's right edge.
      const rail = inner + RAIL_GAP * ++rails;
      const ay = a.y + a.h / 2;
      const by = b.y + b.h / 2;
      return { from: e.from, to: e.to, label, back: true, points: [[a.x + a.w, ay], [rail, ay], [rail, by], [b.x + b.w, by]], labelAt: [rail + 4, (ay + by) / 2], labelAnchor: 'start' };
    }
    const ax = a.x + a.w / 2;
    const bx = b.x + b.w / 2;
    const ay = a.y + a.h;
    const mid = ay + V_GAP / 2;
    const points: [number, number][] = ax === bx ? [[ax, ay], [bx, b.y]] : [[ax, ay], [ax, mid], [bx, mid], [bx, b.y]];
    return ax === bx
      ? { from: e.from, to: e.to, label, back: false, points, labelAt: [ax + 6, mid], labelAnchor: 'start' }
      : { from: e.from, to: e.to, label, back: false, points, labelAt: [(ax + bx) / 2, mid], labelAnchor: 'middle' };
  });

  // Room on the right for the loop rails and the labels written beside them.
  const width = Math.max(inner, ...arrows.filter((a) => a.back).map((a) => a.labelAt[0] + (a.label ? emWidth(a.label) * LABEL_FONT : 0))) + RAIL_GAP;
  return { boxes: [...boxes.values()], arrows, width, height: Math.max(0, y - V_GAP) };
}
