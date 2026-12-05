// A lab's feedback on the kit's board: the 3x3 lights, the speaker and the small screen, computed each frame from
// the lab's scope. A lab may say what to show in its `board` section; every part it leaves out comes from the lab
// itself (the input's place in its range fills the lights, the title and first readout go on the screen).
import { colorHex, LAB_SOUNDS, LIMITS, type LabBoard, type LabSoundEffect } from '../spec';
import type { BoardFeedback, RGB } from '../../experiences/_handson/board/useBoard';
import { formatValue, safeExpr, type LabModel } from './model';

type Scope = Record<string, number>;

/** The board screen's line lengths (firmware/labbase "d" token: title 20, big 10, note 20). */
const SCREEN = { title: LIMITS.boardTitleChars, big: 10, note: 20 } as const;
/** Human hearing (about 20 Hz to 20 kHz): a tone outside it is silent. */
const AUDIBLE_HZ: [number, number] = [20, 20000];
/** Ordinary settings: how loud a lab's tone plays, and the beep of beepWhen. */
const TONE_VOL = 0.5;
const BEEP = { f: 880, ms: 80 } as const;
/** Width over height of the beaker the board draws (the Hands-on Lab's hand beaker, engine.js HAND: 50 by 70). */
const BEAKER_ASPECT = 50 / 70;
/** A sound's loudness and size when the lab leaves them out (LabSound: full loudness, middle size). */
const SOUND_LEVEL = 1;
const SOUND_SIZE = 0.5;
/** Used only when the scene has no coloured object at all. */
const FALLBACK_COLOR = 'cyan';

const clamp01 = (v: number) => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0);

export function rgbOf(color: string): RGB {
  let h = colorHex(color).slice(1);
  if (h.length === 3) h = h.replace(/./g, (c) => c + c);
  const n = parseInt(h, 16);
  return Number.isFinite(n) ? [(n >> 16) & 255, (n >> 8) & 255, n & 255] : [0, 0, 0];
}

/**
 * The nine lights as a bar graph: `level` 0..1 lights that share of them, bottom row first, left to right; the
 * light at the edge of the fill glows in proportion. Returned row by row from the top left, as useBoard takes them.
 */
export function fillLights(level: number, rgb: RGB): RGB[] {
  const lit = clamp01(level) * 9;
  const out: RGB[] = Array.from({ length: 9 }, () => [0, 0, 0] as RGB);
  for (let k = 0; k < 9; k++) {
    const row = 2 - Math.floor(k / 3);
    const a = Math.min(1, Math.max(0, lit - k));
    out[row * 3 + (k % 3)] = [Math.round(rgb[0] * a), Math.round(rgb[1] * a), Math.round(rgb[2] * a)];
  }
  return out;
}

/** The colour of the first scene object that has one: the lab's own main colour. */
function firstColor(model: LabModel): string {
  for (const o of model.spec.scene.objects) if ('color' in o && typeof o.color === 'string') return o.color;
  return FALLBACK_COLOR;
}

const cut = (s: string, n: number) => (s.length > n ? s.slice(0, n) : s);

export interface ResolvedBoard {
  /** Light level expression (or the default), the light colour, tone and beep expressions, title and readout index. */
  level: (s: Scope) => number;
  color: string;
  tone: ((s: Scope) => number) | null;
  beepWhen: ((s: Scope) => number) | null;
  title: string;
  readout: number;
  /** The beaker picture, or null for the screen's text. */
  vessel: { level: (s: Scope) => number; color: string; label: string } | null;
  /** The sound effects: `once` plays when `when` turns true, a level sound while `when` (if any) is true. */
  sounds: { effect: LabSoundEffect; once: boolean; level: (s: Scope) => number; size: (s: Scope) => number; when: ((s: Scope) => number) | null }[];
}

