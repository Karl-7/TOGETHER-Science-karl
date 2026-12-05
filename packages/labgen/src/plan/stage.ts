/**
 * What the experiment looks like in the classroom: how the board sits and moves, and a few props from a fixed
 * library. The model names the props, their sizes and distances; code checks them here and places them (the Creator's
 * stagePose). Browser-safe kit data, like atech.ts.
 */
import { z } from 'zod';
import { MODULE_IDS } from './atech';

/**
 * How a prop is placed: `stand` on the surface and `held` in the module's line, both at a distance in front of the
 * module; `support` carries the board (a table); `hang` holds it up (a string); `along` lies on the module's line (a
 * ruler); `ride` floats over the board and moves with it (what the lab page draws).
 */
export type PropRest = 'stand' | 'held' | 'support' | 'hang' | 'along' | 'ride';

export interface StageProp {
  id: string;
  /** True: the children really have it, drawn solid. False: only the app draws it, drawn see-through and tagged. */
  real: boolean;
  rest: PropRest;
  /** Its one size in cm: what is measured, and the range a real one has. */
  size: { of: 'height' | 'length' | 'diameter' | 'edge'; min: number; max: number };
}

export const STAGE_PROPS = [
  { id: 'wall', real: true, rest: 'stand', size: { of: 'height', min: 100, max: 300 } },
  { id: 'book', real: true, rest: 'held', size: { of: 'height', min: 15, max: 35 } },
  { id: 'hand', real: true, rest: 'held', size: { of: 'length', min: 12, max: 20 } },
  { id: 'box', real: true, rest: 'stand', size: { of: 'edge', min: 10, max: 60 } },
  { id: 'ball', real: true, rest: 'stand', size: { of: 'diameter', min: 3, max: 30 } },
  { id: 'cup', real: true, rest: 'stand', size: { of: 'height', min: 6, max: 15 } },
  { id: 'lamp', real: true, rest: 'stand', size: { of: 'height', min: 20, max: 60 } },
  { id: 'table', real: true, rest: 'support', size: { of: 'length', min: 60, max: 200 } },
  { id: 'string', real: true, rest: 'hang', size: { of: 'length', min: 10, max: 200 } },
  { id: 'ruler', real: true, rest: 'along', size: { of: 'length', min: 15, max: 100 } },
  { id: 'flask', real: false, rest: 'ride', size: { of: 'height', min: 8, max: 30 } },
  { id: 'candle', real: false, rest: 'stand', size: { of: 'height', min: 5, max: 30 } },
] as const satisfies readonly StageProp[];

export type PropId = (typeof STAGE_PROPS)[number]['id'];
export const PROP_IDS = STAGE_PROPS.map((p) => p.id) as [PropId, ...PropId[]];
const PROP_BY_ID = new Map<string, StageProp>(STAGE_PROPS.map((p) => [p.id, p]));
export const propById = (id: string): StageProp | undefined => PROP_BY_ID.get(id);
/** Props that stand or are held in front of the module: what it senses, and what a motion goes to. */
export const facesModule = (id: string) => ['stand', 'held'].includes(propById(id)?.rest ?? '');

/** How the board sits. Upright and hanging boards face their modules sideways; flat and held ones face them up. */
export const STAGE_POSES = {
  flat: 'lies face up on a table or the floor',
  upright: 'stands on its edge, its modules facing sideways',
  held: "lies flat in a child's hand",
  hanging: 'hangs from the string, its modules facing sideways',
} as const;
export type StagePose = keyof typeof STAGE_POSES;
export const POSE_IDS = Object.keys(STAGE_POSES) as [StagePose, ...StagePose[]];

/**
 * How it moves, and what `amount` measures. A distance has no bound of its own but the prop it goes to (a board cannot
 * pass through it); an angle is bounded by what the motion is: a quarter turn tips a board on its side and swings a
 * string level, half a turn each way is a full turn.
 */
