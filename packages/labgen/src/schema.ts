/**
 * JSON schema of the LabSpec the model writes (structured output), and the field tables the system prompt is
 * written from. Every property is required so the grammar stays small; optional fields are written as "" or a
 * neutral value and the validator drops them. `id` and `version` are filled by the server.
 *
 * Property order is the order the model writes in. The scene comes before the variables so a live preview can
 * show the title, the backdrop and the setting within a couple of seconds; moving parts that use variables
 * appear as soon as those are written.
 *
 * To teach the model a new optional field (for example a body material or a scene backdrop), add one entry to
 * SCENE_OBJECTS or SCENE_FIELDS below with its schema and a one-line doc. The schema, the prompt's field list
 * and the examples' key order all follow from these tables.
 */
import { BACKDROPS, BACKGROUNDS, FIELD_KINDS, INPUT_KINDS, LAB_SOUNDS, MATERIALS, PARTICLE_STYLES, TOPICS } from '@together/labspec';

type Schema = Record<string, unknown>;

const str: Schema = { type: 'string' };
const num: Schema = { type: 'number' };
const strList: Schema = { type: 'array', items: str };
const bool: Schema = { type: 'boolean' };
const int: Schema = { type: 'integer' };
const oneOf = (values: readonly string[]): Schema => ({ type: 'string', enum: [...values] });

function obj(properties: Record<string, Schema>): Schema {
  return { type: 'object', properties, required: Object.keys(properties), additionalProperties: false };
}
const tag = (v: string): Schema => ({ type: 'string', enum: [v] });

/** One field the model writes: its schema and, optionally, how the prompt describes it. */
export interface FieldDef {
  schema: Schema;
  doc?: string;
}

export interface ObjectDef {
  /** Fields after `type`, in writing order. */
  fields: Record<string, FieldDef>;
  /** What the object is and how its fields work, for the prompt. */
  doc: string;
}

const f = (schema: Schema, doc?: string): FieldDef => (doc ? { schema, doc } : { schema });
/** An optional look field: one of `values`, or "" to let the engine choose. */
const look = (values: readonly string[]): FieldDef => f(oneOf(['', ...values]), `${values.join(', ')} or ""`);

/** Scene object types, in the order the prompt lists them. */
export const SCENE_OBJECTS: Record<string, ObjectDef> = {
  body: {
    fields: { shape: f(oneOf(['circle', 'rect']), 'circle or rect'), x: f(str), y: f(str), w: f(str), h: f(str), color: f(str), material: look(MATERIALS), label: f(str) },
    doc: 'A solid shape. x, y are the centre; a circle uses w as its diameter. label is a word or two shown beside it, or "".',
  },
  line: {
    fields: { x1: f(str), y1: f(str), x2: f(str), y2: f(str), color: f(str), material: look(MATERIALS), width: f(str), arrow: f(bool) },
    doc: 'A rod, string, ramp surface, ray or force arrow. width in scene units ("0.4" is typical, "0.8" for a solid rod or ramp); arrow true draws an arrowhead at x2, y2 (use it for forces, velocities and rays).',
  },
  field: {
    fields: { kind: f(oneOf(FIELD_KINDS), FIELD_KINDS.join(', ')), source: f(strList, '[x, y]'), strength: f(str), color: f(str) },
    doc: 'A field around a source point. strength around 0 to 1.',
  },
  wave: {
    fields: { amplitude: f(str), wavelength: f(str), speed: f(str), y: f(str), color: f(str) },
    doc: 'Drawn across the full width as y + amplitude * sin(2 * pi * (x - speed * t) / wavelength). speed "0" with an amplitude that oscillates in t makes a standing wave with a node at x = 0.',
  },
  particles: {
    fields: { count: f(int), speed: f(str), spread: f(str), color: f(str), style: look(PARTICLE_STYLES), region: f(strList, '[x, y, w, h]') },
    doc: 'count (1 to 400) dots drifting inside region, given by its top-left corner and size. speed in scene units per second, spread 0 to 1 is how random the motion is. style ball (shaded spheres), bubble (bubbles in a liquid) or glow (bright points, for light, sparks or hot gas).',
  },
  liquid: {
    fields: { level: f(str), color: f(str), x: f(str), w: f(str) },
    doc: 'A glass column with liquid filled from the floor; it draws its own glass from near the top of the stage down to the floor. level is the fill fraction 0 to 1, x the left edge of the column (not its centre), w its width.',
  },
  gauge: {
    fields: { value: f(str), min: f(num), max: f(num), label: f(str), x: f(str), y: f(str) },
    doc: 'A dial centred on x, y showing value between min and max (numbers). label names the quantity with its unit, like "Speed (m/s)".',
  },
  trail: {
    fields: { x: f(str), y: f(str), color: f(str) },
    doc: 'Draws the recent path of a moving point; put it before the body it follows.',
  },
};

