// The living state of the pot: soil water, the plant's response, the can, droplets, vapour and drainage.
import { approach } from '../../sims/kit/draw';
import { clamp } from '../_air/util';
import type { PlantLayout } from './layout';
import {
  CAN_FULL,
  CAN_SECS,
  canPour,
  drainRate,
  drinkRate,
  evaporationRate,
  keptFill,
  meanMoisture,
  newSoil,
  parchedOf,
  pourFromRise,
  pourOf,
  stepSoil,
  turgorOf,
  yellowOf,
} from './model';
import { spoutTip, type CanState, type Drop, type PlantScene, type SoilDrop, type Vapour } from './scene';

export interface SimInput {
  dt: number;
  L: PlantLayout;
  /** A real soil sensor is driving the pot: its moisture (0..1). Otherwise null (touch). */
  sensor: number | null;
  /** Where the can is being dragged (stage px), or null. */
  drag: { x: number; y: number } | null;
  /** Hold-to-water button or keyboard: the can moves over the pot and pours. */
  keyPour: boolean;
  /** The kit's board is the watering can: how far it is tipped, degrees. Otherwise null. */
  boardTilt?: number | null;
  /** Light on the plant, 0..1 (default 0.5, an ordinary day). */
  light?: number;
}

export class PlantSim {
  layers = newSoil();
  m = meanMoisture(this.layers);
  turgor = turgorOf(this.m);
  yellow = 0;
  parched = parchedOf(this.m);
  drink = 0;
  pour = 0;
  saucer = 0;
  everPoured = false;
  drops: Drop[] = [];
  soilDrops: SoilDrop[] = [];
  vapour: Vapour[] = [];
  can: CanState | null = null;
  /** Water left in the board's can, 0..1 of its height (only the board's can runs dry). */
  canLevel = CAN_FULL;
  /** Drops that hit the soil during the last step (a drip click each on the board). */
  landed = 0;
  private prevSensor: number | null = null;
  private acc = { drop: 0, soil: 0, vap: 0 };
  private rand: () => number;

  constructor(rand: () => number = Math.random) {
    this.rand = rand;
  }

