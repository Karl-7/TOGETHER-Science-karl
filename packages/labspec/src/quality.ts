/**
 * The Lab Standard: a deterministic quality check for a LabSpec. It plays the lab over a grid of states (the input
 * at min, mid and max; each control at its min, start value and max, one at a time and all together; time over
 * 0..10 s) and reports what a teacher would notice: broken math, objects leaving the stage or covering the dials,
 * labels on arrows, dials that disagree with readouts, an input that reads differently from its slider, and thin
 * explanations. Each issue carries a JSON pointer and a concrete fix, so a generator can repair the lab.
 */
import { compileExpr, compileExprInfo, type CompiledExpr } from './expr';
import { compileLab } from './runtime';
import { SCENE_H, SCENE_W, type LabSpec, type SceneObject } from './types';
import { labScopeNames } from './validate';

export type QualitySeverity = 'error' | 'warning';

export interface QualityIssue {
  code: string;
  severity: QualitySeverity;
  /** JSON pointer, e.g. /scene/objects/3 */
  path: string;
  /** One plain sentence for a teacher. */
  message: string;
  /** A concrete instruction for the generator. */
  fix?: string;
}

export interface QualityCheck {
  id: string;
  /** Short, e.g. "Stays on stage". */
  label: string;
  passed: boolean;
}

export interface QualityReport {
  /** 0..100 */
  score: number;
  checks: QualityCheck[];
  issues: QualityIssue[];
  /** How many lab states were played. */
  samples: number;
}

export const LAB_STANDARD: readonly { id: string; label: string; description: string }[] = [
  { id: 'finite', label: 'No broken math', description: 'Every variable, readout and scene value is a real number at every sampled state.' },
  { id: 'on-stage', label: 'Stays on stage', description: 'Moving bodies, lines and trails stay inside the stage at every sampled state.' },
  { id: 'clear-of-gauges', label: 'Clear of dials', description: 'No body or line runs into a dial or the readout column.' },
  { id: 'no-overlap', label: 'No overlaps', description: 'Bodies that stay still do not sit inside each other, beyond touching.' },
  { id: 'labels-clear', label: 'Labels readable', description: 'Body labels are not covered by lines or arrows.' },
  { id: 'responds', label: 'Responds to input', description: 'Moving the input from min to max visibly changes the scene and at least one readout.' },
  { id: 'controls-used', label: 'Every slider works', description: 'Every on-screen control feeds something the scene or a readout shows.' },
  { id: 'gauge-matches-readout', label: 'Dials agree', description: 'A dial and a readout for the same quantity show the same value, and each dial stays on its scale.' },
  { id: 'input-consistent', label: 'Input reads true', description: 'A readout of the input quantity follows the input itself, with its sign.' },
  { id: 'units', label: 'Real units', description: 'The input, controls and readouts carry clean units, except true ratios.' },
  { id: 'explains', label: 'Explains the science', description: 'The explanation is 60 to 150 words and there are 2 to 4 facts.' },
  { id: 'board', label: 'Board works', description: 'Board lights stay within 0..1 and the board screen shows a readout that exists.' },
];

const ERROR_CHECKS = new Set(['finite', 'on-stage', 'responds', 'gauge-matches-readout', 'input-consistent']);
const MAX_ISSUES_PER_CHECK = 6;
const SLOTS = 6;
const TOL = 1;

/** Approximate renderer geometry, in scene units (see the creator engine's body labels, dials and readout chips). */
const LABEL_SIZE = 2;
const LABEL_CHAR_W = 0.55 * LABEL_SIZE;
const GAUGE_BOX = { left: 8.5, right: 8.5, top: 8.5, bottom: 11 };

type Scope = Record<string, number>;
type Box = [number, number, number, number]; // x1, y1, x2, y2

interface State {
  input: number;
  controls: Record<string, number>;
  t: number;
  ctrl: string; // '' for the start values
}

const str = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'number' && Number.isFinite(v) ? String(v) : '0');
const fmt = (v: number): string => {
  if (!Number.isFinite(v)) return String(v);
  const a = Math.abs(v);
  return a >= 100 ? v.toFixed(0) : a >= 10 ? v.toFixed(1) : a >= 1 ? v.toFixed(2) : v.toPrecision(2);
};
const MOJIBAKE = /Ã|Â|â€|âˆ|Î[^a-zA-Z\s]|Ï[^a-zA-Z\s]/;

function objName(o: SceneObject, i: number): string {
  const label = o.type === 'body' ? o.label : o.type === 'gauge' ? o.label : undefined;
  if (label) return `"${label}"`;
  if (o.id) return `"${o.id}"`;
  return `the ${o.type} at /scene/objects/${i}`;
}

