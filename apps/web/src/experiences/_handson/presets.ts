// The Hands-on Lab's 49 built-in experiments, as the lab page received them (`plan` from /api/preset/<id>), and
// what the app derives from each: its kit modules, its prompt, its one-sentence why.
import data from './data/handson.json';

export interface LabControl {
  control: string;
  role: string;
}

export interface LabReagent {
  button: number;
  name: string;
  color: string;
  flame_color?: string;
}

export interface LabEffect {
  effect: string;
  gate?: string;
  params?: Record<string, unknown>;
  why?: string;
}

export interface LabPredict {
  ask: string;
  read: string;
  unit: string;
}

export interface LabPlan {
  id: string;
  title: string;
  subject: string;
  summary: string;
  honesty: string;
  hands: string;
  setup: string[];
  controls: LabControl[];
  effects: LabEffect[];
  steps: string[];
  explanation: string;
  questions: string[];
  pitfalls: string[];
  reagents: LabReagent[];
  predict: LabPredict | null;
}

interface CatalogEffect {
  id: string;
  needs_zones?: boolean;
}

export const CATALOG = data.catalog as unknown as { effects: CatalogEffect[] };
export const PRESETS = data.presets as unknown as LabPlan[];
export const FEATURED: readonly string[] = data.featured;

export const planById = (id: string): LabPlan | undefined => PRESETS.find((p) => p.id === id);

const ZONE_EFFECTS = new Set(CATALOG.effects.filter((e) => e.needs_zones).map((e) => e.id));

/** The plan needs the depth picture (app.js `wantZones`). */
export const planWantsZones = (p: LabPlan) => p.effects.some((e) => ZONE_EFFECTS.has(e.effect));

/** The plan listens to the microphone (app.js `planUsesMic`). */
export function planUsesMic(p: LabPlan): boolean {
  return p.effects.some((e) => {
    const q = e.params ?? {};
    return e.effect === 'sound_meter' || q.blow_out === true || Object.values(q).some((v) => v === 'mic');
  });
}

// The lab's control names (app.js CONTROL, engine.js sourceValue) and the registry module that carries each on the
// board. The knob's push is "button 3". The board has no microphone: the laptop's listens (app.js rawInputs), and
// `microphone` is the registry's name for that input.
const MODULE_OF: Record<string, string> = {
  button1: 'button',
  button2: 'button',
  button3: 'rotary_encoder',
  knob: 'rotary_encoder',
  distance: 'distance_sensor',
  tilt: 'icm40608',
  shake: 'icm40608',
  spin: 'icm40608',
  mic: 'microphone',
};

/** Registry module ids of every input the plan uses: its controls, its gates' buttons, its effects' sources. */
export function needsOf(p: LabPlan): string[] {
  const names: string[] = p.controls.map((c) => c.control);
  for (const e of p.effects) {
    const gate = /^(?:hold|toggle|latch|pulse):([1-3])/.exec(e.gate ?? '');
    if (gate) names.push(`button${gate[1]}`);
    for (const v of Object.values(e.params ?? {})) if (typeof v === 'string') names.push(v);
  }
  if (planUsesMic(p)) names.push('mic');
  const out: string[] = [];
  for (const n of names) {
    const m = MODULE_OF[n];
    if (m && !out.includes(m)) out.push(m);
  }
  return out;
}

/** Card and intro title: the lab title up to its colon ("Convex lens: focus a candle on a screen" -> "Convex lens"). */
export const shortTitle = (p: LabPlan) => p.title.split(':')[0]!.trim();

/** The open invitation: what your hands do. */
export const promptOf = (p: LabPlan) => `Try: ${p.hands}`;

/**
 * One sentence of the explanation for the why card: the first that is prose, not only a chemical equation. An
 * equation has no run of two lower-case letters, because an element symbol carries at most one.
 */
export function whyOf(p: LabPlan): string {
  const sentences = p.explanation.split(/(?<=[.!?])\s+(?=[A-Z0-9])/);
  return sentences.find((s) => /[a-z]{2}/.test(s)) ?? sentences[0]!;
}
