/**
 * LabSpec v1: a lab described as data. One physical input (or a touch slider) and optional on-screen controls
 * feed named variables computed by safe math expressions; a scene of simple primitives and a few readouts are
 * bound to those variables. A generic engine renders any valid spec, so a lab never contains code.
 *
 * Expressions are plain math over these names (see expr.ts for the full grammar):
 *   input        the live input value, in input.unit, between input.min and input.max
 *   t            seconds since the lab started
 *   <control id> the current value of each on-screen control
 *   <variable id> each variable; a variable may use only the variables listed before it
 *
 * Scene coordinates: x runs 0..100 left to right, y runs 0..62.5 top to bottom (a 16:10 stage).
 */

export const LABSPEC_VERSION = 1 as const;

/** Stage size in scene units (16:10). */
export const SCENE_W = 100;
export const SCENE_H = 62.5;

export const TOPICS = ['forces', 'matter', 'waves', 'life', 'earth', 'space', 'electricity', 'light', 'other'] as const;
export type LabTopic = (typeof TOPICS)[number];

export const INPUT_KINDS = ['distance', 'tilt', 'sound', 'light', 'temperature', 'co2', 'touch'] as const;
export type InputKind = (typeof INPUT_KINDS)[number];

export const BACKGROUNDS = ['lab', 'dark', 'sky', 'water', 'space', 'paper'] as const;
export type LabBackground = (typeof BACKGROUNDS)[number];

export const FIELD_KINDS = ['lines', 'arrows', 'heat'] as const;
export type FieldKind = (typeof FIELD_KINDS)[number];

/**
 * Optional surface a body or line is made of. It changes only how the object is shaded (highlights, reflections,
 * grain, transparency), never how it moves. Left out, the engine picks one from the color and shape.
 */
export const MATERIALS = ['metal', 'glass', 'wood', 'rubber', 'plastic', 'water', 'matte', 'leaf', 'glow'] as const;
export type Material = (typeof MATERIALS)[number];

/** Optional surface drawn behind the scene. Left out, the engine picks one that suits the background. */
export const BACKDROPS = ['bench', 'floor', 'grid', 'none'] as const;
export type Backdrop = (typeof BACKDROPS)[number];

/** Optional look for particles. Left out, particles under a liquid surface are bubbles, others are shaded balls. */
export const PARTICLE_STYLES = ['ball', 'bubble', 'glow'] as const;
export type ParticleStyle = (typeof PARTICLE_STYLES)[number];

export const SCENE_OBJECT_TYPES = ['body', 'line', 'field', 'wave', 'particles', 'liquid', 'gauge', 'trail'] as const;
export type SceneObjectType = (typeof SCENE_OBJECT_TYPES)[number];

/** A math expression over the lab's names (input, t, control ids, variable ids). */
export type Expr = string;

/**
 * Colors are `#rgb` or `#rrggbb` hex, or one of PALETTE's names. The validator replaces anything else with a
 * neutral default, so a renderer can pass the value straight to canvas or SVG.
 */
export type Color = string;

export interface LabInput {
  kind: InputKind;
  /** Short label, e.g. "Hand distance". */
  label: string;
  min: number;
  max: number;
  /** Display unit, e.g. "cm", "deg", "dB", "lux", "°C", "ppm", "%". */
  unit: string;
}

export interface LabControl {
  /** Identifier usable in expressions. */
  id: string;
  label: string;
  min: number;
  max: number;
  step: number;
  /** Starting value, inside min..max. */
  value: number;
  unit?: string;
}

export interface LabVariable {
  /** Identifier usable in later variables, readouts and the scene. */
  id: string;
  label?: string;
  expr: Expr;
  unit?: string;
}

/** Fields every scene object may carry. */
export interface SceneObjectBase {
  /**
   * Optional stable name (letters, digits, _ and -, at most 32 characters, unique in the scene). It keeps an
   * object's identity when a lab is refined, so only objects that are really new animate in.
   */
  id?: string;
}

/** A solid shape. x, y are its centre; w, h its size (a circle uses w as its diameter). */
export interface BodyObject extends SceneObjectBase {
  type: 'body';
  shape: 'circle' | 'rect';
  x: Expr;
  y: Expr;
  w: Expr;
  h: Expr;
  color: Color;
  label?: string;
  material?: Material;
}