/** The expressions of an object, in slot order, with their field names. */
function objectFields(o: SceneObject): [string, string][] {
  switch (o.type) {
    case 'body':
      return [['x', str(o.x)], ['y', str(o.y)], ['w', str(o.w)], o.shape === 'circle' ? ['w', str(o.w)] : ['h', str(o.h)]];
    case 'line':
      return [['x1', str(o.x1)], ['y1', str(o.y1)], ['x2', str(o.x2)], ['y2', str(o.y2)], ['width', o.width === undefined ? '0.4' : str(o.width)]];
    case 'trail':
      return [['x', str(o.x)], ['y', str(o.y)]];
    case 'gauge':
      return [['x', str(o.x)], ['y', str(o.y)], ['value', str(o.value)]];
    case 'wave':
      return [['amplitude', str(o.amplitude)], ['wavelength', str(o.wavelength)], ['speed', str(o.speed)], ['y', str(o.y)]];
    case 'field':
      return [['source/0', str(o.source?.[0])], ['source/1', str(o.source?.[1])], ['strength', str(o.strength)]];
    case 'particles':
      return [
        ['region/0', str(o.region?.[0])], ['region/1', str(o.region?.[1])], ['region/2', str(o.region?.[2])], ['region/3', str(o.region?.[3])],
        ['speed', str(o.speed)], ['spread', str(o.spread)],
      ];
    case 'liquid':
      return [['level', str(o.level)], ['x', str(o.x)], ['w', str(o.w)]];
    default:
      return [];
  }
}

function bodyBox(g: Float64Array, off: number): Box {
  const w = Math.abs(g[off + 2]!) / 2;
  const h = Math.abs(g[off + 3]!) / 2;
  return [g[off]! - w, g[off + 1]! - h, g[off]! + w, g[off + 1]! + h];
}

/** Does segment (x1,y1)-(x2,y2) pass through the box (Liang-Barsky)? */
function segHits(x1: number, y1: number, x2: number, y2: number, bx1: number, by1: number, bx2: number, by2: number): boolean {
  if (Math.max(x1, x2) < bx1 || Math.min(x1, x2) > bx2 || Math.max(y1, y2) < by1 || Math.min(y1, y2) > by2) return false;
  let t0 = 0;
  let t1 = 1;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const clip = (pk: number, qk: number): boolean => {
    if (pk === 0) return qk >= 0;
    const r = qk / pk;
    if (pk < 0) {
      if (r > t1) return false;
      if (r > t0) t0 = r;
    } else {
      if (r < t0) return false;
      if (r < t1) t1 = r;
    }
    return true;
  };
  return clip(-dx, x1 - bx1) && clip(dx, bx2 - x1) && clip(-dy, y1 - by1) && clip(dy, by2 - y1);
}

function shrink(b: Box, d: number): Box {
  return [b[0] + d, b[1] + d, b[2] - d, b[3] - d];
}

/** Where the renderer prints a body's label (outside the body), or null when it is printed on the body itself. */
function labelBox(label: string, cx: number, cy: number, W: number, H: number): { box: Box; inside: boolean } {
  const tw = label.length * LABEL_CHAR_W;
  const hh = LABEL_SIZE * 0.6;
  if (tw < W * 0.84 && H > LABEL_SIZE * 1.55) return { box: [cx - tw / 2, cy - hh, cx + tw / 2, cy + hh], inside: true };
  const left = 0.4;
  const right = SCENE_W - 0.4;
  const gap = 0.9;
  if (W > H * 2.4) {
    let lx = cx + W / 2 + gap;
    if (lx + tw <= right) return { box: [lx, cy - hh, lx + tw, cy + hh], inside: false };
    lx = cx - W / 2 - gap;
    if (lx - tw >= left) return { box: [lx - tw, cy - hh, lx, cy + hh], inside: false };
    const mx = Math.min(Math.max(cx, left + tw / 2), right - tw / 2);
    const my = cy + H / 2 + LABEL_SIZE * 0.9;
    return { box: [mx - tw / 2, my - hh, mx + tw / 2, my + hh], inside: false };
  }
  const lx = Math.min(Math.max(cx, left + tw / 2), right - tw / 2);
  let ly = cy + H / 2 + LABEL_SIZE * 0.95;
  if (ly > SCENE_H - LABEL_SIZE * 0.6) ly = cy - H / 2 - LABEL_SIZE * 0.8;
  return { box: [lx - tw / 2, ly - hh, lx + tw / 2, ly + hh], inside: false };
}

const STOP_WORDS = new Set(['the', 'of', 'a', 'an', 'now', 'current', 'live', 'value', 'reading', 'at', 'in', 'on', 'is', 'and', 'to']);
const QUALIFIERS = new Set([
  'bottom', 'top', 'max', 'maximum', 'peak', 'final', 'start', 'initial', 'average', 'mean', 'total', 'end', 'min', 'minimum',
  'highest', 'lowest', 'first', 'last', 'predicted', 'expected', 'target', 'previous', 'change', 'rate',
]);

function labelInfo(label: string): { content: Set<string>; quals: Set<string>; unit: string } {
  const m = /\(([^)]*)\)\s*$/.exec(label);
  const base = m ? label.slice(0, m.index) : label;
  const words = base.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w && !STOP_WORDS.has(w));
  return {
    content: new Set(words.filter((w) => !QUALIFIERS.has(w))),
    quals: new Set(words.filter((w) => QUALIFIERS.has(w))),
    unit: m ? normUnit(m[1]!) : '',
  };
}

function normUnit(u: string | undefined): string {
  const s = (u ?? '').trim().toLowerCase().replace(/\s+/g, '');
  if (s === '°' || s === 'deg' || s === 'degree' || s === 'degrees') return 'deg';
  if (s === 'c' || s === '°c' || s === 'degc') return '°c';
  return s;
}

const sameSet = (a: Set<string>, b: Set<string>) => a.size === b.size && [...a].every((x) => b.has(x));