  step(o: SimInput) {
    const { dt, L } = o;
    if (dt <= 0) return;
    const kit = o.sensor !== null;
    if (kit) this.can = null;
    else if (!this.can) this.can = { x: L.can.rest.x, y: L.can.rest.y, tilt: 0, facing: -1, invite: true };

    // Pouring: the can above the pot, or a real sensor's reading climbing.
    let pour = 0;
    let tip = { x: 0, y: 0 };
    const board = o.boardTilt !== null && o.boardTilt !== undefined && !kit ? o.boardTilt : null;
    if (this.can && board !== null) {
      // The board is the can in the child's hand: it hangs over the pot and tips as the board tips; the water
      // spills when its surface passes the lip, and the can runs dry.
      const c = this.can;
      const cu = L.can.size;
      const goal = { x: L.pot.cx + L.pot.w * 0.5 + cu * 0.35, y: L.opening.y - cu * 1.5 };
      c.x += (goal.x - c.x) * (1 - Math.exp(-14 * dt));
      c.y += (goal.y - c.y) * (1 - Math.exp(-14 * dt));
      c.facing = -1;
      c.tilt = clamp(board / 90);
      c.invite = false;
      pour = canPour(this.canLevel, board);
      // Only what stands over the lip can leave, at the weir's rate.
      if (pour > 0) this.canLevel = Math.max(0, this.canLevel - Math.min(this.canLevel - keptFill(board), (pour * dt) / CAN_SECS));
      tip = spoutTip(c, cu);
    } else if (this.can && !kit) {
      const c = this.can;
      const cu = L.can.size;
      let target = o.drag;
      if (!target && o.keyPour) target = { x: L.pot.cx + L.pot.w * 0.5 + cu * 0.35, y: L.opening.y - cu * 1.5 };
      const dragging = target !== null;
      const goal = target ?? L.can.rest;
      c.x += (goal.x - c.x) * (1 - Math.exp(-14 * dt));
      c.y += (goal.y - c.y) * (1 - Math.exp(-14 * dt));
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

    this.layers = stepSoil(this.layers, { dt, pour, sensor: o.sensor, light: o.light });
    this.m = meanMoisture(this.layers);
    const bottom = this.layers[this.layers.length - 1] ?? 0;
    this.saucer = clamp(this.saucer + drainRate(bottom) * 3 * dt - 0.006 * dt);

    // Leaves answer over seconds, not instantly: water pressure builds and falls, colour changes slowest.
    this.turgor = approach(this.turgor, turgorOf(this.m), dt, 0.9);
    this.yellow = approach(this.yellow, yellowOf(this.m), dt, 0.25);
    this.parched = approach(this.parched, parchedOf(this.m), dt, 0.35);
    this.drink = drinkRate(this.layers);

    this.stepDrops(o, pour, tip, kit);
    this.stepSoilDrops(o, pour);
    this.stepVapour(o);
  }

  /** Fill the board's can again. */
  refill() {
    this.canLevel = CAN_FULL;
  }

  private stepDrops(o: SimInput, pour: number, tip: { x: number; y: number }, kit: boolean) {
    const { L, dt } = o;
    this.landed = 0;
    const g = L.u * 150;
    this.acc.drop += pour * (kit ? 36 : 60) * dt;
    while (this.acc.drop >= 1 && this.drops.length < 170) {
      this.acc.drop -= 1;
      if (kit) {
        const x = L.opening.x0 + this.rand() * (L.opening.x1 - L.opening.x0);
        this.drops.push({ x, y: -8, vx: 0, vy: L.u * 40 + this.rand() * L.u * 30, life: 1, kind: 0 });
      } else if (this.can) {
        const dir = -this.can.facing;
        this.drops.push({
          x: tip.x + (this.rand() - 0.5) * L.u * 0.6,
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
        if (d.x > L.opening.x0 && d.x < L.opening.x1) this.landed++;
        if (d.x > L.opening.x0 && d.x < L.opening.x1 && this.drops.length < 200) {
          for (let k = 0; k < 2; k++)
            this.drops.push({ x: d.x, y: L.opening.y - 1, vx: (this.rand() - 0.5) * L.u * 14, vy: -L.u * (5 + this.rand() * 9), life: 1, kind: 1 });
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
    this.acc.soil += pour * 22 * dt;
    while (this.acc.soil >= 1 && this.soilDrops.length < 90) {
      this.acc.soil -= 1;
      const x = L.opening.x0 + (0.08 + this.rand() * 0.84) * (L.opening.x1 - L.opening.x0);
      this.soilDrops.push({ x, y: L.soil.y0 + 2, vy: L.soil.band * (1.4 + this.rand() * 2), life: 1 });
    }
    this.acc.soil = Math.min(this.acc.soil, 2);
    for (let i = this.soilDrops.length - 1; i >= 0; i--) {
      const d = this.soilDrops[i]!;
      d.y += d.vy * dt;
      const layer = Math.min(this.layers.length - 1, Math.max(0, Math.floor((d.y - L.soil.y0) / L.soil.band)));
      if ((this.layers[layer] ?? 0) < 0.12) d.life -= dt * 4;
      d.life -= dt * 0.25;
      if (d.life <= 0 || d.y >= L.soil.y1 - 3) {
        this.soilDrops[i] = this.soilDrops[this.soilDrops.length - 1]!;
        this.soilDrops.pop();
      }
    }
  }

  /** Vapour rises off the surface in proportion to how fast it is evaporating. */
  private stepVapour(o: SimInput) {
    const { L, dt } = o;
    const top = this.layers[0] ?? 0;
    this.acc.vap += Math.max(0, evaporationRate(top) - 0.006) * 900 * dt;
    while (this.acc.vap >= 1 && this.vapour.length < 26) {
      this.acc.vap -= 1;
      this.vapour.push({
        x: L.opening.x0 + this.rand() * (L.opening.x1 - L.opening.x0),
        y: L.opening.y - L.u * 0.3,
        vx: (this.rand() - 0.5) * L.u * 0.6,
        vy: -L.u * (1.2 + this.rand() * 1.2),
        life: 1,
        r: L.u * (0.7 + this.rand() * 0.6),
      });
    }
    this.acc.vap = Math.min(this.acc.vap, 2);
    for (let i = this.vapour.length - 1; i >= 0; i--) {
      const v = this.vapour[i]!;
      v.x += v.vx * dt;
      v.y += v.vy * dt;
      v.life -= dt * 0.4;
      if (v.life <= 0) {
        this.vapour[i] = this.vapour[this.vapour.length - 1]!;
        this.vapour.pop();
      }
    }
  }

  scene(): PlantScene {
    return {
      layers: this.layers,
      turgor: this.turgor,
      yellow: this.yellow,
      parched: this.parched,
      drink: this.drink,
      saucer: this.saucer,
      can: this.can,
      drops: this.drops,
      soilDrops: this.soilDrops,
      vapour: this.vapour,
    };
  }
}