/** Fields of `scene` before `objects`. */
export const SCENE_FIELDS: Record<string, FieldDef> = {
  background: f(oneOf(BACKGROUNDS), BACKGROUNDS.join(', ')),
  backdrop: look(BACKDROPS),
};

/** Top-level keys in writing order. */
export const WIRE_ORDER = ['title', 'summary', 'topic', 'input', 'controls', 'scene', 'variables', 'readouts', 'board', 'why', 'facts'] as const;

const fieldSchemas = (fields: Record<string, FieldDef>) => Object.fromEntries(Object.entries(fields).map(([k, d]) => [k, d.schema]));

const sceneObject: Schema = {
  anyOf: Object.entries(SCENE_OBJECTS).map(([type, def]) => obj({ type: tag(type), ...fieldSchemas(def.fields) })),
};

const TOP: Record<(typeof WIRE_ORDER)[number], Schema> = {
  title: str,
  summary: str,
  topic: oneOf(TOPICS),
  input: obj({ kind: oneOf(INPUT_KINDS), label: str, min: num, max: num, unit: str }),
  controls: { type: 'array', items: obj({ id: str, label: str, min: num, max: num, step: num, value: num, unit: str }) },
  scene: obj({ ...fieldSchemas(SCENE_FIELDS), objects: { type: 'array', items: sceneObject } }),
  variables: { type: 'array', items: obj({ id: str, label: str, expr: str, unit: str }) },
  readouts: { type: 'array', items: obj({ label: str, expr: str, unit: str, digits: int }) },
  board: obj({
    lights: obj({ level: str, color: str }),
    vessel: obj({ level: str, color: str, label: str }),
    tone: str,
    beepWhen: str,
    sounds: { type: 'array', items: obj({ effect: oneOf(Object.keys(LAB_SOUNDS)), level: str, when: str, size: str }) },
    screen: obj({ title: str, readout: int }),
  }),
  why: str,
  facts: { type: 'array', items: obj({ text: str, source: str }) },
};

/**
 * The model writes every board key; "" (or a negative readout) means "left out". Returns the board without those
 * parts, or undefined when nothing is left, so the player falls back to its default.
 */
export function cleanWireBoard(v: unknown): Record<string, unknown> | undefined {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return undefined;
  const given = (x: unknown) => x !== undefined && x !== null && !(typeof x === 'string' && x.trim() === '');
  const part = (x: unknown, keep: (o: Record<string, unknown>) => boolean) => {
    if (!x || typeof x !== 'object' || Array.isArray(x)) return undefined;
    const o = Object.fromEntries(Object.entries(x as Record<string, unknown>).filter(([k, y]) => given(y) && !(k === 'readout' && typeof y === 'number' && y < 0)));
    return keep(o) ? o : undefined;
  };
  const b = v as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  const lights = part(b.lights, (o) => 'level' in o);
  const vessel = part(b.vessel, (o) => 'level' in o);
  const screen = part(b.screen, (o) => Object.keys(o).length > 0);
  if (lights) out.lights = lights;
  if (vessel) out.vessel = vessel;
  if (given(b.tone)) out.tone = b.tone;
  if (given(b.beepWhen)) out.beepWhen = b.beepWhen;
  const sounds = Array.isArray(b.sounds) ? b.sounds.map((x) => part(x, (o) => 'effect' in o)).filter((x) => x) : [];
  if (sounds.length) out.sounds = sounds;
  if (screen) out.screen = screen;
  return Object.keys(out).length ? out : undefined;
}

export const LABSPEC_OUTPUT_SCHEMA: Schema = obj(Object.fromEntries(WIRE_ORDER.map((k) => [k, TOP[k]])));

/** A lab built from a textbook experiment also writes its textbook section, last (see LabTextbook in @together/labspec). */
export const TEXTBOOK_LABSPEC_OUTPUT_SCHEMA: Schema = obj({
  ...Object.fromEntries(WIRE_ORDER.map((k) => [k, TOP[k]])),
  textbook: obj({ id: str, steps: { type: 'array', items: obj({ text: str, step: int }) }, independent: str, dependent: str, adapted: str }),
});

/** One prompt line per scene object type: `- body: { type, shape: circle or rect, x, ... }. doc` */
export function sceneObjectDocs(): string {
  return Object.entries(SCENE_OBJECTS)
    .map(([type, def]) => {
      const fields = Object.entries(def.fields).map(([k, d]) => (d.doc ? `${k}: ${d.doc}` : k));
      return `- ${type}: { type, ${fields.join(', ')} }. ${def.doc}`;
    })
    .join('\n');
}

/** The scene fields before objects, for the prompt: "background (lab, dark, ...)" */
export function sceneFieldDocs(): string {
  return Object.entries(SCENE_FIELDS)
    .map(([k, d]) => (d.doc ? `${k} (${d.doc})` : k))
    .join(', ');
}