export const STAGE_MOTIONS = {
  still: { about: 'nothing moves', unit: 'none', max: 0 },
  approach: { about: 'the board moves toward the nearest prop in front of the module and back', unit: 'cm', max: Infinity },
  bring: { about: 'the nearest prop in front of the module is moved toward it and back', unit: 'cm', max: Infinity },
  tilt: { about: 'the board tips from side to side', unit: 'degrees each way', max: 90 },
  turn: { about: 'the board turns round on the spot', unit: 'degrees each way', max: 180 },
  swing: { about: 'the board swings on its string', unit: 'degrees each way', max: 90 },
} as const;
export type StageMotion = keyof typeof STAGE_MOTIONS;
export const MOTION_IDS = Object.keys(STAGE_MOTIONS) as [StageMotion, ...StageMotion[]];

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);

const StagePropSchema = z
  .object({ prop: z.enum(PROP_IDS), size: z.number().finite(), distance: z.number().finite() })
  .transform((p) => {
    const { min, max } = propById(p.prop)!.size;
    return { ...p, size: clamp(p.size, min, max), distance: Math.max(p.distance, 0) };
  });
export type StagePropPlacement = z.output<typeof StagePropSchema>;

/** The prop a motion goes to: the nearest one in front of the module, or -1. */
export function stageTarget(props: readonly StagePropPlacement[]): number {
  let best = -1;
  props.forEach((p, i) => {
    if (facesModule(p.prop) && (best < 0 || p.distance < props[best]!.distance)) best = i;
  });
  return best;
}

export const StageSchema = z
  .object({
    /** The module the experiment senses with; absent: the board's middle. */
    module: z.preprocess((v) => (v === '' || v === null ? undefined : v), z.enum(MODULE_IDS).optional()),
    board: z.enum(POSE_IDS),
    motion: z.enum(MOTION_IDS),
    amount: z.number().finite(),
    // Each prop at most once, so the library's size bounds the count.
    props: z.array(StagePropSchema).max(STAGE_PROPS.length),
  })
  .superRefine((s, ctx) => {
    const err = (path: (string | number)[], message: string) => ctx.addIssue({ code: z.ZodIssueCode.custom, path, message });
    const seen = new Set<string>();
    s.props.forEach((p, i) => {
      if (seen.has(p.prop)) err(['props', i, 'prop'], `${p.prop} is listed twice`);
      seen.add(p.prop);
    });
    const hangs = s.props.some((p) => propById(p.prop)?.rest === 'hang');
    if (s.board === 'hanging' && !hangs) err(['board'], 'a hanging board needs the string prop');
    if (s.board !== 'hanging' && hangs) err(['props'], 'the string is for a hanging board');
    if (s.motion === 'swing' && s.board !== 'hanging') err(['motion'], 'swing needs a hanging board');
    if ((s.motion === 'approach' || s.motion === 'bring') && stageTarget(s.props) < 0) err(['motion'], `${s.motion} needs a prop that stands or is held in front of the module`);
  })
  .transform((s) => {
    const t = stageTarget(s.props);
    const max = s.motion === 'approach' || s.motion === 'bring' ? (t >= 0 ? s.props[t]!.distance : 0) : STAGE_MOTIONS[s.motion].max;
    return { ...s, amount: clamp(s.amount, 0, max) };
  });

export type Stage = z.output<typeof StageSchema>;

const article = (word: string) => (/^[aeiou]/.test(word) ? 'an' : 'a');

/**
 * The stage in plain English for the build prompt: how the board sits and moves, and each prop with its size and
 * distance. Props the app only draws are said to be drawn, so the lab draws them instead of expecting them.
 */
export function stageSentence(stage: Stage, moduleName?: string): string {
  const parts = [`The board ${STAGE_POSES[stage.board]}${moduleName ? `; the ${moduleName} does the sensing` : ''}.`];
  const m = STAGE_MOTIONS[stage.motion];
  parts.push(`Motion: ${m.about}${m.unit === 'none' ? '' : `, ${stage.amount} ${m.unit}`}.`);
  for (const p of stage.props) {
    const def = propById(p.prop)!;
    const where = facesModule(p.prop) ? `, ${p.distance} cm in front of the module` : '';
    parts.push(`${article(p.prop)[0]!.toUpperCase()}${article(p.prop).slice(1)} ${p.prop}, ${p.size} cm ${def.size.of}${where}${def.real ? '' : ' (drawn by the app, not on the bench)'}.`);
  }
  return parts.join(' ');
}
