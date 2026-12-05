// Where the staged experiment's things sit and how they move: pure code over the board layout, the port assignment and
// the plan's stage. Millimetres; world y is up and the surface the board rests on is y = 0. A board that faces its
// modules sideways faces them along +x, so the props in front of it stand to its right. The Creator draws it from the
// side (x, y); z is depth, which only says what stands behind what.
import { propById, stageTarget, type BoardDef, type PortsResult, type PropId, type PropRest, type Stage } from '@together/labgen/plan';
import { boardShape, modulePoses } from './boardPose';

export type Vec3 = [number, number, number];

const PCB_T = 1.6;
const CM = 10;
const DEG = Math.PI / 180;

const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const scale = (a: Vec3, k: number): Vec3 => [a[0] * k, a[1] * k, a[2] * k];
/** Turn about world z by `t` (x toward y). */
const rotZ = (p: Vec3, t: number): Vec3 => [p[0] * Math.cos(t) - p[1] * Math.sin(t), p[0] * Math.sin(t) + p[1] * Math.cos(t), p[2]];
/** Turn about world y by `t` (z toward x). */
const rotY = (p: Vec3, t: number): Vec3 => [p[0] * Math.cos(t) + p[2] * Math.sin(t), p[1], -p[0] * Math.sin(t) + p[2] * Math.cos(t)];
/** Half extents of a box turned about z. */
export const turnHalf = (h: Vec3, t: number): Vec3 => [Math.abs(Math.cos(t)) * h[0] + Math.abs(Math.sin(t)) * h[1], Math.abs(Math.sin(t)) * h[0] + Math.abs(Math.cos(t)) * h[1], h[2]];

/**
 * A prop's box in its own frame for a given size (mm), from the shape of an ordinary one of its kind: x away from the
 * board, y up, z across. A held prop's own frame is the board's, so a book lies face down over a sensor that looks up
 * and stands face on in front of one that looks sideways. A backdrop (a wall) is a surface: the drawing frames the
 * part the sensor looks at, not all of it.
 */
export function propHalf(id: PropId, size: number): Vec3 {
  const s = size / 2;
  switch (id) {
    case 'wall':
      return [s / 20, s, s * 1.5];
    case 'book':
      return [s * 0.7, s / 8, s];
    case 'hand':
      return [s, s / 7, s * 0.45];
    case 'box':
    case 'ball':
      return [s, s, s];
    case 'cup':
      return [s * 0.75, s, s * 0.75];
    case 'lamp':
      return [s * 0.7, s, s * 0.5];
    case 'candle':
      return [s / 4, s, s / 4];
    case 'flask':
      return [s * 0.7, s, s * 0.7];
    case 'ruler':
      return [s, s / 100, s / 10];
    case 'table':
      return [s, s / 40, s / 2];
    case 'string':
      return [0, s, 0];
  }
}
export const isBackdrop = (id: PropId) => id === 'wall';

export interface PlacedProp {
  /** Index in the stage's props. */
  index: number;
  id: PropId;
  rest: PropRest;
  real: boolean;
  /** Size in mm. */
  size: number;
  /** Centre of its box at rest, world; for a riding prop in the board's frame, so it moves with the board. */
  at: Vec3;
  /** Turn about z of its own frame (a riding prop's undoes the board's, so it stands upright at rest). */
  rz: number;
  /** Half extents in its own frame. */
  half: Vec3;
}

export interface StageLayout {
  pose: Stage['board'];
  /** The board's frame (boardPose's: x along the layout, y up from its bottom face, z across) to the world at rest: turn about z, then move. */
  board: { rz: number; at: Vec3; half: Vec3; centre: Vec3 };
  /** Where the module the experiment senses with looks out from (the board's middle when there is none), and which way. */
  origin: Vec3;
  axis: Vec3;
  props: PlacedProp[];
  /** Index into `props` of what the motion goes to, or -1. */
  target: number;
  /** Where the string is tied, when the board hangs. */
  hook?: Vec3;
  /** The child's hand under a held board, in the board's frame. */
  holder?: PlacedProp;
  motion: Stage['motion'];
  /** mm for approach and bring, radians for the turns. */
  amount: number;
  min: Vec3;
  max: Vec3;
}

/**
 * Place the stage. `moduleTop` is how far the sensing module rises above the board's face (its model's height), so
 * distances run from its top as the sensor measures them.
 */
