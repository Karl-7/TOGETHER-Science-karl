// Draws a lab scene. A cached stage (wall, bench or floor, grain), materials lit by one key light with soft
// shadows, and objects that ease in as a lab is built. Static parts live in offscreen canvases; the per-frame
// path reuses its buffers.
import { SCENE_H, SCENE_W } from '@together/labspec';
import type { CompiledObject, LabModel } from './model';
import { blueprintBackdrop, blueprintBackground, hasFloor, isDarkStage, paintStage, type Stage } from './paint/backdrop';
import { easeOut } from './paint/color';
import { LabelBoard } from './labels';
import {
  anchorOf,
  drawBody,
  drawField,
  drawLabels,
  drawGauge,
  drawLine,
  drawLiquid,
  drawLiquidFront,
  drawParticles,
  drawTrail,
  drawWave,
  FieldCache,
  liquidExtent,
  type Env,
  type LabelReq,
  type Look,
  type ObjState,
} from './paint/objects';

export { isDarkStage };
export type { Look };

type Scope = Record<string, number>;
type Ctx = CanvasRenderingContext2D;

/** Seconds an object takes to animate in when `animateNew` is on. */
export const APPEAR_SECONDS = 0.3;
/** Delay between objects that arrive together, so a lab builds up in order; capped for long labs. */
const STAGGER = 0.05;
const STAGGER_MAX = 0.6;
/** Seconds of the plain fade-in otherwise, and with reduced motion. */
const FADE_SECONDS = 0.6;
const REDUCED_SECONDS = 0.15;
/** Seconds an object's state outlives its absence (a partial spec can drop its last object for a moment). */
const GRACE = 3;
/** At most this many objects per frame get the glint (it needs an offscreen pass); the rest scale and fade. */
const GLINTS_PER_FRAME = 3;

const easeOutQuart = (k: number) => {
  const q = 1 - (k < 0 ? 0 : k > 1 ? 1 : k);
  return 1 - q * q * q * q;
};

/** A stable key per object: its id when it has one, else its type and position among objects of that type. */
export function objectKeys(objects: readonly CompiledObject[]): string[] {
  const seen: Record<string, number> = {};
  return objects.map((co) => {
    const id = (co.obj as { id?: string }).id;
    if (id) return `#${id}`;
    const n = (seen[co.obj.type] = (seen[co.obj.type] ?? -1) + 1);
    return `${co.obj.type}:${n}`;
  });
}

export class LabRenderer {
  private states = new Map<string, ObjState>();
  private bgCache: HTMLCanvasElement | null = null;
  private bgW = -1;
  private bgH = -1;
  private bgDpr = -1;
  private bgBg = '';
  private bgBackdrop = '';
  private bgDark = false;
  private bgLite = false;
  private glints = 0;
  private band: HTMLCanvasElement | null = null;
  private field = new FieldCache();
  private model: LabModel | null = null;
  private keys: string[] = [];
  private sources: CompiledObject[] = [];
  private liquids: number[] = [];
  private scratch: HTMLCanvasElement | null = null;
  private scratchCtx: Ctx | null = null;
  private anchor = { x: 0, y: 0 };
  private stage: Stage = { w: 0, h: 0, u: 1, ox: 0, oy: 0 };
  private env: Env = {
    ctx: null as unknown as Ctx,
    u: 1,
    ox: 0,
    oy: 0,
    w: 0,
    h: 0,
    dt: 0,
    time: 0,
    dark: false,
    look: { dark: false, font: 'system-ui, sans-serif' },
    scope: {},
    dpr: 1,
    floor: false,
    liq: new Float32Array(3 * 40),
    liqN: 0,
    restYs: new Float32Array(16),
    restN: 0,
    labels: new LabelBoard(),
    labelQ: [] as LabelReq[],
    labelN: 0,
    alpha: 1,
  };

  /** Forget motion state (a different lab). */
  reset() {
    this.states.clear();
    this.field.reset();
    this.model = null;
  }

  /** On a new model (a refined or still-arriving spec), rebuild keys and drop state of objects that left. */
  private sync(model: LabModel, time: number) {
    if (model === this.model) return;
    this.model = model;
    this.keys = objectKeys(model.objects);
    this.sources = model.objects.filter((o) => o.obj.type === 'field' && (o.obj as { kind?: string }).kind === 'lines');
    this.liquids = [];
    model.objects.forEach((o, i) => {
      if (o.obj.type === 'liquid' && this.liquids.length < 40) this.liquids.push(i);
    });
    // Objects that left a while ago lose their state; one missing for a moment (a spec still streaming in) keeps
    // it, so it does not animate in again when it comes back.
    const live = new Set(this.keys);
    for (const [k, st] of this.states) if (!live.has(k) && (st.seen ?? st.born) < time - GRACE) this.states.delete(k);
  }