const RATIO_LABEL = /ratio|index|factor|fraction|efficien|count|number|coefficient|multiplier|relative|gain|magnification|mach|share|probability|\bph\b|harmonic|mode|order|level|times/i;

export function checkLabQuality(spec: LabSpec, opts?: { samples?: number }): QualityReport {
  const issues: QualityIssue[] = [];
  const counts = new Map<string, number>();
  const add = (code: string, path: string, message: string, fix?: string) => {
    const n = counts.get(code) ?? 0;
    counts.set(code, n + 1);
    if (n >= MAX_ISSUES_PER_CHECK) return;
    issues.push({ code, severity: ERROR_CHECKS.has(code) ? 'error' : 'warning', path, message, ...(fix ? { fix } : {}) });
  };

  const input = spec.input ?? { kind: 'touch', label: 'Input', min: 0, max: 1, unit: '' };
  const controls = Array.isArray(spec.controls) ? spec.controls : [];
  const variables = Array.isArray(spec.variables) ? spec.variables : [];
  const objects: SceneObject[] = Array.isArray(spec.scene?.objects) ? spec.scene.objects : [];
  const readouts = Array.isArray(spec.readouts) ? spec.readouts : [];
  const board = spec.board;
  const safeSpec = { ...spec, input, controls, variables, readouts } as LabSpec;
  const rt = compileLab(safeSpec);
  const nameSet = new Set(labScopeNames(safeSpec));
  const iMin = Number.isFinite(input.min) ? input.min : 0;
  const iMax = Number.isFinite(input.max) && input.max !== iMin ? input.max : iMin + 1;
  const iUnit = input.unit ?? '';

  // ---------- compile ----------
  const finiteFailed = new Set<string>();
  const probe = (src: string, path: string): CompiledExpr | null => {
    try {
      compileExpr(src, nameSet);
    } catch {
      finiteFailed.add(path);
      add('finite', path, `The expression "${src.slice(0, 60)}" cannot be read, so it always shows 0.`, `Rewrite ${path} using only input, t, control ids, earlier variable ids and the listed functions.`);
      return null;
    }
    const wrapped = `abs(${src})<1e12`;
    if (wrapped.length > 300) return null;
    try {
      return compileExpr(wrapped, nameSet);
    } catch {
      return null;
    }
  };
  const varProbes = variables.map((v, i) => probe(str(v.expr), `/variables/${i}/expr`));
  const objFields = objects.map(objectFields);
  const objFns = objFields.map((fs) => fs.map(([, src]) => rt.expr(src)));
  const objProbes = objFields.map((fs, i) => fs.map(([f, src]) => probe(src, `/scene/objects/${i}/${f}`)));
  const roFns = readouts.map((r) => rt.expr(str(r.expr)));
  const roProbes = readouts.map((r, i) => probe(str(r.expr), `/readouts/${i}/expr`));
  const boardSrc: [string, string][] = [];
  if (board?.lights?.level !== undefined) boardSrc.push(['/board/lights/level', str(board.lights.level)]);
  if (board?.vessel?.level !== undefined) boardSrc.push(['/board/vessel/level', str(board.vessel.level)]);
  if (board?.tone !== undefined) boardSrc.push(['/board/tone', str(board.tone)]);
  if (board?.beepWhen !== undefined) boardSrc.push(['/board/beepWhen', str(board.beepWhen)]);
  const boardFns = boardSrc.map(([, s]) => rt.expr(s));
  const boardProbes = boardSrc.map(([p, s]) => probe(s, p));

  // ---------- states ----------
  const nt = Math.max(4, Math.min(200, Math.round(opts?.samples ?? 16)));
  const times = Array.from({ length: nt }, (_, k) => (k * 10) / (nt - 1));
  const base = rt.initialControls();
  const ctrlStates: { label: string; values: Record<string, number> }[] = [{ label: '', values: base }];
  for (const c of controls) {
    ctrlStates.push({ label: `${c.label} at its minimum`, values: { ...base, [c.id]: c.min } });
    ctrlStates.push({ label: `${c.label} at its maximum`, values: { ...base, [c.id]: c.max } });
  }
  if (controls.length > 1) {
    ctrlStates.push({ label: 'every control at its minimum', values: Object.fromEntries(controls.map((c) => [c.id, c.min])) });
    ctrlStates.push({ label: 'every control at its maximum', values: Object.fromEntries(controls.map((c) => [c.id, c.max])) });
  }
  const inputs = [iMin, (iMin + iMax) / 2, iMax];
  // The start values get every time sample; the other control settings every other one (always the last).
  const states: State[] = [];
  const stateAt = new Int32Array(ctrlStates.length * 3 * nt).fill(-1);
  const tIndex: number[] = [];
  ctrlStates.forEach((cs, c) => {
    inputs.forEach((inp, ii) => {
      times.forEach((t, k) => {
        if (c > 0 && k % 2 === 1 && k !== nt - 1) return;
        stateAt[(c * 3 + ii) * nt + k] = states.length;
        tIndex.push(k);
        states.push({ input: inp, controls: cs.values, t, ctrl: cs.label });
      });
    });
  });
  const NS = states.length;
  const NO = objects.length;
  const NR = readouts.length;
  const NB = boardSrc.length;
  const G = new Float64Array(NS * NO * SLOTS);
  const R = new Float64Array(NS * NR);
  const B = new Float64Array(NS * NB);
  const describe = (si: number) => {
    const st = states[si]!;
    return `input ${fmt(st.input)}${iUnit ? ' ' + iUnit : ''}${st.ctrl ? ', ' + st.ctrl : ''}, t = ${st.t.toFixed(1)} s`;
  };
  const probeAt = (p: CompiledExpr | null, path: string, s: Scope, si: number) => {
    if (!p || finiteFailed.has(path) || p(s) === 1) return;
    finiteFailed.add(path);
    add('finite', path, `This value stops being a real number (it divides by zero or takes the root of a negative) at ${describe(si)}.`, `Guard ${path} with max(), clamp() or a ternary so it stays finite for every input and control value.`);
  };

  for (let si = 0; si < NS; si++) {
    const st = states[si]!;
    const s = rt.scope(st.input, st.controls, st.t);
    // Finite probes on every other time sample (and always the first and last) keep the pass fast.
    const k = tIndex[si]!;
    const doProbe = k % 2 === 0 || k === nt - 1;
    if (doProbe) for (let v = 0; v < varProbes.length; v++) probeAt(varProbes[v]!, `/variables/${v}/expr`, s, si);
    for (let o = 0; o < NO; o++) {
      const fns = objFns[o]!;
      const off = (si * NO + o) * SLOTS;
      for (let f = 0; f < fns.length; f++) {
        G[off + f] = fns[f]!(s);
        if (doProbe) probeAt(objProbes[o]![f]!, `/scene/objects/${o}/${objFields[o]![f]![0]}`, s, si);
      }
    }
    for (let r = 0; r < NR; r++) {
      R[si * NR + r] = roFns[r]!(s);
      if (doProbe) probeAt(roProbes[r]!, `/readouts/${r}/expr`, s, si);
    }
    for (let b = 0; b < NB; b++) {
      B[si * NB + b] = boardFns[b]!(s);
      if (doProbe) probeAt(boardProbes[b]!, boardSrc[b]![0], s, si);
    }
  }

  // Which objects move (any position slot changes across the states).
  const posSlots = (o: SceneObject): number[] => (o.type === 'body' || o.type === 'trail' || o.type === 'gauge' ? [0, 1] : o.type === 'line' ? [0, 1, 2, 3] : []);
  const moving = objects.map((o, i) => {
    const slots = o.type === 'body' ? [0, 1, 2, 3] : posSlots(o);
    for (const k of slots) {
      let lo = Infinity;
      let hi = -Infinity;
      for (let si = 0; si < NS; si++) {
        const v = G[(si * NO + i) * SLOTS + k]!;
        if (v < lo) lo = v;
        if (v > hi) hi = v;
      }
      if (hi - lo > 0.05) return true;
    }
    return false;
  });
  const isHuge = (w: number, h: number) => Math.abs(w) >= 60 || Math.abs(h) >= 40;

  // ---------- on-stage ----------
  const stage: Box = [-TOL, -TOL, SCENE_W + TOL, SCENE_H + TOL];
  const outside = (x: number, y: number) => x < stage[0] || x > stage[2] || y < stage[1] || y > stage[3];
  objects.forEach((o, i) => {
    if (!moving[i] || (o.type !== 'body' && o.type !== 'line' && o.type !== 'trail')) return;
    for (let si = 0; si < NS; si++) {
      const off = (si * NO + i) * SLOTS;
      let off_ = false;
      if (o.type === 'body') {
        if (isHuge(G[off + 2]!, G[off + 3]!)) return;
        const b = bodyBox(G, off);
        off_ = outside(b[0], b[1]) || outside(b[2], b[3]);
      } else if (o.type === 'line') off_ = outside(G[off]!, G[off + 1]!) || outside(G[off + 2]!, G[off + 3]!);
      else off_ = outside(G[off]!, G[off + 1]!);
      if (off_) {
        add('on-stage', `/scene/objects/${i}`, `${cap(objName(o, i))} leaves the stage at ${describe(si)}.`, `Scale or clamp the position of /scene/objects/${i} so it stays within x 0..100 and y 0..62.5 for every input, control and time.`);
        return;
      }
    }
  });

  // ---------- clear-of-gauges ----------
  // Keep-out boxes per state, already shrunk by the 0.5 unit an object may brush.
  const keepOut: { name: string; path: string; box: Float64Array }[] = [];
  objects.forEach((o, i) => {
    if (o.type !== 'gauge') return;
    const box = new Float64Array(NS * 4);
    for (let si = 0; si < NS; si++) {
      const off = (si * NO + i) * SLOTS;
      box[si * 4] = G[off]! - GAUGE_BOX.left + 0.5;
      box[si * 4 + 1] = G[off + 1]! - GAUGE_BOX.top + 0.5;
      box[si * 4 + 2] = G[off]! + GAUGE_BOX.right - 0.5;
      box[si * 4 + 3] = G[off + 1]! + GAUGE_BOX.bottom - 0.5;
    }
    keepOut.push({ name: `the dial ${objName(o, i)}`, path: `/scene/objects/${i}`, box });
  });
  if (NR > 0) {
    const longest = Math.max(...readouts.map((r) => (r.label ?? '').length));
    const col: Box = shrink([1, 1, 1 + Math.min(46, Math.max(10, longest * 0.85 + 3)), 1 + NR * 6.6], 0.5);
    const box = new Float64Array(NS * 4);
    for (let si = 0; si < NS; si++) box.set(col, si * 4);
    keepOut.push({ name: 'the readouts', path: '/readouts', box });
  }
  objects.forEach((o, i) => {
    if (o.type !== 'body' && o.type !== 'line') return;
    for (const k of keepOut) {
      for (let si = 0; si < NS; si++) {
        const off = (si * NO + i) * SLOTS;
        const kb = k.box;
        const q = si * 4;
        let hit = false;
        if (o.type === 'body') {
          if (isHuge(G[off + 2]!, G[off + 3]!)) return;
          const w = Math.abs(G[off + 2]!) / 2;
          const h = Math.abs(G[off + 3]!) / 2;
          hit = G[off]! - w < kb[q + 2]! && kb[q]! < G[off]! + w && G[off + 1]! - h < kb[q + 3]! && kb[q + 1]! < G[off + 1]! + h;
        } else hit = segHits(G[off]!, G[off + 1]!, G[off + 2]!, G[off + 3]!, kb[q]!, kb[q + 1]!, kb[q + 2]!, kb[q + 3]!);
        if (hit) {
          add('clear-of-gauges', `/scene/objects/${i}`, `${cap(objName(o, i))} runs into ${k.name} at ${describe(si)}.`, `Move /scene/objects/${i} or ${k.path} so they never share space; dials take about 17 x 20 units around their centre and the readouts fill the top-left corner.`);
          break;
        }
      }
    }
  });

  // ---------- no-overlap ----------
  const still = objects.map((o, i) => (o.type === 'body' && !moving[i] && !isHuge(G[i * SLOTS + 2]!, G[i * SLOTS + 3]!) ? i : -1)).filter((i) => i >= 0);
  for (let a = 0; a < still.length; a++) {
    for (let b = a + 1; b < still.length; b++) {
      const ia = still[a]!;
      const ib = still[b]!;
      const A = bodyBox(G, ia * SLOTS);
      const Bx = bodyBox(G, ib * SLOTS);
      const ox = Math.min(A[2], Bx[2]) - Math.max(A[0], Bx[0]);
      const oy = Math.min(A[3], Bx[3]) - Math.max(A[1], Bx[1]);
      if (ox <= 0.8 || oy <= 0.8) continue;
      const contains = (p: Box, q: Box) => p[0] <= q[0] + 0.3 && p[1] <= q[1] + 0.3 && p[2] >= q[2] - 0.3 && p[3] >= q[3] - 0.3;
      if (contains(A, Bx) || contains(Bx, A)) continue;
      const oa = objects[ia] as Extract<SceneObject, { type: 'body' }>;
      const ob = objects[ib] as Extract<SceneObject, { type: 'body' }>;
      const area = (q: Box, circle: boolean) => (q[2] - q[0]) * (q[3] - q[1]) * (circle ? Math.PI / 4 : 1);
      let overlapArea = ox * oy;
      if (oa.shape === 'circle' && ob.shape === 'circle') {
        const ra = (A[2] - A[0]) / 2;
        const rb = (Bx[2] - Bx[0]) / 2;
        const d = Math.hypot((A[0] + A[2]) / 2 - (Bx[0] + Bx[2]) / 2, (A[1] + A[3]) / 2 - (Bx[1] + Bx[3]) / 2);
        if (ra + rb - d <= 0.8) continue;
        overlapArea = Math.min(overlapArea, Math.PI * Math.min(ra, rb) ** 2);
      }
      const smaller = Math.min(area(A, oa.shape === 'circle'), area(Bx, ob.shape === 'circle'));
      if (smaller <= 0 || overlapArea < 0.25 * smaller) continue;
      add('no-overlap', `/scene/objects/${ib}`, `${cap(objName(ob, ib))} sits partly inside ${objName(oa, ia)}.`, `Move /scene/objects/${ib} or /scene/objects/${ia} so the two bodies touch at most, or nest one fully inside the other.`);
    }
  }

  // ---------- labels-clear ----------
  objects.forEach((o, i) => {
    if (o.type !== 'body' || !o.label) return;
    const label = o.label;
    const boxes = new Float64Array(NS * 4);
    const inside = new Uint8Array(NS);
    for (let si = 0; si < NS; si++) {
      const off = (si * NO + i) * SLOTS;
      const lb = labelBox(label, G[off]!, G[off + 1]!, Math.abs(G[off + 2]!), Math.abs(G[off + 3]!));
      boxes.set(lb.box, si * 4);
      inside[si] = lb.inside ? 1 : 0;
    }
    objects.forEach((l, j) => {
      if (l.type !== 'line' || j === i || (j < i && !l.arrow)) return;
      let hits = 0;
      let first = -1;
      for (let si = 0; si < NS; si++) {
        if (j < i && inside[si]) continue;
        const lo = (si * NO + j) * SLOTS;
        const x1 = G[lo]!;
        const y1 = G[lo + 1]!;
        const x2 = G[lo + 2]!;
        const y2 = G[lo + 3]!;
        if (Math.hypot(x2 - x1, y2 - y1) < 0.3) continue;
        const half = Math.max(0, Math.abs(G[lo + 4]!) / 2 - 0.1);
        const q = si * 4;
        if (segHits(x1, y1, x2, y2, boxes[q]! - half, boxes[q + 1]! - half, boxes[q + 2]! + half, boxes[q + 3]! + half)) {
          hits++;
          if (first < 0) first = si;
        }
      }
      if (hits > 0 && hits >= NS * 0.15) {
        add('labels-clear', `/scene/objects/${i}`, `The label "${label}" is covered by ${l.arrow ? 'an arrow' : 'a line'} (/scene/objects/${j}), for example at ${describe(first)}.`, `Shorten or re-aim /scene/objects/${j}, or move body /scene/objects/${i}, so the label printed ${LABEL_SIZE * 2} units below the body stays clear; or drop the label if the body is obvious.`);
      }
    });
  });

  // ---------- responds ----------
  {
    let sceneMoves = false;
    let readoutMoves = NR === 0;
    for (let c = 0; c < ctrlStates.length && !(sceneMoves && readoutMoves); c++) {
      for (let pk = 0; pk < nt * 3; pk++) {
        // Compare min with max, min with mid and mid with max, so an input read through abs() still counts.
        const k = pk % nt;
        const pair = (pk / nt) | 0;
        const s0 = stateAt[(c * 3 + (pair === 2 ? 1 : 0)) * nt + k]!;
        const s1 = stateAt[(c * 3 + (pair === 1 ? 1 : 2)) * nt + k]!;
        if (s0 < 0 || s1 < 0) continue;
        if (!sceneMoves) {
          for (let i = 0; i < NO && !sceneMoves; i++) {
            const o = objects[i]!;
            const a = (s0 * NO + i) * SLOTS;
            const b = (s1 * NO + i) * SLOTS;
            const d = (q: number) => Math.abs(G[a + q]! - G[b + q]!);
            switch (o.type) {
              case 'body': sceneMoves = d(0) > 1 || d(1) > 1 || d(2) > 1 || d(3) > 1; break;
              case 'line': sceneMoves = d(0) > 1 || d(1) > 1 || d(2) > 1 || d(3) > 1; break;
              case 'trail': sceneMoves = d(0) > 1 || d(1) > 1; break;
              case 'gauge': sceneMoves = d(2) > 0.02 * Math.abs((o.max ?? 1) - (o.min ?? 0) || 1); break;
              case 'wave': sceneMoves = d(0) > 0.5 || d(1) > 1 || d(2) > 0.5 || d(3) > 1; break;
              case 'field': sceneMoves = d(0) > 1 || d(1) > 1 || d(2) > 0.05; break;
              case 'particles': sceneMoves = d(0) > 1 || d(1) > 1 || d(2) > 1 || d(3) > 1 || d(4) > 0.05 * Math.max(1, Math.abs(G[a + 4]!)) || d(5) > 0.05; break;
              case 'liquid': sceneMoves = d(0) * SCENE_H > 1 || d(1) > 1 || d(2) > 1; break;
            }
          }
        }
        if (!readoutMoves) {
          for (let r = 0; r < NR; r++) {
            const step = 10 ** -Math.max(0, Math.min(6, readouts[r]!.digits ?? 1));
            if (Math.abs(R[s0 * NR + r]! - R[s1 * NR + r]!) >= step) readoutMoves = true;
          }
        }
      }
    }
    if (!sceneMoves) add('responds', '/scene/objects', `Moving the ${input.label || 'input'} from ${fmt(iMin)} to ${fmt(iMax)} ${iUnit} does not visibly change the scene.`, 'Make a body, line, wave or field position depend on input strongly enough to move at least a few units between input min and max.');
    if (!readoutMoves) add('responds', '/readouts', `Moving the ${input.label || 'input'} from min to max does not change any readout.`, 'Make at least one readout depend on input (directly or through a variable).');
  }

  // ---------- controls-used ----------
  {
    const namesOf = (src: string): string[] => {
      try {
        return compileExprInfo(src, nameSet).names;
      } catch {
        return [];
      }
    };
    const varIndex = new Map(variables.map((v, i) => [v.id, i]));
    const reached = new Set<string>();
    const queue: string[] = [];
    const push = (src: string) => {
      for (const n of namesOf(src)) if (!reached.has(n)) (reached.add(n), queue.push(n));
    };
    objFields.forEach((fs) => fs.forEach(([, s]) => push(s)));
    readouts.forEach((r) => push(str(r.expr)));
    boardSrc.forEach(([, s]) => push(s));
    while (queue.length) {
      const n = queue.pop()!;
      const vi = varIndex.get(n);
      if (vi !== undefined) push(str(variables[vi]!.expr));
    }
    controls.forEach((c, i) => {
      if (!reached.has(c.id)) add('controls-used', `/controls/${i}`, `The slider "${c.label}" changes nothing on screen.`, `Use control "${c.id}" in a variable that reaches the scene or a readout, or remove /controls/${i}.`);
    });
  }

  // ---------- gauge-matches-readout ----------
  objects.forEach((o, i) => {
    if (o.type !== 'gauge') return;
    const gMin = Number.isFinite(o.min) ? o.min : 0;
    const gMax = Number.isFinite(o.max) && o.max !== gMin ? o.max : gMin + 1;
    const span = Math.abs(gMax - gMin);
    let lo = Infinity;
    let hi = -Infinity;
    let loAt = 0;
    let hiAt = 0;
    for (let si = 0; si < NS; si++) {
      const v = G[(si * NO + i) * SLOTS + 2]!;
      if (v < lo) (lo = v), (loAt = si);
      if (v > hi) (hi = v), (hiAt = si);
    }
    const low = Math.min(gMin, gMax);
    const high = Math.max(gMin, gMax);
    if (hi > high + 0.03 * span) {
      add('gauge-matches-readout', `/scene/objects/${i}`, `The dial ${objName(o, i)} goes past its scale: it reaches ${fmt(hi)} on a ${fmt(low)} to ${fmt(high)} dial at ${describe(hiAt)}.`, `Set max of /scene/objects/${i} to at least ${fmt(hi)}, or limit the value with clamp().`);
    } else if (lo < low - 0.03 * span) {
      add('gauge-matches-readout', `/scene/objects/${i}`, `The dial ${objName(o, i)} drops below its scale: it reaches ${fmt(lo)} on a ${fmt(low)} to ${fmt(high)} dial at ${describe(loAt)}.`, `Set min of /scene/objects/${i} to at most ${fmt(lo)}, or limit the value with clamp().`);
    }
    const gi = labelInfo(o.label ?? '');
    const gExpr = str(o.value).replace(/\s+/g, '');
    readouts.forEach((r, j) => {
      const ri = labelInfo(r.label ?? '');
      const sameExpr = str(r.expr).replace(/\s+/g, '') === gExpr;
      const rUnit = normUnit(r.unit);
      const unitsOk = !gi.unit || !rUnit || gi.unit === rUnit;
      if (!sameExpr && !(unitsOk && gi.content.size > 0 && sameSet(gi.content, ri.content) && sameSet(gi.quals, ri.quals))) return;
      const digits = Math.max(0, Math.min(6, r.digits ?? 1));
      let ratio = NaN;
      let ratioSteady = true;
      for (let si = 0; si < NS; si++) {
        const g = G[(si * NO + i) * SLOTS + 2]!;
        const v = R[si * NR + j]!;
        if (Math.abs(v) > 1e-9 && Math.abs(g) > 1e-9) {
          const q = g / v;
          if (Number.isNaN(ratio)) ratio = q;
          else if (Math.abs(q - ratio) > 1e-6 * Math.abs(ratio)) ratioSteady = false;
        }
      }
      // A steady power-of-ten ratio means the two show the same quantity in different units.
      if (!sameExpr && ratioSteady && Number.isFinite(ratio) && Math.abs(Math.log10(Math.abs(ratio)) - Math.round(Math.log10(Math.abs(ratio)))) < 1e-6 && Math.abs(ratio - 1) > 1e-6) return;
      for (let si = 0; si < NS; si++) {
        const g = G[(si * NO + i) * SLOTS + 2]!;
        const v = R[si * NR + j]!;
        const tol = Math.max(0.02 * Math.max(Math.abs(g), Math.abs(v)), 0.5 * 10 ** -digits, 0.002 * span);
        if (Math.abs(g - v) > tol) {
          add('gauge-matches-readout', `/scene/objects/${i}`, `The dial ${objName(o, i)} shows ${fmt(g)} while the readout "${r.label}" shows ${fmt(v)} at ${describe(si)}.`, `Make /scene/objects/${i}/value and /readouts/${j}/expr the same expression (or the same variable).`);
          return;
        }
      }
    });
  });

  // ---------- input-consistent ----------
  {
    const inLabel = labelInfo(input.label ?? '');
    const GENERIC = new Set(['phone', 'hand', 'your', 'input', 'touch', 'slider', 'sensor', 'board', 'kit', 'value']);
    const nouns = new Set([...inLabel.content].filter((w) => w.length >= 3 && !GENERIC.has(w)));
    if (input.kind && input.kind !== 'touch') nouns.add(input.kind);
    const iu = normUnit(iUnit);
    const N = 11;
    const xs = Array.from({ length: N }, (_, k) => iMin + ((iMax - iMin) * k) / (N - 1));
    const scopes = xs.map((x) => rt.scope(x, base, 0));
    readouts.forEach((r, j) => {
      const rl = labelInfo(r.label ?? '');
      const byNoun = [...rl.content].some((w) => nouns.has(w));
      const byUnit = !!iu && normUnit(r.unit) === iu;
      if (!byNoun && !byUnit) return;
      const ys = scopes.map((s) => roFns[j]!(s));
      const yLo = Math.min(...ys);
      const yHi = Math.max(...ys);
      const yScale = Math.max(Math.abs(yLo), Math.abs(yHi), 1e-9);
      if (yHi - yLo <= 1e-6 * yScale) return;
      if (iMin < 0 && iMax > 0) {
        let symmetric = true;
        let pairs = 0;
        for (let k = 0; k < N; k++) {
          const x = xs[k]!;
          if (Math.abs(x) < 1e-9 || -x < iMin || -x > iMax) continue;
          const yNeg = roFns[j]!(rt.scope(-x, base, 0));
          pairs++;
          if (Math.abs(yNeg - ys[k]!) > 1e-6 * yScale) {
            symmetric = false;
            break;
          }
        }
        if (symmetric && pairs > 0) {
          add('input-consistent', `/readouts/${j}`, `The readout "${r.label}" shows the same value for ${fmt(iMin)} and ${fmt(iMax)} ${iUnit}, so it hides the sign the input slider shows.`, `Make /readouts/${j}/expr follow input with its sign, or change input min to 0 so the slider and the readout agree.`);
          return;
        }
      }
      // Linear fit: a clear sign flip (y falls as the input rises) for a readout of the input itself.
      const mx = xs.reduce((a, b) => a + b, 0) / N;
      const my = ys.reduce((a, b) => a + b, 0) / N;
      let sxy = 0;
      let sxx = 0;
      let syy = 0;
      for (let k = 0; k < N; k++) {
        sxy += (xs[k]! - mx) * (ys[k]! - my);
        sxx += (xs[k]! - mx) ** 2;
        syy += (ys[k]! - my) ** 2;
      }
      const slope = sxx > 0 ? sxy / sxx : 0;
      const r2 = sxx > 0 && syy > 0 ? (sxy * sxy) / (sxx * syy) : 0;
      const intercept = my - slope * mx;
      const negInput = Math.abs(slope + 1) < 1e-3 && Math.abs(intercept) < 1e-3 * Math.max(Math.abs(iMin), Math.abs(iMax), 1);
      if (r2 > 0.9999 && slope < 0 && (negInput || byNoun)) {
        add('input-consistent', `/readouts/${j}`, `The readout "${r.label}" goes down as the ${input.label || 'input'} goes up, so it disagrees with the slider.`, `Make /readouts/${j}/expr rise with input (use input or a positive scale of it, not -input).`);
      }
    });
  }

  // ---------- units ----------
  {
    const checkUnit = (unit: string | undefined, label: string, path: string, what: string) => {
      const u = (unit ?? '').trim();
      if (u && MOJIBAKE.test(u)) {
        add('units', path, `The unit of ${what} "${label}" is garbled ("${u}").`, `Rewrite the unit at ${path} in plain UTF-8, for example "m/s²" or "°C".`);
      } else if (!u && !RATIO_LABEL.test(label)) {
        add('units', path, `${cap(what)} "${label}" has no unit.`, `Give ${path} a real unit (for example "m", "s", "N", "°C"), or relabel it as a ratio if it has none.`);
      }
    };
    checkUnit(input.unit, input.label ?? 'Input', '/input/unit', 'the input');
    controls.forEach((c, i) => checkUnit(c.unit, c.label, `/controls/${i}/unit`, 'the slider'));
    readouts.forEach((r, i) => checkUnit(r.unit, r.label, `/readouts/${i}/unit`, 'the readout'));
  }

  // ---------- explains ----------
  {
    const why = typeof spec.why === 'string' ? spec.why.trim() : '';
    const words = why ? why.split(/\s+/).length : 0;
    if (words < 60 || words > 150) {
      add('explains', '/why', `The explanation is ${words} words; it should be 60 to 150.`, words < 60 ? 'Expand why to 60-150 words: name the cause, the rule and what the child sees change.' : 'Cut why to at most 150 words, keeping the cause, the rule and what the child sees change.');
    }
    if (MOJIBAKE.test(why)) add('explains', '/why', 'The explanation contains garbled characters.', 'Rewrite symbols in why as plain UTF-8 (θ, √, ², °) or as words.');
    const facts = Array.isArray(spec.facts) ? spec.facts : [];
    if (facts.length < 2 || facts.length > 4) add('explains', '/facts', `The lab has ${facts.length} facts; it should have 2 to 4.`, 'Give facts 2 to 4 short, true entries about the science on screen.');
    facts.forEach((f, i) => {
      if (MOJIBAKE.test(f?.text ?? '')) add('explains', `/facts/${i}/text`, 'This fact contains garbled characters.', `Rewrite /facts/${i}/text in plain UTF-8.`);
    });
  }

  // ---------- board ----------
  if (board) {
    boardSrc.forEach(([path], b) => {
      if (path !== '/board/lights/level' && path !== '/board/vessel/level') return;
      for (let si = 0; si < NS; si++) {
        const v = B[si * NB + b]!;
        if (v < -0.02 || v > 1.02) {
          add('board', path, `The board ${path.includes('lights') ? 'lights' : 'beaker'} level reaches ${fmt(v)} at ${describe(si)}; it should stay between 0 and 1.`, `Wrap ${path} in clamp(..., 0, 1) or divide by the largest value it can reach.`);
          return;
        }
      }
    });
    const ri = board.screen?.readout;
    if (ri !== undefined && (!Number.isInteger(ri) || ri < 0 || ri >= NR)) {
      add('board', '/board/screen/readout', `The board screen points at readout ${ri}, which does not exist.`, `Set /board/screen/readout to an index from 0 to ${Math.max(0, NR - 1)}.`);
    }
  }

  // ---------- score ----------
  const checks: QualityCheck[] = LAB_STANDARD.map((c) => ({ id: c.id, label: c.label, passed: !counts.has(c.id) }));
  let total = 0;
  let got = 0;
  for (const c of checks) {
    const w = ERROR_CHECKS.has(c.id) ? 2 : 1;
    total += w;
    if (c.passed) got += w;
  }
  return { score: Math.round((100 * got) / total), checks, issues, samples: NS };
}

function cap(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
