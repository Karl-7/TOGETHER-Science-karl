// The living state of the pot: soil, plant health, can, droplets, bubbles and water flowing up the roots.
import { approach } from '../../sims/kit/draw';
import { clamp } from '../_air/util';
import type { PlantLayout } from './layout';
import {
  DRY,
  HAPPY_SECONDS,
  SOGGY,
  drinkRate,
  droopOf,
  isBloomed,
  meanMoisture,
  newSoil,
  pourFromRise,
  pourOf,
  stageOf,
  stepGrowth,
  stepSoil,
  yellowOf,
} from './model';
import { spoutTip, type Bubble, type CanState, type Drop, type FlowDot, type PlantScene, type SoilDrop } from './scene';

export interface SimInput {
  dt: number;
  L: PlantLayout;
  /** A real soil sensor is driving the pot: its moisture (0..1). Otherwise null (touch). */
  sensor: number | null;
  /** Where the child is dragging the can (stage px), or null. */
  drag: { x: number; y: number } | null;
  /** Keyboard pour (no pointer). */
  keyPour: boolean;
  /** Leaves currently on the plant. */
  leafCount: number;
}

export class PlantSim {
  layers = newSoil(0.06);
  m = meanMoisture(this.layers);
  growth = 0;
  bloomed = false;
  bloomT = -1;
  droop = droopOf(this.m);
  yellow = yellowOf(this.m);
  soggy = 0;
  drink = 0;
  pour = 0;
  everPoured = false;
  drops: Drop[] = [];
  bubbles: Bubble[] = [];
  soilDrops: SoilDrop[] = [];
  dots: FlowDot[] = [];
  can: CanState | null = null;
  private prevSensor: number | null = null;
  private acc = { drop: 0, soil: 0, bubble: 0, dot: 0 };
  private rand: () => number;

  constructor(rand: () => number = Math.random) {
    this.rand = rand;
  }

  private placeCan(L: PlantLayout) {
    this.can = { x: L.can.rest.x, y: L.can.rest.y, tilt: 0, facing: -1, invite: true };
  }

  step(o: SimInput) {
    const { dt, L } = o;
    if (dt <= 0) return;
    const kit = o.sensor !== null;
    if (kit) this.can = null;
    else if (!this.can) this.placeCan(L);

    // Pouring: the can above the pot, or a real sensor's reading climbing.
    let pour = 0;
    let tip = { x: 0, y: 0 };
    if (this.can && !kit) {
      const c = this.can;
      const cu = L.can.size;
      let target = o.drag;
      if (!target && o.keyPour) target = { x: L.pot.cx + L.pot.w * 0.5 + cu * 0.4, y: L.opening.y - cu * 1.5 };
      const dragging = target !== null;
      const goal = target ?? L.can.rest;
      c.x += (goal.x - c.x) * (1 - Math.exp(-16 * dt));
      c.y += (goal.y - c.y) * (1 - Math.exp(-16 * dt));
      if (Math.abs(c.x - L.pot.cx) > cu * 0.3) c.facing = c.x > L.pot.cx ? -1 : 1;
      const full = spoutTip({ ...c, tilt: 1 }, cu);
      const over = dragging && full.x > L.opening.x0 + cu * 0.1 && full.x < L.opening.x1 - cu * 0.1 && full.y < L.opening.y - cu * 0.1;
      c.tilt = approach(c.tilt, over ? 1 : dragging ? 0.12 : 0, dt, 9);
      c.invite = !this.everPoured && !dragging;
      pour = pourOf(over, c.tilt);
      tip = spoutTip(c, cu);
    } else if (kit) {
      const s = o.sensor!;
      if (this.prevSensor !== null) pour = Math.max(this.pour * Math.exp(-3 * dt), pourFromRise(this.prevSensor, s, dt));
      this.prevSensor = s;
    }
    this.pour = pour;
    if (pour > 0.1) this.everPoured = true;

    this.layers = stepSoil(this.layers, { dt, pour, sensor: o.sensor });
    this.m = meanMoisture(this.layers);

    if (!this.bloomed) {
      this.growth = stepGrowth(this.growth, this.m, dt);
      if (isBloomed(this.growth)) {
        this.bloomed = true;
        this.bloomT = 0;
        this.growth = HAPPY_SECONDS;
      }
    } else if (this.bloomT >= 0) {
      this.bloomT = Math.min(60, this.bloomT + dt);
    }
    this.droop = approach(this.droop, droopOf(this.m), dt, 1.3);
    this.yellow = approach(this.yellow, yellowOf(this.m), dt, 0.9);
    this.soggy = approach(this.soggy, clamp((this.m - (SOGGY - 0.04)) / 0.2), dt, 1.5);
    this.drink = drinkRate(this.layers);

    this.stepDrops(o, pour, tip, kit);
    this.stepSoilDrops(o, pour);
    this.stepBubbles(o);
    this.stepDots(o);
  }

