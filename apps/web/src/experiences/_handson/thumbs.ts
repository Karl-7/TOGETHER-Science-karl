// Course-card thumbnails for the lab experiments: each card runs its own engine on simulated hands and draws the
// lab's scene small. All cards share one animation loop that draws a single card per display frame, in turn, so a
// course page full of them costs one engine tick and one scene draw per frame however many are on screen.
// Loaded on demand (with the engine) the first time a card plays.
import { REDUCED_MOTION_QUERY } from '../../design/media';
import { LabEngine, LabScenes, SCENE_H, SCENE_W, type LabEngineInstance } from './engine/lab';
import { BoardLink } from './host/board';
import { SLIDERS, newSim, press, rawInputs, release, type SimState, type SliderId } from './host/inputs';
import { CATALOG, planById, planWantsZones, type LabPlan } from './presets';

/** Thumbnails draw at most at this device-pixel ratio (the app's card convention, sims/kit/ThumbCanvas). */
const MAX_DPR = 1.5;
/** The demo's rhythm, seconds: the hands sweep each slider and press a button once per period. */
const DEMO_PERIOD = 6;
const BACKGROUND = '#10141a';

interface Thumb {
  canvas: HTMLCanvasElement;
  plan: LabPlan;
  eng: LabEngineInstance;
  sim: SimState;
  wantZones: boolean;
  /** Buttons the plan uses (0, 1, 2 = button 1, 2, knob press). */
  buttons: (0 | 1 | 2)[];
}

// A board that never connects: the thumbnails always run on the simulator.
const noBoard = new BoardLink({ restartTiming() {}, forgetOutputs() {}, notice() {}, changed() {} });
const thumbs = new WeakMap<HTMLCanvasElement, Thumb>();
const active: Thumb[] = [];
let turn = 0;
let raf = 0;

function make(canvas: HTMLCanvasElement, plan: LabPlan): Thumb {
  const eng = LabEngine.create(CATALOG);
  eng.load(plan);
  const buttons = ([0, 1, 2] as const).filter((i) =>
    plan.controls.some((c) => c.control === `button${i + 1}`) || plan.reagents.some((r) => r.button === i + 1),
  );
  return { canvas, plan, eng, sim: newSim(), wantZones: planWantsZones(plan), buttons };
}

/**
 * The simulated hands: every slider swings over half its range around where it starts, the knob climbs, and one of
 * the plan's buttons is held for half of each period, in turn.
 */
function demo(th: Thumb, now: number) {
  const ids = Object.keys(SLIDERS) as SliderId[];
  ids.forEach((id, k) => {
    const s = SLIDERS[id];
    const v = s.value + ((s.max - s.min) / 4) * Math.sin((2 * Math.PI * now) / DEMO_PERIOD + (2 * Math.PI * k) / ids.length);
    th.sim.slider[id] = Math.min(s.max, Math.max(s.min, v));
  });
  th.sim.knob = Math.floor(now % DEMO_PERIOD); // one click a second, back to zero each period
  const beat = Math.floor(now / DEMO_PERIOD);
  const which = th.buttons[beat % Math.max(1, th.buttons.length)];
  for (const i of th.buttons) {
    if (i === which && now % DEMO_PERIOD < DEMO_PERIOD / 2) press(th.sim, i);
    else release(th.sim, i);
  }
}

function draw(th: Thumb) {
  const c = th.canvas;
  const dpr = Math.min(MAX_DPR, window.devicePixelRatio || 1);
  const w = Math.round(c.clientWidth * dpr);
  const h = Math.round(c.clientHeight * dpr);
  if (w <= 0 || h <= 0) return;
  if (c.width !== w || c.height !== h) {
    c.width = w;
    c.height = h;
  }
  const g = c.getContext('2d');
  if (!g) return;
  const now = performance.now() / 1000;
  demo(th, now);
  const O = th.eng.tick(rawInputs(noBoard, th.sim, now, th.wantZones, null), now);
  // The whole scene, centred, on the scene's own background.
  const k = Math.min(w / SCENE_W, h / SCENE_H);
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.fillStyle = BACKGROUND;
  g.fillRect(0, 0, w, h);
  g.setTransform(k, 0, 0, k, (w - SCENE_W * k) / 2, (h - SCENE_H * k) / 2);
  LabScenes.draw(g, SCENE_W, SCENE_H, O, now);
}

function loop() {
  raf = 0;
  if (!active.length) return;
  turn = (turn + 1) % active.length;
  draw(active[turn]!);
  raf = requestAnimationFrame(loop);
}

/** Show a lab experiment's thumbnail on `canvas` until the returned function is called. */
export function startThumb(canvas: HTMLCanvasElement, presetId: string): () => void {
  const plan = planById(presetId);
  if (!plan) return () => {};
  let th = thumbs.get(canvas);
  if (!th || th.plan !== plan) thumbs.set(canvas, (th = make(canvas, plan)));
  const t = th;
  // Reduced motion: one frame, kept as a still picture.
  if (window.matchMedia?.(REDUCED_MOTION_QUERY).matches) {
    draw(t);
    return () => {};
  }
  // A card that comes into view waits for its turn, so cards scrolled in together do not all draw in one task.
  active.push(t);
  if (!raf) raf = requestAnimationFrame(loop);
  return () => {
    const i = active.indexOf(t);
    if (i >= 0) active.splice(i, 1);
  };
}
