/**
 * validateLabSpec: checks an untrusted value (model output, a shared lab, a saved file) against LabSpec v1 and
 * returns a clean copy. Recoverable problems are fixed quietly (strings trimmed and shortened, numbers clamped,
 * ranges reordered, lists capped, unknown colors replaced); problems that would leave the lab meaningless are
 * returned as errors, each prefixed with the path it concerns, so a model can be asked to fix them.
 */
import { RESERVED_NAMES, exprError } from './expr';
import {
  BACKDROPS,
  BACKGROUNDS,
  FIELD_KINDS,
  MATERIALS,
  PARTICLE_STYLES,
  INPUT_KINDS,
  LAB_SOUNDS,
  LIMITS,
  PALETTE,
  SCENE_OBJECT_TYPES,
  TOPICS,
  type Color,
  type LabBoard,
  type LabControl,
  type LabFact,
  type LabInput,
  type LabReadout,
  type LabSound,
  type LabSoundEffect,
  type LabSpec,
  type LabTextbook,
  type LabVariable,
  type SceneObject,
} from './types';

export type ValidationResult = { ok: true; spec: LabSpec } | { ok: false; errors: string[] };

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

const IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/;
/** Names every expression may read besides control and variable ids. */
export const BUILTIN_NAMES = ['input', 't'] as const;
const FORBIDDEN_IDS = new Set(['__proto__', 'prototype', 'constructor', 'hasOwnProperty', 'toString', 'valueOf']);

// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F​-‏‪-‮⁦-⁩]/g;

/** Trim, strip control characters, replace em dashes, collapse runs of spaces, shorten to `max` characters. */
export function cleanText(v: unknown, max: number, multiline = false): string {
  if (typeof v !== 'string') return typeof v === 'number' && Number.isFinite(v) ? String(v) : '';
  let s = v.replace(CONTROL_CHARS, '').replace(/\s*—\s*/g, ', ');
  s = multiline ? s.replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n') : s.replace(/\s+/g, ' ');
  s = s.trim();
  if (s.length > max) {
    const cut = s.slice(0, max);
    const space = cut.lastIndexOf(' ');
    s = (space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,;:.-]+$/, '');
  }
  return s;
}

export function slugify(s: string): string {
  return (
    s
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, LIMITS.idChars)
      .replace(/-+$/, '') || 'lab'
  );
}

function toNum(v: unknown): number | undefined {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
  if (!Number.isFinite(n)) return undefined;
  return Math.min(LIMITS.numberAbs, Math.max(-LIMITS.numberAbs, n));
}

const HEX = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;
function toColor(v: unknown, fallback: Color = 'gray'): Color {
  if (typeof v !== 'string') return fallback;
  const s = v.trim();
  if (HEX.test(s)) return s.toLowerCase();
  const name = s.toLowerCase();
  if (Object.prototype.hasOwnProperty.call(PALETTE, name)) return name;
  if (name === 'grey') return 'gray';
  return fallback;
}

function toEnum<T extends string>(v: unknown, allowed: readonly T[]): T | undefined {
  if (typeof v !== 'string') return undefined;
  const s = v.trim().toLowerCase();
  return (allowed as readonly string[]).includes(s) ? (s as T) : undefined;
}

function toHttpUrl(v: unknown): string | undefined {
  if (typeof v !== 'string') return undefined;
  const s = v.trim();
  if (s.length > LIMITS.urlChars) return undefined;
  try {
    const u = new URL(s);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : undefined;
  } catch {
    return undefined;
  }
}

class Ctx {
  readonly errors: string[] = [];
  err(path: string, msg: string): void {
    this.errors.push(`${path}: ${msg}`);
  }
  /** An expression field: numbers are accepted and turned into text; invalid expressions are errors. */
  expr(v: unknown, path: string, names: ReadonlySet<string>, fallback?: string): string {
    let s: string;
    if (typeof v === 'number' && Number.isFinite(v)) s = String(v);
    else if (typeof v === 'string' && v.trim() !== '') s = v.trim();
    else if (fallback !== undefined) return fallback;
    else {
      this.err(path, 'missing expression');
      return '0';
    }
    const e = exprError(s, names);
    if (e) this.err(path, `${e} (expression "${s.slice(0, 80)}")`);
    return s;
  }
}

function list(v: unknown, cap: number): unknown[] {
  return Array.isArray(v) ? v.slice(0, cap) : [];
}