/** A straight segment from (x1, y1) to (x2, y2): a rod, string, ray or force arrow. */
export interface LineObject extends SceneObjectBase {
  type: 'line';
  x1: Expr;
  y1: Expr;
  x2: Expr;
  y2: Expr;
  color: Color;
  /** Stroke width in scene units (default 0.4). */
  width?: Expr;
  /** Draw an arrowhead at (x2, y2). */
  arrow?: boolean;
  material?: Material;
}

/** A field around a source point. strength is a non-negative intensity, roughly 0..1 for a typical view. */
export interface FieldObject extends SceneObjectBase {
  type: 'field';
  kind: FieldKind;
  source: [Expr, Expr];
  strength: Expr;
  color: Color;
}

/**
 * A sine wave across the full stage width, centred on y: at each x it is drawn at
 *   y + amplitude * sin(2π (x - speed * t) / wavelength)
 * so with speed 0 there is a node at x = 0 (oscillate the amplitude over time for a standing wave).
 * amplitude and wavelength are in scene units, speed in scene units per second.
 */
export interface WaveObject extends SceneObjectBase {
  type: 'wave';
  amplitude: Expr;
  wavelength: Expr;
  speed: Expr;
  y: Expr;
  color: Color;
}

/** count dots drifting inside region [x, y, w, h]. speed in scene units/s; spread 0..1 is how random their motion is. */
export interface ParticlesObject extends SceneObjectBase {
  type: 'particles';
  count: number;
  speed: Expr;
  spread: Expr;
  color: Color;
  region: [Expr, Expr, Expr, Expr];
  style?: ParticleStyle;
}

/** Liquid filling a column from the stage floor. level is a fill fraction 0..1 of the stage height; x, w the column. */
export interface LiquidObject extends SceneObjectBase {
  type: 'liquid';
  level: Expr;
  color: Color;
  x: Expr;
  w: Expr;
}

/** A dial showing value between min and max, centred on (x, y). */
export interface GaugeObject extends SceneObjectBase {
  type: 'gauge';
  value: Expr;
  min: number;
  max: number;
  label: string;
  x: Expr;
  y: Expr;
  /** Decimal places of the value shown on the dial (0..6). Left out, it follows the scale. */
  digits?: number;
}

/** The recent path of the point (x, y), drawn as a fading line. */
export interface TrailObject extends SceneObjectBase {
  type: 'trail';
  x: Expr;
  y: Expr;
  color: Color;
}

export type SceneObject = BodyObject | LineObject | FieldObject | WaveObject | ParticlesObject | LiquidObject | GaugeObject | TrailObject;

export interface LabScene {
  background: LabBackground;
  backdrop?: Backdrop;
  /** Drawn in order: later objects on top. */
  objects: SceneObject[];
}

export interface LabReadout {
  label: string;
  expr: Expr;
  unit?: string;
  /** Decimal places shown (0..6, default 1). */
  digits?: number;
}

export interface LabFact {
  text: string;
  /** An http(s) URL backing the fact. */
  source?: string;
}

/**
 * Optional feedback on the kit's board (firmware/labbase): its 3x3 light grid, its speaker and its small screen.
 * Every part is optional; a part left out (or the whole section) falls back to the default the player derives
 * from the lab itself: the input's position in its range fills the lights in the first scene colour, and the
 * screen shows the lab title over the first readout. There is no default tone or beep.
 */
/**
 * The sound effects of the board's speaker, synthesized on the board (firmware/labbase; the same table as
 * @together/protocol BOARD_SOUNDS, which a test keeps equal). A `once` sound plays each time its `when` turns true;
 * a `level` sound keeps sounding at its level.
 */
export const LAB_SOUNDS = {
  drip: 'once',
  splash: 'once',
  pop: 'once',
  clink: 'once',
  thud: 'once',
  whoosh: 'once',
  pour: 'level',
  bubble: 'level',
  fizz: 'level',
  hiss: 'level',
  crackle: 'level',
  flame: 'level',
  scrape: 'level',
} as const;
export type LabSoundEffect = keyof typeof LAB_SOUNDS;

/** One sound effect of the board, for an event or a process the scene shows (a drop, an impact, a flame). */
export interface LabSound {
  effect: LabSoundEffect;
  /** A `level` sound's strength each frame, 0..1 (0 or less is silent; required); a `once` sound's loudness, default 1. */
  level?: Expr;
  /** A `once` sound plays each time this turns true (non-zero; required). A `level` sound sounds only while it is true. */
  when?: Expr;
  /** 0..1, small to big (default 0.5): a bigger drop, glass, object or bubble sounds lower and slower. */
  size?: Expr;
}

