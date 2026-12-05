// The lab lesson both 3D chemistry experiments are built around, the way the PEP (人教版) textbooks lay out a lab:
// aim, principle, equipment and reagents, steps, observations and data, conclusion, discussion and cautions. This is
// the part code decides: which step is current, when it is done, and what was seen while it was current. A step is
// done by doing it in the scene, never by a "next" button: each experiment says, for its current step, whether what
// it asks for has happened, and the tracker moves on. Plain logic, no DOM.

export type StepState = 'done' | 'current' | 'todo';

/** The steps of a lesson, in order; one is current until all are done. */
export class StepTracker<Id extends string> {
  private i = 0;
  /** When each step was done (the clock the caller passes), null while it is not. */
  readonly doneAt: (number | null)[];
  /** When the lesson started: the clock at the first update after a reset. */
  startedAt: number | null = null;

  constructor(readonly ids: readonly Id[]) {
    this.doneAt = ids.map(() => null);
  }

  /** The index of the current step; ids.length once all are done. */
  get index(): number {
    return this.i;
  }

  get current(): Id | null {
    return this.ids[this.i] ?? null;
  }

  get finished(): boolean {
    return this.i >= this.ids.length;
  }

  state(k: number): StepState {
    return k < this.i ? 'done' : k === this.i ? 'current' : 'todo';
  }

  /** When step k became current (the end of the one before, or the start), null if it has not yet. */
  startOf(k: number): number | null {
    return k === 0 ? this.startedAt : (this.doneAt[k - 1] ?? null);
  }

  /**
   * One frame at time `t`: when what the current step asks for has happened (`holds`), that step is done and the
   * next one is current. At most one step a frame, so each step is judged on a frame after the one before it ended.
   * Returns the step done this frame, if any.
   */
  update(holds: (id: Id) => boolean, t: number): Id | null {
    if (this.startedAt === null) this.startedAt = t;
    const id = this.current;
    if (id === null || !holds(id)) return null;
    this.doneAt[this.i] = t;
    this.i++;
    return id;
  }

  reset(): void {
    this.i = 0;
    this.startedAt = null;
    this.doneAt.fill(null);
  }
}

/**
 * What was seen during each step, as the distinct values in the order they showed (a colour that turns green, red,
 * yellow is recorded as those three), for the observation table.
 */
export class SeenLog<Id extends string, V> {
  private seen = new Map<Id, V[]>();
  /** Records that `v` shows while step `id` is current. */
  note(id: Id | null, v: V): void {
    if (id === null) return;
    const list = this.seen.get(id) ?? [];
    if (list[list.length - 1] !== v) list.push(v);
    this.seen.set(id, list);
  }
  of(id: Id): readonly V[] {
    return this.seen.get(id) ?? [];
  }
  clear(): void {
    this.seen.clear();
  }
}

/** The mean of some numbers, null for none. */
export function mean(xs: readonly number[]): number | null {
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
}

/** Room left for the 3D picture once the panels laid over it are taken off each side (px). */
export interface Inset {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/**
 * How a camera with vertical field of view `fovDeg` frames a `w` x `h` (scene units) subject so that it fits the part
 * of a W x H picture the inset leaves free, centred there: the distance to stand back and the shift of the picture
 * (px, for camera.setViewOffset). With no free room it frames the whole picture.
 */
export function framing(W: number, H: number, inset: Inset, fovDeg: number, w: number, h: number) {
  let fw = W - inset.left - inset.right;
  let fh = H - inset.top - inset.bottom;
  const room = fw > 0 && fh > 0;
  if (!room) {
    fw = W;
    fh = H;
  }
  const half = Math.tan((fovDeg * Math.PI) / 360);
  const aspect = W / H;
  const dist = Math.max(h / (2 * half * (fh / H)), w / (2 * half * aspect * (fw / W)));
  const dx = room ? inset.left + fw / 2 - W / 2 : 0;
  const dy = room ? inset.top + fh / 2 - H / 2 : 0;
  return { dist, dx, dy };
}