function validIdent(id: string, taken: Set<string>): string | null {
  if (!IDENT.test(id)) return 'must be a name of letters, digits and _ (starting with a letter)';
  if (id.length > LIMITS.identChars) return `must be at most ${LIMITS.identChars} characters`;
  if (RESERVED_NAMES.has(id) || (BUILTIN_NAMES as readonly string[]).includes(id)) return `"${id}" is reserved`;
  if (FORBIDDEN_IDS.has(id)) return `"${id}" is not allowed`;
  if (taken.has(id)) return `"${id}" is used twice`;
  return null;
}

function parseInput(v: unknown, c: Ctx): LabInput {
  const o = isObj(v) ? v : {};
  if (!isObj(v)) c.err('input', 'missing');
  const kind = toEnum(o.kind, INPUT_KINDS);
  if (!kind) c.err('input.kind', `must be one of ${INPUT_KINDS.join(', ')}`);
  let min = toNum(o.min);
  let max = toNum(o.max);
  if (min === undefined || max === undefined) {
    c.err('input', 'min and max must be numbers');
    min ??= 0;
    max ??= 100;
  }
  if (min > max) [min, max] = [max, min];
  if (min === max) c.err('input', 'min and max must differ');
  return {
    kind: kind ?? 'touch',
    label: cleanText(o.label, LIMITS.labelChars) || 'Input',
    min,
    max,
    unit: cleanText(o.unit, LIMITS.unitChars),
  };
}

function parseControl(v: unknown, i: number, c: Ctx, taken: Set<string>): LabControl | null {
  const path = `controls[${i}]`;
  if (!isObj(v)) {
    c.err(path, 'must be an object');
    return null;
  }
  const id = typeof v.id === 'string' ? v.id.trim() : '';
  const bad = validIdent(id, taken);
  if (bad) {
    c.err(`${path}.id`, bad);
    return null;
  }
  taken.add(id);
  let min = toNum(v.min) ?? 0;
  let max = toNum(v.max) ?? 1;
  if (min > max) [min, max] = [max, min];
  if (min === max) max = min + 1;
  let step = toNum(v.step) ?? 0;
  if (!(step > 0) || step > max - min) step = (max - min) / 100;
  const value = Math.min(max, Math.max(min, toNum(v.value) ?? min));
  const out: LabControl = { id, label: cleanText(v.label, LIMITS.labelChars) || id, min, max, step, value };
  const unit = cleanText(v.unit, LIMITS.unitChars);
  if (unit) out.unit = unit;
  return out;
}

function parseVariable(v: unknown, i: number, c: Ctx, taken: Set<string>, names: Set<string>): LabVariable | null {
  const path = `variables[${i}]`;
  if (!isObj(v)) {
    c.err(path, 'must be an object');
    return null;
  }
  const id = typeof v.id === 'string' ? v.id.trim() : '';
  const bad = validIdent(id, taken);
  if (bad) {
    c.err(`${path}.id`, bad);
    return null;
  }
  // A variable sees only the names defined before it.
  const expr = c.expr(v.expr, `${path}.expr`, names);
  taken.add(id);
  names.add(id);
  const out: LabVariable = { id, expr };
  const label = cleanText(v.label, LIMITS.labelChars);
  if (label) out.label = label;
  const unit = cleanText(v.unit, LIMITS.unitChars);
  if (unit) out.unit = unit;
  return out;
}

function pair(v: unknown, path: string, c: Ctx, names: ReadonlySet<string>, n: number): string[] {
  const arr = Array.isArray(v) ? v : [];
  if (arr.length !== n) c.err(path, `must be a list of ${n} expressions`);
  return Array.from({ length: n }, (_, k) => c.expr(arr[k], `${path}[${k}]`, names, '0'));
}

const OBJECT_ID = /^[A-Za-z0-9_-]{1,32}$/;

/**
 * Optional presentation fields shared by the object types: an id that is unique in the scene, a known material,
 * particle style and gauge digits. Anything unknown is dropped quietly, never an error, so these can only add.
 */
function withExtras(out: SceneObject, v: Obj, ids: Set<string>): SceneObject {
  const id = typeof v.id === 'string' ? v.id.trim() : '';
  if (OBJECT_ID.test(id) && !FORBIDDEN_IDS.has(id) && !ids.has(id)) {
    ids.add(id);
    out.id = id;
  }
  if (out.type === 'body' || out.type === 'line') {
    const m = toEnum(v.material, MATERIALS);
    if (m) out.material = m;
  }
  if (out.type === 'particles') {
    const st = toEnum(v.style, PARTICLE_STYLES);
    if (st) out.style = st;
  }
  if (out.type === 'gauge') {
    const d = toNum(v.digits);
    if (d !== undefined) out.digits = Math.round(Math.min(6, Math.max(0, d)));
  }
  return out;
}

