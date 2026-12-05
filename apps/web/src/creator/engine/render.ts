// Draws a lab scene. A cached stage (wall, bench or floor, grain), materials lit by one key light with soft
// shadows, and objects that ease in as a lab is built. Static parts live in offscreen canvases; the per-frame
// path reuses its buffers.
import { SCENE_H, SCENE_W } from '@together/labspec';
import type { CompiledObject, LabModel } from './model';
import { hasFloor, isDarkStage, paintStage, resolveBackdrop, type Stage } from './paint/backdrop';
import { easeOut } from './paint/color';
import {
  anchorOf,
  drawBody,
  drawField,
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
  type Look,
  type ObjState,
} from './paint/objects';

export { isDarkStage };
export type { Look };

type Scope = Record<string, number>;
type Ctx = CanvasRenderingContext2D;

/** Seconds an object takes to animate in when `animateNew` is on. */
export const APPEAR_SECONDS = 0.42;
/** Seconds of the plain fade-in otherwise. */
const FADE_SECONDS = 0.6;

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
  private bgCache: { key: string; canvas: HTMLCanvasElement } | null = null;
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
  };

  /** Forget motion state (a different lab). */
  reset() {
    this.states.clear();
    this.field.reset();
    this.model = null;
  }

  /** On a new model (a refined or still-arriving spec), rebuild keys and drop state of objects that left. */
  private sync(model: LabModel) {
    if (model === this.model) return;
    this.model = model;
    this.keys = objectKeys(model.objects);
    this.sources = model.objects.filter((o) => o.obj.type === 'field' && (o.obj as { kind?: string }).kind === 'lines');
    this.liquids = [];
    model.objects.forEach((o, i) => {
      if (o.obj.type === 'liquid' && this.liquids.length < 40) this.liquids.push(i);
    });
    const live = new Set(this.keys);
    for (const k of this.states.keys()) if (!live.has(k)) this.states.delete(k);
  }

  draw(ctx: Ctx, w: number, h: number, dt: number, time: number, model: LabModel, scope: Scope, look: Look, dpr = 1) {
    this.sync(model);
    const bg = model.spec.scene.background;
    const backdrop = resolveBackdrop(bg, model.spec.scene.backdrop);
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

    // The stage, cached per size and theme.
    const key = `${w}x${h}@${dpr}|${bg}|${backdrop}|${look.dark}|${look.lite ? 1 : 0}`;
    if (typeof document !== 'undefined' && (!this.bgCache || this.bgCache.key !== key)) {
      const c = this.bgCache?.canvas ?? document.createElement('canvas');
      c.width = Math.max(1, Math.round(w * dpr));
      c.height = Math.max(1, Math.round(h * dpr));
      const bctx = c.getContext('2d');
      if (bctx) {
        bctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        paintStage(bctx, st, bg, backdrop, look.dark, !!look.lite);
      }
      this.bgCache = { key, canvas: c };
    }
    if (this.bgCache) ctx.drawImage(this.bgCache.canvas, 0, 0, w, h);
    else paintStage(ctx, st, bg, backdrop, look.dark, !!look.lite);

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
    for (const i of this.liquids) {
      const co = model.objects[i];
      if (co) liquidExtent(co, scope, e.liq, e.liqN++ * 3);
    }

    const objs = model.objects;
    for (let i = 0; i < objs.length; i++) {
      const co = objs[i]!;
      const k = this.keys[i] ?? `${i}`;
      let s = this.states.get(k);
      if (!s) {
        s = { born: time };
        this.states.set(k, s);
      }
      const age = time - s.born;
      const grow = easeOut(age / 0.7);
      if (look.animateNew && age < APPEAR_SECONDS && this.drawAnimated(e, co, s, age / APPEAR_SECONDS, grow)) continue;
      ctx.save();
      ctx.globalAlpha = look.animateNew ? 1 : easeOut(age / FADE_SECONDS);
      this.drawObject(e, co, s, grow);
      ctx.restore();
    }
    // Front glass of every container, over whatever stands inside it.
    for (const i of this.liquids) {
      const co = objs[i];
      const s = co && this.states.get(this.keys[i] ?? `${i}`);
      if (!co || !s) continue;
      const age = time - s.born;
      ctx.save();
      ctx.globalAlpha = easeOut(age / (look.animateNew ? APPEAR_SECONDS : FADE_SECONDS));
      try {
        drawLiquidFront(e, co, s);
      } catch {
        /* never stop the scene */
      }
      ctx.restore();
    }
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
   * Draw a newly arrived object into a scratch layer, give it a light sweep, then composite it scaled up from
   * 90 %, fading in and going from blurred to sharp. Returns false when there is no canvas to do this with.
   */
  private drawAnimated(e: Env, co: CompiledObject, s: ObjState, k: number, grow: number): boolean {
    if (typeof document === 'undefined') return false;
    const { w, h, dpr, ctx } = e;
    const cw = Math.max(1, Math.round(w * dpr));
    const ch = Math.max(1, Math.round(h * dpr));
    if (!this.scratch) {
      this.scratch = document.createElement('canvas');
      this.scratchCtx = this.scratch.getContext('2d');
    }
    const sc = this.scratch;
    const sx = this.scratchCtx;
    if (!sx) return false;
    if (sc.width !== cw || sc.height !== ch) {
      sc.width = cw;
      sc.height = ch;
    }
    sx.setTransform(1, 0, 0, 1, 0, 0);
    sx.globalAlpha = 1;
    sx.globalCompositeOperation = 'source-over';
    sx.clearRect(0, 0, cw, ch);
    sx.setTransform(dpr, 0, 0, dpr, 0, 0);
    e.ctx = sx;
    sx.save();
    this.drawObject(e, co, s, grow);
    sx.restore();
    e.ctx = ctx;

    anchorOf(co, e.scope, this.anchor);
    const ax = e.ox + this.anchor.x * e.u;
    const ay = e.oy + this.anchor.y * e.u;
    const ke = easeOut(k);
    // A soft band of light passes over the new object (only over its own pixels).
    const span = 16 * e.u;
    const bx = ax + (-1 + 2.2 * k) * span;
    const band = sx.createLinearGradient(bx - span * 0.45, ay - span * 0.3, bx + span * 0.45, ay + span * 0.3);
    band.addColorStop(0, 'rgba(255,255,255,0)');
    band.addColorStop(0.5, `rgba(255,255,255,${0.7 * (1 - k * 0.6)})`);
    band.addColorStop(1, 'rgba(255,255,255,0)');
    sx.globalCompositeOperation = 'source-atop';
    sx.fillStyle = band;
    sx.fillRect(0, 0, w, h);
    sx.globalCompositeOperation = 'source-over';

    ctx.save();
    ctx.globalAlpha = ke;
    const blur = (1 - ke) * 7;
    if (blur > 0.3 && typeof (ctx as { filter?: unknown }).filter === 'string') ctx.filter = `blur(${blur.toFixed(2)}px)`;
    const scale = 0.9 + 0.1 * ke;
    ctx.translate(ax, ay);
    ctx.scale(scale, scale);
    ctx.translate(-ax, -ay);
    ctx.drawImage(sc, 0, 0, w, h);
    ctx.restore();
    return true;
  }
}
