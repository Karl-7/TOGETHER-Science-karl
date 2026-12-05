import { describe, expect, it } from 'vitest';
import { BOARDS, assignPorts, boardById, checkPlan, type Stage } from '@together/labgen/plan';
import { boardShape, modulePoses } from './boardPose';
import { motionFrame, stageLayout, turnHalf, type Vec3 } from './stagePose';

/** A stage through the plan checks, as the server sends it. */
function staged(parts: string[], stage: unknown, board = '14port'): { stage: Stage; board: string } {
  const r = checkPlan({ title: 't', goal: 'g', board, parts: parts.map((module) => ({ module, purpose: 'x' })), stage });
  if (!r.ok || !r.plan.stage) throw new Error(r.ok ? 'no stage' : r.errors.join('\n'));
  return { stage: r.plan.stage, board };
}
const layoutOf = (parts: string[], stage: unknown, board = '14port', top = 0) => {
  const s = staged(parts, stage, board);
  const def = boardById(s.board)!;
  const ports = assignPorts(def, parts.map((module) => ({ module })));
  return { l: stageLayout(s.stage, def, ports, top), def, ports };
};
const close = (a: readonly number[], b: readonly number[]) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i]!, 6));

describe('stage placement', () => {
  it('puts a wall in front of an upright board at the distance from the sensor, wherever its port is', () => {
    for (const board of BOARDS.map((b) => b.id)) {
      const parts = ['button', 'distance_sensor'];
      const { l, def, ports } = layoutOf(parts, { module: 'distance_sensor', board: 'upright', motion: 'still', amount: 0, props: [{ prop: 'wall', size: 200, distance: 35 }] }, board, 6);
      const pose = modulePoses(def, ports).find((p) => p.module === 'distance_sensor')!;
      const shape = boardShape(def);
      // Standing on its short edge, face to +x: the board's length runs up from the surface.
      close(l.axis, [1, 0, 0]);
      close(l.origin, [1.6 + 6, shape.length / 2 - pose.x, pose.z]);
      const wall = l.props[0]!;
      expect(wall.at[0] - wall.half[0]).toBeCloseTo(l.origin[0] + 350);
      expect(wall.at[1] - wall.half[1]).toBeCloseTo(0);
      // The drawing frames the wall only where the sensor's line meets it.
      expect(l.max[0]).toBeCloseTo(wall.at[0] - wall.half[0]);
      expect(l.max[1]).toBeLessThan(wall.at[1] + wall.half[1]);
    }
  });

  it('holds a book over a flat board along the sensor, and stands a cup beside the board, never on it', () => {
    const { l, def } = layoutOf(['distance_sensor'], { module: 'distance_sensor', board: 'flat', motion: 'still', amount: 0, props: [{ prop: 'book', size: 20, distance: 15 }, { prop: 'cup', size: 10, distance: 0 }] });
    close(l.axis, [0, 1, 0]);
    const [book, cup] = l.props;
    expect(book!.at[1] - book!.half[1]).toBeCloseTo(l.origin[1] + 150);
    expect(book!.at[0]).toBeCloseTo(l.origin[0]);
    expect(cup!.at[1] - cup!.half[1]).toBeCloseTo(0);
    expect(cup!.at[0] - cup!.half[0]).toBeGreaterThanOrEqual(boardShape(def).length / 2 - 1e-9);
  });

  it('moves the board until its sensor meets the prop when the approach is the whole distance', () => {
    const { l } = layoutOf(['distance_sensor'], { module: 'distance_sensor', board: 'upright', motion: 'approach', amount: 999, props: [{ prop: 'box', size: 30, distance: 25 }] });
    expect(l.amount).toBeCloseTo(250);
    const box = l.props[l.target]!;
    expect(motionFrame(l, 1).apply(l.origin)[0]).toBeCloseTo(box.at[0] - box.half[0]);
    close(motionFrame(l, -1).apply(l.origin), l.origin);
  });

  it('brings the prop to the sensor instead when the children move the prop', () => {
    const { l } = layoutOf(['distance_sensor'], { module: 'distance_sensor', board: 'flat', motion: 'bring', amount: 10, props: [{ prop: 'hand', size: 15, distance: 20 }] });
    const hand = l.props[l.target]!;
    const f = motionFrame(l, 1);
    expect(f.shiftProp(hand.at)[1] - hand.half[1]).toBeCloseTo(l.origin[1] + 100);
    close(f.apply(l.origin), l.origin);
  });

  it('tips a board resting on the surface about its lowest edge: it neither sinks nor floats', () => {
    for (const pose of ['flat', 'upright'] as const) {
      const { l } = layoutOf(['icm40608'], { module: 'icm40608', board: pose, motion: 'tilt', amount: 40, props: [] });
      const h = l.board.half;
      const corners = [-1, 1].flatMap((a) => [-1, 1].flatMap((b) => [-1, 1].map((c) => [l.board.centre[0] + a * h[0], l.board.centre[1] + b * h[1], l.board.centre[2] + c * h[2]] as Vec3)));
      for (const s of [-1, -0.3, 0, 0.6, 1]) {
        const f = motionFrame(l, s);
        expect(Math.min(...corners.map((k) => f.apply(k)[1]))).toBeCloseTo(0, 6);
      }
    }
  });

  it('hangs the board from a hook a string length above its top and swings it about the hook', () => {
    const { l } = layoutOf(['icm40608'], { module: 'icm40608', board: 'hanging', motion: 'swing', amount: 30, props: [{ prop: 'string', size: 50, distance: 0 }] });
    const top: Vec3 = [l.board.centre[0], l.board.centre[1] + l.board.half[1], l.board.centre[2]];
    close(l.hook!, [top[0], top[1] + 500, top[2]]);
    const f = motionFrame(l, 1);
    const d = (p: Vec3) => Math.hypot(p[0] - l.hook![0], p[1] - l.hook![1], p[2] - l.hook![2]);
    expect(d(f.apply(top))).toBeCloseTo(500);
    expect(f.rot.angle).toBeCloseTo((30 * Math.PI) / 180);
    // The view frames the board at both ends of the swing.
    for (const s of [-1, 1]) {
      const p = motionFrame(l, s).apply(l.board.centre);
      for (let i = 0; i < 3; i++) expect(p[i]!).toBeGreaterThanOrEqual(l.min[i]! - 1e-9), expect(p[i]!).toBeLessThanOrEqual(l.max[i]! + 1e-9);
    }
  });

  it('steps a prop back when it would stand where another already does', () => {
    const { l } = layoutOf(['aht20'], { module: 'aht20', board: 'upright', motion: 'still', amount: 0, props: [{ prop: 'lamp', size: 40, distance: 10 }, { prop: 'cup', size: 10, distance: 12 }] });
    const [lamp, cup] = l.props;
    const a = turnHalf(lamp!.half, lamp!.rz);
    const b = turnHalf(cup!.half, cup!.rz);
    expect(Math.abs(lamp!.at[2] - cup!.at[2])).toBeGreaterThanOrEqual(a[2] + b[2] - 1e-9);
    // The nearer one keeps the module's line.
    expect(lamp!.at[2]).toBeCloseTo(l.origin[2]);
  });

});