function parseObject(v: unknown, i: number, c: Ctx, names: ReadonlySet<string>, ids: Set<string>): SceneObject | null {
  const path = `scene.objects[${i}]`;
  if (!isObj(v)) {
    c.err(path, 'must be an object');
    return null;
  }
  const o = parseObjectCore(v, path, c, names);
  return o ? withExtras(o, v, ids) : null;
}

function parseObjectCore(v: Obj, path: string, c: Ctx, names: ReadonlySet<string>): SceneObject | null {
  const type = toEnum(v.type, SCENE_OBJECT_TYPES);
  const e = (key: string, fallback?: string) => c.expr(v[key], `${path}.${key}`, names, fallback);
  switch (type) {
    case 'body': {
      const shape = v.shape === 'rect' ? 'rect' : 'circle';
      const w = e('w', '6');
      const out: SceneObject = { type, shape, x: e('x'), y: e('y'), w, h: e('h', w), color: toColor(v.color, 'slate') };
      const label = cleanText(v.label, LIMITS.labelChars);
      if (label) out.label = label;
      return out;
    }
    case 'line': {
      const out: SceneObject = { type, x1: e('x1'), y1: e('y1'), x2: e('x2'), y2: e('y2'), color: toColor(v.color, 'gray') };
      if (v.width !== undefined) out.width = e('width', '0.4');
      if (v.arrow === true) out.arrow = true;
      return out;
    }
    case 'field':
      return {
        type,
        kind: toEnum(v.kind, FIELD_KINDS) ?? 'lines',
        source: pair(v.source, `${path}.source`, c, names, 2) as [string, string],
        strength: e('strength', '1'),
        color: toColor(v.color, 'cyan'),
      };
    case 'wave':
      return { type, amplitude: e('amplitude'), wavelength: e('wavelength'), speed: e('speed', '0'), y: e('y', '31.25'), color: toColor(v.color, 'cyan') };
    case 'particles': {
      const count = Math.round(Math.min(LIMITS.particles, Math.max(1, toNum(v.count) ?? 40)));
      return {
        type,
        count,
        speed: e('speed', '5'),
        spread: e('spread', '0.5'),
        color: toColor(v.color, 'white'),
        region: pair(v.region, `${path}.region`, c, names, 4) as [string, string, string, string],
      };
    }
    case 'liquid':
      return { type, level: e('level'), color: toColor(v.color, 'water'), x: e('x', '0'), w: e('w', '100') };
    case 'gauge': {
      let min = toNum(v.min) ?? 0;
      let max = toNum(v.max) ?? 1;
      if (min > max) [min, max] = [max, min];
      if (min === max) max = min + 1;
      return { type, value: e('value'), min, max, label: cleanText(v.label, LIMITS.labelChars), x: e('x', '85'), y: e('y', '12') };
    }
    case 'trail':
      return { type, x: e('x'), y: e('y'), color: toColor(v.color, 'amber') };
    default:
      c.err(`${path}.type`, `must be one of ${SCENE_OBJECT_TYPES.join(', ')}`);
      return null;
  }
}

function parseReadout(v: unknown, i: number, c: Ctx, names: ReadonlySet<string>): LabReadout | null {
  const path = `readouts[${i}]`;
  if (!isObj(v)) {
    c.err(path, 'must be an object');
    return null;
  }
  const out: LabReadout = { label: cleanText(v.label, LIMITS.labelChars) || 'Value', expr: c.expr(v.expr, `${path}.expr`, names) };
  const unit = cleanText(v.unit, LIMITS.unitChars);
  if (unit) out.unit = unit;
  const digits = toNum(v.digits);
  if (digits !== undefined) out.digits = Math.round(Math.min(6, Math.max(0, digits)));
  return out;
}

function parseFact(v: unknown): LabFact | null {
  const o: Obj = typeof v === 'string' ? { text: v } : isObj(v) ? v : {};
  const text = cleanText(o.text, LIMITS.factChars);
  if (!text) return null;
  const source = toHttpUrl(o.source);
  return source ? { text, source } : { text };
}