  draw(ctx: Ctx, w: number, h: number, dt: number, time: number, model: LabModel, scope: Scope, look: Look, dpr = 1) {
    this.sync(model, time);
    const bg = blueprintBackground(model.spec.scene.background);
    const backdrop = blueprintBackdrop(bg, model.spec.scene.backdrop);
    const dark = isDarkStage(bg, look.dark);
    const u = Math.min(w / SCENE_W, h / SCENE_H);
    const ox = (w - SCENE_W * u) / 2;
    // A tall canvas (a phone) keeps more wall above the scene than bench below it.
    const oy = (h - SCENE_H * u) * 0.62;
    const st = this.stage;
    st.w = w;
    st.h = h;
    st.u = u;
    st.ox = ox;
    st.oy = oy;

    // The stage, cached per size and theme (compared field by field: no key string per frame).
    const lite = !!look.lite;
    if (
      typeof document !== 'undefined' &&
      (!this.bgCache || this.bgW !== w || this.bgH !== h || this.bgDpr !== dpr || this.bgBg !== bg || this.bgBackdrop !== backdrop || this.bgDark !== look.dark || this.bgLite !== lite)
    ) {
      const c = this.bgCache ?? document.createElement('canvas');
      c.width = Math.max(1, Math.round(w * dpr));
      c.height = Math.max(1, Math.round(h * dpr));
      const bctx = c.getContext('2d');
      if (bctx) {
        bctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        paintStage(bctx, st, bg, backdrop, look.dark, lite);
      }
      this.bgCache = c;
      this.bgW = w;
      this.bgH = h;
      this.bgDpr = dpr;
      this.bgBg = bg;
      this.bgBackdrop = backdrop;
      this.bgDark = look.dark;
      this.bgLite = lite;
    }
    if (this.bgCache) ctx.drawImage(this.bgCache, 0, 0, w, h);
    else paintStage(ctx, st, bg, backdrop, look.dark, lite);

    const e = this.env;
    e.ctx = ctx;
    e.u = u;
    e.ox = ox;
    e.oy = oy;
    e.w = w;
    e.h = h;
    e.dt = dt;
    e.time = time;
    e.dark = dark;
    e.look = look;
    e.scope = scope;
    e.dpr = dpr;
    e.floor = hasFloor(backdrop);
    e.restN = 0;
    e.liqN = 0;
    e.labelN = 0;
    e.labels.begin(ox + 4, Math.max(0, oy - 8 * u) + 4, ox + SCENE_W * u - 4, Math.min(h, oy + SCENE_H * u) - 4);
    const liq = this.liquids;
    for (let j = 0; j < liq.length; j++) {
      const co = model.objects[liq[j]!];
      if (co) liquidExtent(co, scope, e.liq, e.liqN++ * 3);
    }

    const animate = !!look.animateNew && !look.reduced;
    const fade = look.reduced ? REDUCED_SECONDS : FADE_SECONDS;
    this.glints = 0;
    let fresh = 0;
    const objs = model.objects;
    for (let i = 0; i < objs.length; i++) {
      const co = objs[i]!;
      const k = this.keys[i] ?? `${i}`;
      let s = this.states.get(k);
      if (!s) {
        // Objects that arrive together come in one after another, in spec order.
        s = { born: time + (animate ? Math.min(fresh * STAGGER, STAGGER_MAX) : 0) };
        fresh++;
        this.states.set(k, s);
      }
      s.seen = time;
      const age = time - s.born;
      if (age < 0) continue;
      const grow = easeOut(age / 0.7);
      if (animate && age < APPEAR_SECONDS && this.drawAnimated(e, co, s, age / APPEAR_SECONDS, grow)) continue;
      ctx.save();
      e.alpha = animate ? 1 : easeOut(age / fade);
      ctx.globalAlpha = e.alpha;
      this.drawObject(e, co, s, grow);
      ctx.restore();
    }
    // Front glass of every container, over whatever stands inside it.
    for (let j = 0; j < liq.length; j++) {
      const i = liq[j]!;
      const co = objs[i];
      const s = co && this.states.get(this.keys[i] ?? `${i}`);
      if (!co || !s) continue;
      const age = time - s.born;
      if (age < 0) continue;
      ctx.save();
      ctx.globalAlpha = animate ? easeOutQuart(age / APPEAR_SECONDS) : easeOut(age / fade);
      try {
        drawLiquidFront(e, co, s);
      } catch {
        /* never stop the scene */
      }
      ctx.restore();
    }
    // Body labels last, placed clear of everything drawn above.
    e.alpha = 1;
    drawLabels(e);
  }