  private stepDrops(o: SimInput, pour: number, tip: { x: number; y: number }, kit: boolean) {
    const { L, dt } = o;
    const g = L.u * 150;
    this.acc.drop += pour * (kit ? 46 : 85) * dt;
    while (this.acc.drop >= 1 && this.drops.length < 260) {
      this.acc.drop -= 1;
      if (kit) {
        const x = L.opening.x0 + this.rand() * (L.opening.x1 - L.opening.x0);
        this.drops.push({ x, y: -8, vx: 0, vy: L.u * 40 + this.rand() * L.u * 30, life: 1, kind: 0 });
      } else if (this.can) {
        const dir = -this.can.facing;
        this.drops.push({
          x: tip.x + (this.rand() - 0.5) * L.u * 0.5,
          y: tip.y + this.rand() * L.u * 0.3,
          vx: dir * L.u * (4 + this.rand() * 9),
          vy: L.u * (2 + this.rand() * 6),
          life: 1,
          kind: 0,
        });
      }
    }
    this.acc.drop = Math.min(this.acc.drop, 2);
    for (let i = this.drops.length - 1; i >= 0; i--) {
      const d = this.drops[i]!;
      d.vy += g * dt;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      let dead = false;
      if (d.kind === 1) {
        d.life -= dt * 3;
        if (d.life <= 0) dead = true;
      } else if (d.y >= L.opening.y) {
        dead = true;
        if (d.x > L.opening.x0 && d.x < L.opening.x1) {
          for (let k = 0; k < 3; k++)
            this.drops.push({ x: d.x, y: L.opening.y - 1, vx: (this.rand() - 0.5) * L.u * 14, vy: -L.u * (6 + this.rand() * 10), life: 1, kind: 1 });
        }
      }
      if (dead) {
        this.drops[i] = this.drops[this.drops.length - 1]!;
        this.drops.pop();
      }
    }
  }

  private stepSoilDrops(o: SimInput, pour: number) {
    const { L, dt } = o;
    this.acc.soil += (pour * 26 + (pour > 0.05 ? 0 : 0)) * dt;
    while (this.acc.soil >= 1 && this.soilDrops.length < 120) {
      this.acc.soil -= 1;
      const x = L.opening.x0 + (0.1 + this.rand() * 0.8) * (L.opening.x1 - L.opening.x0);
      this.soilDrops.push({ x, y: L.soil.y0 + 2, vy: L.soil.band * (1.6 + this.rand() * 2.2), life: 1 });
    }
    this.acc.soil = Math.min(this.acc.soil, 2);
    for (let i = this.soilDrops.length - 1; i >= 0; i--) {
      const d = this.soilDrops[i]!;
      d.y += d.vy * dt;
      const layer = Math.min(this.layers.length - 1, Math.max(0, Math.floor((d.y - L.soil.y0) / L.soil.band)));
      if ((this.layers[layer] ?? 0) < 0.14) d.life -= dt * 4;
      d.life -= dt * 0.15;
      if (d.life <= 0 || d.y >= L.soil.y1 - 3) {
        this.soilDrops[i] = this.soilDrops[this.soilDrops.length - 1]!;
        this.soilDrops.pop();
      }
    }
  }