/**
 * The optional textbook section, cleaned quietly: without an id it is dropped, steps without text go, a step number
 * that is not a whole number from 0 becomes 0, a name that is not an identifier becomes "". Whether the names exist
 * in the lab and the steps cover the textbook is the generator's quality check, not validity.
 */
function parseTextbook(v: unknown): LabTextbook | undefined {
  if (!isObj(v)) return undefined;
  const id = cleanText(v.id, LIMITS.idChars);
  if (!id) return undefined;
  const name = (n: unknown) => (typeof n === 'string' && IDENT.test(n.trim()) && n.trim().length <= LIMITS.identChars ? n.trim() : '');
  const steps = list(v.steps, LIMITS.textbookSteps).flatMap((s) => {
    const o: Obj = isObj(s) ? s : {};
    const text = cleanText(o.text, LIMITS.factChars);
    const n = typeof o.step === 'number' && Number.isInteger(o.step) && o.step >= 0 ? o.step : 0;
    return text ? [{ text, step: n }] : [];
  });
  return { id, steps, independent: name(v.independent), dependent: name(v.dependent), adapted: cleanText(v.adapted, LIMITS.factChars) };
}

/**
 * The optional board section. Wrong shapes and unknown keys are dropped quietly (the player then uses its default
 * for that part); an expression that does not parse is an error like any other. Returns undefined when nothing is
 * left, so a lab without board feedback of its own stays without the key.
 */
function parseBoard(v: unknown, c: Ctx, names: ReadonlySet<string>, readouts: number): LabBoard | undefined {
  if (!isObj(v)) return undefined;
  const out: LabBoard = {};
  if (isObj(v.lights) && v.lights.level !== undefined) {
    const lights: NonNullable<LabBoard['lights']> = { level: c.expr(v.lights.level, 'board.lights.level', names) };
    if (v.lights.color !== undefined) lights.color = toColor(v.lights.color);
    out.lights = lights;
  }
  if (isObj(v.vessel) && v.vessel.level !== undefined) {
    const vessel: NonNullable<LabBoard['vessel']> = { level: c.expr(v.vessel.level, 'board.vessel.level', names) };
    if (v.vessel.color !== undefined) vessel.color = toColor(v.vessel.color, 'water');
    const label = cleanText(v.vessel.label, LIMITS.boardTextChars);
    if (label) vessel.label = label;
    out.vessel = vessel;
  }
  if (v.tone !== undefined) out.tone = c.expr(v.tone, 'board.tone', names);
  if (v.beepWhen !== undefined) out.beepWhen = c.expr(v.beepWhen, 'board.beepWhen', names);
  const sounds = parseSounds(v.sounds, c, names);
  if (sounds.length) out.sounds = sounds;
  if (isObj(v.screen)) {
    const screen: NonNullable<LabBoard['screen']> = {};
    const title = cleanText(v.screen.title, LIMITS.boardTitleChars);
    if (title) screen.title = title;
    const r = toNum(v.screen.readout);
    if (r !== undefined && readouts > 0) screen.readout = Math.round(Math.min(readouts - 1, Math.max(0, r)));
    if (Object.keys(screen).length) out.screen = screen;
  }
  return Object.keys(out).length ? out : undefined;
}

/**
 * The board's sound effects: an unknown effect, a `once` sound without its `when` (it would never play) and a `level`
 * sound without its `level` are dropped quietly, like any other wrong shape in the board section.
 */
function parseSounds(v: unknown, c: Ctx, names: ReadonlySet<string>): LabSound[] {
  if (!Array.isArray(v)) return [];
  const out: LabSound[] = [];
  for (const x of v.slice(0, LIMITS.boardSounds)) {
    if (!isObj(x) || typeof x.effect !== 'string' || !Object.prototype.hasOwnProperty.call(LAB_SOUNDS, x.effect)) continue;
    const effect = x.effect as LabSoundEffect;
    if (LAB_SOUNDS[effect] === 'once' ? x.when === undefined : x.level === undefined) continue;
    const path = `board.sounds[${out.length}]`;
    const s: LabSound = { effect };
    if (x.level !== undefined) s.level = c.expr(x.level, `${path}.level`, names);
    if (x.when !== undefined) s.when = c.expr(x.when, `${path}.when`, names);
    if (x.size !== undefined) s.size = c.expr(x.size, `${path}.size`, names);
    out.push(s);
  }
  return out;
}

/** Validate and sanitize an untrusted LabSpec. */
export function validateLabSpec(x: unknown): ValidationResult {
  return check(x, false);
}