  private drawObject(e: Env, co: CompiledObject, s: ObjState, grow: number) {
    try {
      switch (co.obj.type) {
        case 'body': drawBody(e, co, s); break;
        case 'line': drawLine(e, co); break;
        case 'field': drawField(e, co, s, this.field, this.sources); break;
        case 'wave': drawWave(e, co, s, grow); break;
        case 'particles': drawParticles(e, co, s); break;
        case 'liquid': drawLiquid(e, co, s); break;
        case 'gauge': drawGauge(e, co, s, grow); break;
        case 'trail': drawTrail(e, co, s); break;
      }
    } catch {
      /* a broken object never stops the rest of the scene */
    }
  }

  /**
   * A newly arrived object scales up from 92 % and fades in with an ease-out, and a soft glint passes over its own
   * pixels (drawn in a scratch layer). Past the per-frame glint budget, objects only scale and fade, drawn directly.
   */
  private drawAnimated(e: Env, co: CompiledObject, s: ObjState, k: number, grow: number): boolean {
    const { ctx } = e;
    const ke = easeOutQuart(k);
    const alpha = easeOutQuart(Math.min(1, k * 1.4));
    const scale = 0.92 + 0.08 * ke;
    anchorOf(co, e.scope, this.anchor);
    const ax = e.ox + this.anchor.x * e.u;
    const ay = e.oy + this.anchor.y * e.u;
    e.alpha = alpha;
    const sx = this.glints < GLINTS_PER_FRAME ? this.scratchFor(e) : null;
    if (!sx || !this.scratch) {
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(ax, ay);
      ctx.scale(scale, scale);
      ctx.translate(-ax, -ay);
      this.drawObject(e, co, s, grow);
      ctx.restore();
      return true;
    }
    this.glints++;
    const { w, h } = e;
    e.ctx = sx;
    sx.save();
    this.drawObject(e, co, s, grow);
    sx.restore();
    e.ctx = ctx;

    // The glint: a soft diagonal band of light crossing the object once, brightest early, kept to its pixels.
    const band = this.band;
    if (band) {
      const span = 18 * e.u;
      const bx = ax + (-1.2 + 2.4 * ke) * span;
      sx.save();
      sx.globalCompositeOperation = 'source-atop';
      sx.globalAlpha = 0.55 * (1 - k);
      sx.translate(bx, ay);
      sx.rotate(0.38);
      sx.drawImage(band, -span * 0.4, -h, span * 0.8, h * 2);
      sx.restore();
    }

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(ax, ay);
    ctx.scale(scale, scale);
    ctx.translate(-ax, -ay);
    ctx.drawImage(this.scratch, 0, 0, w, h);
    ctx.restore();
    return true;
  }

  /** The cleared scratch layer at stage size (created once), or null without a DOM. */
  private scratchFor(e: Env): Ctx | null {
    if (typeof document === 'undefined') return null;
    const cw = Math.max(1, Math.round(e.w * e.dpr));
    const ch = Math.max(1, Math.round(e.h * e.dpr));
    if (!this.scratch) {
      this.scratch = document.createElement('canvas');
      this.scratchCtx = this.scratch.getContext('2d');
      // The glint's light band, painted once.
      const b = document.createElement('canvas');
      b.width = 64;
      b.height = 1;
      const bx = b.getContext('2d');
      if (bx) {
        const g = bx.createLinearGradient(0, 0, 64, 0);
        g.addColorStop(0, 'rgba(255,255,255,0)');
        g.addColorStop(0.5, 'rgba(255,255,255,1)');
        g.addColorStop(1, 'rgba(255,255,255,0)');
        bx.fillStyle = g;
        bx.fillRect(0, 0, 64, 1);
        this.band = b;
      }
    }
    const sc = this.scratch;
    const sx = this.scratchCtx;
    if (!sx) return null;
    if (sc.width !== cw || sc.height !== ch) {
      sc.width = cw;
      sc.height = ch;
    }
    sx.setTransform(1, 0, 0, 1, 0, 0);
    sx.globalAlpha = 1;
    sx.globalCompositeOperation = 'source-over';
    sx.clearRect(0, 0, cw, ch);
    sx.setTransform(e.dpr, 0, 0, e.dpr, 0, 0);
    return sx;
  }
}