export interface LabBoard {
  /** The nine lights as a bar graph: level 0..1 lights that share of them, bottom row first, in color. */
  lights?: { level: Expr; color?: Color };
  /** A steady tone on the speaker, in Hz; 0 or less is silent. Keep it for a quantity that is a pitch or a rate. */
  tone?: Expr;
  /** One short beep each time this expression turns true (non-zero): a bounce, a crossing, a threshold. */
  beepWhen?: Expr;
  /** Sound effects (at most LIMITS.boardSounds); there is none by default. */
  sounds?: LabSound[];
  /**
   * A beaker the board draws on its small screen instead of the text, filled to level 0..1 with color; the board
   * tips it by its own motion sensor, so the liquid's surface stays level in the hand. Only for a lab about a
   * liquid. The live reading and label (at most LIMITS.boardTextChars) go on the picture's two text lines.
   */
  vessel?: { level: Expr; color?: Color; label?: string };
  /** The small screen: a title (at most LIMITS.boardTitleChars, default the lab title) and the readout (index) shown big. */
  screen?: { title?: string; readout?: number };
}

export interface LabSpec {
  version: 1;
  /** URL-safe slug: lowercase letters, digits and hyphens. */
  id: string;
  title: string;
  /** One sentence. */
  summary: string;
  topic: LabTopic;
  input: LabInput;
  controls: LabControl[];
  variables: LabVariable[];
  scene: LabScene;
  readouts: LabReadout[];
  /** Short explanation of the science, shown on demand. */
  why: string;
  facts: LabFact[];
  /** Optional board feedback; left out, the player derives one from the lab (see LabBoard). */
  board?: LabBoard;
  /** Optional: the textbook experiment the lab follows, and how it maps onto the lab (see LabTextbook). */
  textbook?: LabTextbook;
}

/** One step of a lab's procedure. `step` is the number (from 1) of the textbook step it carries out, 0 for one of the lab's own. */
export interface LabTextbookStep {
  text: string;
  step: number;
}

/**
 * A lab built from a textbook experiment: which one, its procedure in order, and which of the lab's names stand for the
 * experiment's variables. independent is "input", "t" or a control id; dependent is "input" or a variable id; either is
 * "" when the experiment has no such variable. adapted says which board sensor stands in for which textbook instrument.
 */
export interface LabTextbook {
  id: string;
  steps: LabTextbookStep[];
  independent: string;
  dependent: string;
  adapted: string;
}

/** Size limits the validator enforces (arrays are truncated, strings shortened). */
export const LIMITS = {
  idChars: 48,
  identChars: 32,
  titleChars: 80,
  summaryChars: 220,
  labelChars: 48,
  unitChars: 12,
  whyChars: 1200,
  factChars: 300,
  urlChars: 500,
  exprChars: 300,
  controls: 6,
  variables: 24,
  objects: 40,
  readouts: 6,
  facts: 6,
  particles: 400,
  numberAbs: 1e6,
  /** The board screen's title line holds 20 characters. */
  boardTitleChars: 20,
  /** A text line under the board's picture holds 26 characters. */
  boardTextChars: 26,
  boardSounds: 3,
  textbookSteps: 24,
} as const;

/** Named colors accepted in specs, mapped to the hex a renderer should use. */
export const PALETTE: Record<string, string> = {
  white: '#f5f7fa',
  black: '#111418',
  gray: '#8a94a3',
  slate: '#4a5568',
  red: '#e5484d',
  orange: '#f76b15',
  amber: '#ffb224',
  yellow: '#f5d90a',
  lime: '#99d52a',
  green: '#30a46c',
  teal: '#12a594',
  cyan: '#05a2c2',
  sky: '#68ddfd',
  blue: '#3e63dd',
  indigo: '#5b5bd6',
  violet: '#8e4ec6',
  purple: '#ab4aba',
  pink: '#d6409f',
  brown: '#a18072',
  gold: '#d4a017',
  silver: '#c0c6cf',
  copper: '#b87333',
  water: '#3a9ad9',
  leaf: '#4caf50',
};

/** Resolve a validated Color to hex. */
export function colorHex(c: Color): string {
  return c.startsWith('#') ? c : (PALETTE[c] ?? PALETTE.gray!);
}