/**
 * Best-effort clean LabSpec from an incomplete or partly invalid value, for live previews while a spec is still
 * being written. Items with problems are dropped instead of failing the whole spec, and missing parts get
 * neutral defaults. Returns null only when `x` is not an object. Use validateLabSpec for anything you keep.
 */
export function sanitizePartialLabSpec(x: unknown): LabSpec | null {
  const r = check(x, true);
  return r.ok ? r.spec : null;
}

function check(x: unknown, lenient: boolean): ValidationResult {
  if (!isObj(x)) return { ok: false, errors: ['spec: must be a JSON object'] };
  const c = new Ctx();
  /** Parse one list item; in lenient mode an item that raised errors is dropped. */
  const item = <T>(parse: () => T | null, undo?: (v: T) => void): T | null => {
    const before = c.errors.length;
    const v = parse();
    if (lenient && c.errors.length > before) {
      c.errors.length = before;
      if (v && undo) undo(v);
      return null;
    }
    return v;
  };
  if (x.version !== undefined && x.version !== 1 && x.version !== '1') c.err('version', 'must be 1');

  const title = cleanText(x.title, LIMITS.titleChars);
  if (!title) c.err('title', 'missing');
  const summary = cleanText(x.summary, LIMITS.summaryChars);
  if (!summary) c.err('summary', 'missing');
  const why = cleanText(x.why, LIMITS.whyChars, true);
  if (!why) c.err('why', 'missing');
  const rawId = typeof x.id === 'string' ? x.id : '';
  const id = slugify(/^[a-z0-9-]{1,48}$/.test(rawId) ? rawId : rawId || title);

  const input = parseInput(x.input, c);
  const taken = new Set<string>();
  const names = new Set<string>(BUILTIN_NAMES);

  const controls: LabControl[] = [];
  list(x.controls, LIMITS.controls).forEach((v, i) => {
    const ctl = item(() => parseControl(v, i, c, taken), (k) => taken.delete(k.id));
    if (ctl) {
      controls.push(ctl);
      names.add(ctl.id);
    }
  });

  const variables: LabVariable[] = [];
  list(x.variables, LIMITS.variables).forEach((v, i) => {
    const vr = item(
      () => parseVariable(v, i, c, taken, names),
      (k) => {
        taken.delete(k.id);
        names.delete(k.id);
      },
    );
    if (vr) variables.push(vr);
  });

  const sceneIn = isObj(x.scene) ? x.scene : {};
  if (!isObj(x.scene)) c.err('scene', 'missing');
  const objects: SceneObject[] = [];
  const objectIds = new Set<string>();
  list(sceneIn.objects, LIMITS.objects).forEach((v, i) => {
    const o = item(
      () => parseObject(v, i, c, names, objectIds),
      (k) => {
        if (k.id) objectIds.delete(k.id);
      },
    );
    if (o) objects.push(o);
  });
  const backdrop = toEnum(sceneIn.backdrop, BACKDROPS);
  if (objects.length === 0) c.err('scene.objects', 'add at least one object');

  const readouts: LabReadout[] = [];
  list(x.readouts, LIMITS.readouts).forEach((v, i) => {
    const r = item(() => parseReadout(v, i, c, names));
    if (r) readouts.push(r);
  });

  const facts = list(x.facts, LIMITS.facts)
    .map(parseFact)
    .filter((f): f is LabFact => f !== null);

  const board = item(() => parseBoard(x.board, c, names, readouts.length) ?? null) ?? undefined;
  const textbook = parseTextbook(x.textbook);

  if (c.errors.length && !lenient) return { ok: false, errors: c.errors.slice(0, 40) };
  return {
    ok: true,
    spec: {
      version: 1,
      id,
      title,
      summary,
      topic: toEnum(x.topic, TOPICS) ?? 'other',
      input,
      controls,
      variables,
      scene: { background: toEnum(sceneIn.background, BACKGROUNDS) ?? 'lab', ...(backdrop ? { backdrop } : {}), objects },
      readouts,
      why,
      facts,
      ...(board ? { board } : {}),
      ...(textbook ? { textbook } : {}),
    },
  };
}

/** Every name an expression in `spec` may read: input, t, control ids and variable ids. */
export function labScopeNames(spec: Pick<LabSpec, 'controls' | 'variables'>): string[] {
  return [...BUILTIN_NAMES, ...spec.controls.map((c) => c.id), ...spec.variables.map((v) => v.id)];
}