/** The lab's board section with every missing part filled from the lab itself. */
export function resolveBoard(model: LabModel): ResolvedBoard {
  const spec = model.spec;
  const b: LabBoard = spec.board ?? {};
  const names = new Set<string>(['input', 't', ...spec.controls.map((c) => c.id), ...spec.variables.map((v) => v.id)]);
  const { min, max } = spec.input;
  const span = max - min || 1;
  const readout = Math.round(b.screen?.readout ?? 0);
  return {
    level: b.lights ? safeExpr(b.lights.level, 0, names) : (s) => ((s.input ?? min) - min) / span,
    color: b.lights?.color ?? firstColor(model),
    tone: b.tone !== undefined ? safeExpr(b.tone, 0, names) : null,
    beepWhen: b.beepWhen !== undefined ? safeExpr(b.beepWhen, 0, names) : null,
    title: cut(b.screen?.title || spec.title, SCREEN.title),
    readout: readout >= 0 && readout < model.readouts.length ? readout : 0,
    vessel: b.vessel
      ? { level: safeExpr(b.vessel.level, 0, names), color: b.vessel.color ?? 'water', label: cut(b.vessel.label || b.screen?.title || spec.title, LIMITS.boardTextChars) }
      : null,
    sounds: (b.sounds ?? []).map((x) => ({
      effect: x.effect,
      once: LAB_SOUNDS[x.effect] === 'once',
      level: safeExpr(x.level, SOUND_LEVEL, names),
      size: safeExpr(x.size, SOUND_SIZE, names),
      when: x.when !== undefined ? safeExpr(x.when, 0, names) : null,
    })),
  };
}

/**
 * The board feedback of one lab, frame by frame. The returned function keeps one piece of state: whether beepWhen,
 * and each `once` sound's `when`, was true on the previous frame, so a beep or the sound plays once each time it turns
 * true (not on the first frame, not while it stays true).
 */
export function labBoardFeedback(model: LabModel): (scope: Scope) => BoardFeedback {
  const r = resolveBoard(model);
  const rgb = rgbOf(r.color);
  let was: boolean | undefined;
  const soundWas: (boolean | undefined)[] = [];
  return (scope) => {
    const level = clamp01(r.level(scope));
    const fb: BoardFeedback = { lights: fillLights(level, rgb) };
    const f = r.tone ? r.tone(scope) : 0;
    fb.tone = f >= AUDIBLE_HZ[0] && f <= AUDIBLE_HZ[1] ? { f, vol: TONE_VOL } : null;
    if (r.beepWhen) {
      const now = r.beepWhen(scope) !== 0;
      if (now && was === false) fb.beep = { ...BEEP };
      was = now;
    }
    const sounds: NonNullable<BoardFeedback['sounds']> = [];
    r.sounds.forEach((x, i) => {
      const on = x.when ? x.when(scope) !== 0 : true;
      const play = x.once ? on && soundWas[i] === false : on;
      soundWas[i] = on;
      const level = clamp01(x.level(scope));
      if (play && level > 0) sounds.push({ effect: x.effect, level, size: clamp01(x.size(scope)) });
    });
    if (sounds.length) fb.sounds = sounds;
    const lines = readoutLines(model.readouts[r.readout], scope);
    fb.screen = { title: r.title, ...lines, color: rgb, level };
    if (r.vessel) fb.picture = vesselPicture(r.vessel, scope, lines);
    return fb;
  };
}

/** The big line (the value, with its unit when both fit) and the note (the readout's label, and the unit if not above). */
function readoutLines(ro: LabModel['readouts'][number] | undefined, scope: Scope): { big: string; note: string } {
  if (!ro) return { big: '', note: '' };
  const v = formatValue(ro.f(scope), ro.digits);
  const withUnit = ro.unit ? `${v} ${ro.unit}` : v;
  if (withUnit.length <= SCREEN.big) return { big: withUnit, note: cut(ro.label, SCREEN.note) };
  return { big: cut(v, SCREEN.big), note: cut(ro.unit ? `${ro.label} (${ro.unit})` : ro.label, SCREEN.note) };
}

/**
 * The beaker picture: the board draws it filled to the vessel's level and tips it by its own motion sensor. It does
 * not pour (sg off): the lab, not the board, decides how much liquid there is. Its two text lines carry the label
 * and the live reading, since the picture replaces the screen's text.
 */
export function vesselPicture(v: NonNullable<ResolvedBoard['vessel']>, scope: Scope, reading: { big: string; note: string }): NonNullable<BoardFeedback['picture']> {
  const rgb = rgbOf(v.color);
  const text = [reading.note, reading.big].filter(Boolean).join(' ');
  return {
    kind: 'V',
    fields: { m: 'r', ha: BEAKER_ASPECT, hl: clamp01(v.level(scope)), hc: rgb, hm: 'liquid', sg: false, bc: rgb, bl: 0 },
    lines: [
      { kind: 'u', text: v.label },
      ...(text ? [{ kind: 'c', text: cut(text, LIMITS.boardTextChars) }] : []),
    ],
  };
}