export function stageLayout(stage: Stage, board: BoardDef, ports: PortsResult, moduleTop = 0): StageLayout {
  const shape = boardShape(board);
  const L = shape.length;
  const W = shape.width;
  const side = stage.board === 'upright' || stage.board === 'hanging';
  // Upright and hanging boards stand on their short edge, their face turned to +x: the board's own y goes to +x and
  // its length runs up the view.
  const rz = side ? -Math.PI / 2 : 0;
  const stringProp = stage.props.find((p) => propById(p.prop)?.rest === 'hang');
  // A hanging board clears the surface by half its own length.
  const lift = stage.board === 'hanging' ? L / 2 : 0;
  const boardAt: Vec3 = side ? [0, L / 2 + lift, 0] : [0, 0, 0];
  const toWorld = (p: Vec3) => add(rotZ(p, rz), boardAt);
  const pose = stage.module ? modulePoses(board, ports).find((p) => p.module === stage.module) : undefined;
  const local: Vec3 = [pose?.x ?? 0, PCB_T + (pose ? moduleTop : 0), pose?.z ?? 0];
  const origin = toWorld(local);
  const axis = rotZ([0, 1, 0], rz).map((v) => Math.round(v)) as Vec3;
  const up = Math.abs(axis[1]) > Math.abs(axis[0]);
  const boardHalf = turnHalf([L / 2, PCB_T / 2, W / 2], rz);
  const centre = toWorld([0, PCB_T / 2, 0]);

  const along = (h: Vec3) => Math.abs(axis[0]) * h[0] + Math.abs(axis[1]) * h[1];
  const props: PlacedProp[] = stage.props.map((p, index) => {
    const def = propById(p.prop)!;
    const size = p.size * CM;
    const d = p.distance * CM;
    const half = propHalf(p.prop, size);
    let at: Vec3 = [0, 0, 0];
    let turn = 0;
    switch (def.rest) {
      case 'held': {
        turn = rz;
        at = add(origin, scale(axis, d + along(turnHalf(half, turn))));
        break;
      }
      case 'stand': {
        if (up) {
          // Over a sensor that looks up nothing can stand: it stands beside the board, never on it.
          at = [Math.max(origin[0] + d, boardHalf[0]) + half[0], half[1], origin[2]];
        } else {
          at = add(origin, scale(axis, d + along(half)));
          at[1] = half[1];
        }
        break;
      }
      case 'along': {
        // Up beside the board for a sensor that looks up, on the surface under the line for one that looks sideways.
        turn = up ? -Math.PI / 2 : 0;
        at = up ? [boardHalf[0] + half[1], half[0], origin[2]] : [origin[0] + half[0], half[1], origin[2]];
        break;
      }
      case 'ride': {
        // Over the module along the board's own up, in the board's frame, so it moves with the board.
        turn = -rz;
        at = add(local, [0, d + turnHalf(half, turn)[1], 0]);
        break;
      }
      case 'support':
      case 'hang':
        break; // placed below, once the rest is known
    }
    return { index, id: p.prop, rest: def.rest, real: def.real, size, at, rz: turn, half };
  });

  const top = add(centre, [0, boardHalf[1], 0]);
  const hook: Vec3 | undefined = stringProp ? [top[0], top[1] + stringProp.size * CM, top[2]] : undefined;
  const target = stageTarget(stage.props);
  const amount = stage.motion === 'approach' || stage.motion === 'bring' ? stage.amount * CM : stage.amount * DEG;
  const layout: StageLayout = { pose: stage.board, board: { rz, at: boardAt, half: boardHalf, centre }, origin, axis, props, target, hook, motion: stage.motion, amount, min: [0, 0, 0], max: [0, 0, 0] };
  for (const p of props) if (p.rest === 'hang' && hook) p.at = add(top, [0, p.half[1], 0]);
  // Two things cannot stand in one place: nearest first, a prop that would overlap one already placed steps back
  // (away from the viewer, drawn behind it) until it clears it, so the nearest keeps the module's line.
  const placed: PlacedProp[] = [];
  for (const p of [...props].filter((q) => q.rest === 'stand' || q.rest === 'held').sort((a, b) => stage.props[a.index]!.distance - stage.props[b.index]!.distance)) {
    const h = turnHalf(p.half, p.rz);
    const overlap = (q: PlacedProp) => {
      const g = turnHalf(q.half, q.rz);
      return [0, 1, 2].every((i) => Math.abs(p.at[i]! - q.at[i]!) < h[i]! + g[i]!);
    };
    // Each step goes behind the prop it hit, so this ends after at most one step per placed prop.
    for (let q = placed.find(overlap); q; q = placed.find(overlap)) p.at[2] = q.at[2] - turnHalf(q.half, q.rz)[2] - h[2];
    placed.push(p);
  }
  if (stage.board === 'held') {
    // The stage's own hand when it has one, else an ordinary child's: the middle of the hand's range.
    const def = propById('hand')!;
    const size = (stage.props.find((p) => p.prop === 'hand')?.size ?? (def.size.min + def.size.max) / 2) * CM;
    const half = propHalf('hand', size);
    layout.holder = { index: -1, id: 'hand', rest: 'held', real: true, size, at: [0, -half[1], 0], rz: 0, half };
  }

  // The drawing frames the board through its whole motion and every prop; a backdrop (a wall) only where the sensor's
  // line meets it, the rest of it runs out of the picture. A support (a table) goes under the rest afterwards and adds
  // nothing: its legs may run out of the picture too.
  const lo: Vec3 = [Infinity, Infinity, Infinity];
  const hi: Vec3 = [-Infinity, -Infinity, -Infinity];
  const grow = (c: Vec3, h: Vec3) => {
    for (let i = 0; i < 3; i++) {
      lo[i] = Math.min(lo[i]!, c[i]! - h[i]!);
      hi[i] = Math.max(hi[i]!, c[i]! + h[i]!);
    }
  };
  for (const s of [-1, -0.5, 0, 0.5, 1]) {
    const f = motionFrame(layout, s);
    const corners = [-1, 1].flatMap((a) => [-1, 1].flatMap((b) => [-1, 1].map((c) => [a * boardHalf[0], b * boardHalf[1], c * boardHalf[2]] as Vec3)));
    for (const k of corners) grow(f.apply(add(centre, k)), [0, 0, 0]);
    if (hook) grow(hook, [0, 0, 0]);
    if (layout.holder) grow(f.apply(toWorld(layout.holder.at)), turnHalf(layout.holder.half, rz));
    props.forEach((p) => {
      if (p.rest === 'support' || p.rest === 'hang') return;
      if (p.rest === 'ride') return grow(f.apply(toWorld(p.at)), p.half);
      const h = turnHalf(p.half, p.rz);
      const c = p.index === target ? f.shiftProp(p.at) : p.at;
      if (isBackdrop(p.id)) grow([c[0] - h[0], origin[1], origin[2]], [0, 0, 0]);
      else grow(c, h);
    });
  }
  lo[1] = Math.min(lo[1], 0);
  for (const p of props) {
    if (p.rest !== 'support') continue;
    p.at = [(lo[0] + hi[0]) / 2, -p.half[1], (lo[2] + hi[2]) / 2];
  }
  layout.min = lo;
  layout.max = hi;
  return layout;
}