  private stepBubbles(o: SimInput) {
    const { L, dt } = o;
    const soggy = clamp((this.m - (SOGGY - 0.02)) / 0.18);
    this.acc.bubble += soggy * 9 * dt;
    while (this.acc.bubble >= 1 && this.bubbles.length < 40) {
      this.acc.bubble -= 1;
      const y = L.soil.y0 + L.soil.band * (3 + this.rand() * 8);
      const hw = Math.max(10, L.pot.w * 0.5 - L.pot.wall - (y - L.soil.y0) * 0.2 - L.u * 1.2);
      this.bubbles.push({
        x: L.pot.cx + (this.rand() * 2 - 1) * hw,
        y,
        r: L.u * (0.18 + this.rand() * 0.28),
        vy: L.soil.band * (1.6 + this.rand() * 1.6),
        ph: this.rand() * 6,
        pop: -1,
      });
    }
    this.acc.bubble = Math.min(this.acc.bubble, 2);
    for (let i = this.bubbles.length - 1; i >= 0; i--) {
      const b = this.bubbles[i]!;
      if (b.pop >= 0) {
        b.pop += dt;
        if (b.pop > 0.25) {
          this.bubbles[i] = this.bubbles[this.bubbles.length - 1]!;
          this.bubbles.pop();
        }
        continue;
      }
      b.y -= b.vy * dt;
      b.ph += dt * 3;
      if (b.y <= L.soil.y0 + L.soil.band * 0.5) b.pop = 0;
    }
  }

  private stepDots(o: SimInput) {
    const { L, dt } = o;
    const rootPx = L.u * 9 * (0.5 + 0.5 * this.drink);
    const leafPx = L.u * 11 * (0.5 + 0.5 * this.drink);
    const rootLen = (L.soil.y1 - L.soil.y0) * 0.7;
    const leafLen = L.plantH * 0.85;
    this.acc.dot += this.drink * 30 * dt;
    while (this.acc.dot >= 1 && this.dots.length < 170) {
      this.acc.dot -= 1;
      for (let tries = 0; tries < 4; tries++) {
        const idx = Math.floor(this.rand() * L.roots.length);
        const r = L.roots[idx];
        if (!r) continue;
        const layer = Math.min(this.layers.length - 1, Math.floor(r.tipDepth * this.layers.length));
        if ((this.layers[layer] ?? 0) > 0.1) {
          this.dots.push({ kind: 'root', idx, s: 0, speed: rootPx / rootLen });
          break;
        }
      }
    }
    this.acc.dot = Math.min(this.acc.dot, 2);
    for (let i = this.dots.length - 1; i >= 0; i--) {
      const d = this.dots[i]!;
      d.s += d.speed * dt;
      if (d.s >= 1) {
        if (d.kind === 'root' && o.leafCount > 0) {
          d.kind = 'leaf';
          d.idx = Math.floor(this.rand() * o.leafCount);
          d.s = 0;
          d.speed = leafPx / leafLen;
          continue;
        }
        this.dots[i] = this.dots[this.dots.length - 1]!;
        this.dots.pop();
      }
    }
  }

  scene(): PlantScene {
    return {
      layers: this.layers,
      m: this.m,
      droop: this.droop,
      yellow: this.yellow,
      soggy: this.soggy,
      growth: this.growth,
      progress: this.growth / HAPPY_SECONDS,
      bloomed: this.bloomed,
      bloomT: this.bloomT,
      stage: stageOf(this.growth, this.bloomed),
      can: this.can,
      drops: this.drops,
      bubbles: this.bubbles,
      soilDrops: this.soilDrops,
      dots: this.dots,
    };
  }
}

export { DRY };
