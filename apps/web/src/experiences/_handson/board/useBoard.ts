// Board feedback for any experience: the light grid, the motor's buzz, the speaker, the small screen and the button
// lights of the labbase board (firmware/labbase). An experience says what the board should show this frame; the
// writer the lab bench uses sends only what changed, through the bridge or Web Serial.
import { useCallback, useEffect, useRef } from 'react';
import { acquireKit, kitLinkState, sendFx, subscribeKitLink } from '../../../props/kitLink';
import type { BoardSound } from '@together/protocol';
import type { LabOut, LabWireValue, RGB } from '../engine/lab';
import { FrameWriter, quietFrame, screenTokens } from '../host/frame';

export type { LabWireValue, RGB };

export interface BoardScreen {
  /** First line, up to 20 characters. */
  title: string;
  /** The big reading, up to 10 characters. */
  big: string;
  /** Last line, up to 20 characters. */
  note?: string;
  /** Colour of the vessel bar on the left. */
  color?: RGB;
  /** How full the vessel bar is, 0..1. */
  level?: number;
}

export interface BoardFeedback {
  /** The 3x3 light grid: one colour for all nine, or nine colours row by row (top left first). */
  lights?: RGB | RGB[];
  /** Motor buzz felt in the hand, 0..1 (needs the off-centre weight on the motor). */
  buzz?: number;
  /** A sustained tone on the speaker, Hz, with its loudness 0..1. */
  tone?: { f: number; vol?: number } | null;
  /** One short beep this frame. */
  beep?: { f: number; ms: number };
  /** Geiger-like clicks this frame (any count > 0 clicks once). */
  clicks?: number;
  /** Rumble: low noise, 0..1 (the hiss sound at its biggest size). */
  noise?: number;
  /**
   * Sound effects (names and kinds: @together/protocol BOARD_SOUNDS), level and size 0..1 (defaults 1 and 0.5). One
   * that plays once (drip, thud...) plays each frame it is listed; one at a level (pour, flame...) sounds while listed.
   */
  sounds?: { effect: BoardSound; level?: number; size?: number }[];
  /** The light ring of the knob. */
  ring?: RGB | null;
  /** The lights of button 1 and button 2. */
  buttons?: [RGB | null, RGB | null];
  /** The small screen; null leaves it blank. */
  screen?: BoardScreen | null;
  /**
   * A picture the board draws itself instead of the text (the text stays as the fallback). Kind 'V' mode 'r' is a
   * beaker in the hand that the board tips by its own motion sensor, pouring a stream into a big beaker when its
   * surface passes the lip (fields: ha beaker width/height, hl liquid level 0..1 of the beaker, hc liquid colour,
   * hm form 'liquid'|'powder'|'lumps', sg stream allowed, bc/bl big beaker colour and level 0..1; see
   * engine/engine.js `reagents` and engine/boardscreen.js). Lines: up to two short texts, kind 'u' or 's'.
   */
  picture?: { kind: string; fields: Record<string, LabWireValue>; lines?: { kind: string; text: string }[] } | null;
}

export interface Board {
  /** A board link is open (bridge or USB): what `show` sends reaches a board. */
  linked: () => boolean;
  /** What the board shows now. Call it every animation frame while running; unchanged parts are not resent. */
  show: (fb: BoardFeedback) => void;
  /** Everything off (pause, end). */
  off: () => void;
}

const OFF: RGB = [0, 0, 0];

/** The engine-shaped frame for some feedback: what the bench's writer takes. */
export function frameOf(fb: BoardFeedback): LabOut {
  const O = quietFrame();
  if (fb.lights) {
    const many = Array.isArray(fb.lights[0]);
    O.px = Array.from({ length: 9 }, (_, i) => (many ? ((fb.lights as RGB[])[i] ?? OFF) : (fb.lights as RGB)));
  }
  O.vib = Math.max(0, Math.min(1, fb.buzz ?? 0));
  O.tone = fb.tone ? { f: fb.tone.f, vol: fb.tone.vol ?? 1 } : null;
  O.beeps = fb.beep ? [fb.beep] : [];
  O.clicks = fb.clicks ?? 0;
  O.noise = fb.noise ?? 0;
  O.sfx = (fb.sounds ?? []).map((x) => ({ name: x.effect, level: x.level ?? 1, size: x.size ?? 0.5 }));
  O.ring = fb.ring ?? null;
  O.btn = [fb.buttons?.[0] ?? null, fb.buttons?.[1] ?? null, null];
  O.lcd = fb.screen
    ? { title: fb.screen.title, big: fb.screen.big, note: fb.screen.note ?? '', color: fb.screen.color ?? OFF, level: fb.screen.level ?? 0 }
    : null;
  O.pic = fb.picture ? { kind: fb.picture.kind, fields: fb.picture.fields, lines: fb.picture.lines ?? [] } : null;
  return O;
}

const linkedNow = () => {
  const s = kitLinkState();
  return s.bridgeOpen || s.serialOpen;
};

export function useBoard(): Board {
  const writer = useRef(new FrameWriter());

  useEffect(() => {
    const release = acquireKit();
    // A link that opens anew reaches a board that may have restarted: send everything again.
    let was = linkedNow();
    const off = subscribeKitLink(() => {
      const now = linkedNow();
      if (now && !was) writer.current.forget();
      was = now;
    });
    return () => {
      off();
      if (linkedNow()) send(writer.current, quietFrame());
      release();
    };
  }, []);

  const show = useCallback((fb: BoardFeedback) => {
    if (linkedNow()) send(writer.current, frameOf(fb));
  }, []);
  const off = useCallback(() => {
    if (linkedNow()) send(writer.current, quietFrame());
  }, []);
  return { linked: linkedNow, show, off };
}

function send(w: FrameWriter, O: LabOut) {
  const line = w.build(O, performance.now() / 1000, screenTokens(O), false, () => {});
  if (line) sendFx(line);
}