export interface MotionFrame {
  /** Where a point that moves with the board is at this phase. */
  apply: (p: Vec3) => Vec3;
  /** Where the target prop is at this phase. */
  shiftProp: (p: Vec3) => Vec3;
  /** The board's turn about `pivot`, about world z (tilt, swing) or y (turn), and its move. */
  rot: { axis: 'y' | 'z'; angle: number; pivot: Vec3 };
  shift: Vec3;
  propShift: Vec3;
}

/**
 * The motion at phase `s` in [-1, 1]: a turn goes to `s` times its angle; approach and bring go `(1 + s) / 2` of
 * their distance, so s = 1 is the nearest point. A board resting on the surface tips about its lowest edge, so it
 * neither sinks into the surface nor floats.
 */
export function motionFrame(l: StageLayout, s: number): MotionFrame {
  let rot: MotionFrame['rot'] = { axis: 'z', angle: 0, pivot: l.board.centre };
  let shift: Vec3 = [0, 0, 0];
  let propShift: Vec3 = [0, 0, 0];
  const k = (1 + s) / 2;
  switch (l.motion) {
    case 'approach':
      shift = scale(l.axis, k * l.amount);
      break;
    case 'bring':
      propShift = scale(l.axis, -k * l.amount);
      break;
    case 'tilt': {
      const a = s * l.amount;
      rot = { axis: 'z', angle: a, pivot: l.board.centre };
      if (l.pose === 'flat' || l.pose === 'upright') {
        const [hx, hy] = l.board.half;
        shift = [0, hx * Math.abs(Math.sin(a)) + hy * Math.cos(a) - hy, 0];
      }
      break;
    }
    case 'turn':
      rot = { axis: 'y', angle: s * l.amount, pivot: l.board.centre };
      break;
    case 'swing':
      rot = { axis: 'z', angle: s * l.amount, pivot: l.hook ?? l.board.centre };
      break;
    case 'still':
      break;
  }
  const r = rot;
  const apply = (p: Vec3): Vec3 => {
    const q: Vec3 = [p[0] - r.pivot[0], p[1] - r.pivot[1], p[2] - r.pivot[2]];
    return add(add(r.axis === 'z' ? rotZ(q, r.angle) : rotY(q, r.angle), r.pivot), shift);
  };
  return { apply, shiftProp: (p) => add(p, propShift), rot, shift, propShift };
}
