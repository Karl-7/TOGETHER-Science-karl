// The haze: a pool of soft particles that fill the room, drift, and leave by the window or the plant.
import { clamp } from '../_air/util';
import { pickExit, targetParticles } from './model';
import type { RoomLayout } from './room';

export type Mode = 0 | 1 | 2 | 3; // free, leaving by the window, absorbed by the plant, fading

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Radius in px. */
  r: number;
  /** Own opacity 0..1 (fade in / out). */
  a: number;
  mode: Mode;
  age: number;
  seed: number;
  /** Roaming goal while free, exit goal otherwise. */
  tx: number;
  ty: number;
  /** Scale 0..1 while slipping out. */
  k: number;
}

export interface CloudInput {
  dt: number;
  time: number;
  level: number;
  breath: number;
  /** 0 shut .. 1 open. */
  windowOpen: number;
  plant: boolean;
  layout: RoomLayout;
  /** Where people breathe out (stage px). The first is you. */
  mouths: { x: number; y: number }[];
  /** Leaf positions on the plant to be absorbed into. */
  leaves: { x: number; y: number }[];
}

export class Cloud {
  ps: Particle[] = [];
  /** Counts of particles that were absorbed since last read (to make leaves glow). */
  absorbed = 0;
  private spawnDebt = 0;
  constructor(private rand: () => number, readonly max = 640) {}

  free(): number {
    let n = 0;
    for (const p of this.ps) if (p.mode === 0) n++;
    return n;
  }

  private roam(p: Particle, L: RoomLayout) {
    const r = L.room;
    p.tx = r.x + r.w * (0.04 + this.rand() * 0.92);
    p.ty = r.y + r.h * (0.1 + this.rand() * 0.66);
  }

  private spawn(L: RoomLayout, burst: number, from: { x: number; y: number }) {
    if (this.ps.length >= this.max + 80) return;
    const s = L.u / 100;
    const ang = -Math.PI / 2 + (this.rand() - 0.5) * 2.2;
    const sp = (30 + this.rand() * 90) * s * (0.6 + burst);
    const p: Particle = {
      x: from.x + (this.rand() - 0.5) * L.u * 0.2,
      y: from.y + (this.rand() - 0.2) * L.u * 0.12,
      vx: Math.cos(ang) * sp,
      vy: Math.sin(ang) * sp,
      r: L.u * (0.35 + this.rand() * 0.3),
      a: 0,
      mode: 0,
      age: 0,
      seed: this.rand(),
      tx: 0,
      ty: 0,
      k: 1,
    };
    this.roam(p, L);
    this.ps.push(p);
  }

  step(o: CloudInput) {
    const { dt, level, layout: L } = o;
    if (dt <= 0) return;
    const s = L.u / 100;
    const want = targetParticles(level, this.max);
    const free = this.free();

    // Spawn at the breathing student's mouth to meet the target (fast, so a sensor spike shows at once).
    if (free < want || o.breath > 0.05) {
      const deficit = Math.max(0, want - free);
      const rate = Math.min(520, deficit * 5 + o.breath * 110);
      this.spawnDebt += rate * dt;
      const n = Math.min(40, Math.floor(this.spawnDebt));
      this.spawnDebt -= n;
      const mouths = o.mouths.length ? o.mouths : [L.mouth];
      for (let i = 0; i < n && this.free() < this.max; i++) {
        // Hard breathing comes from you; the steady build-up comes from everyone in the room.
        const yours = o.breath > 0.05 && this.rand() < 0.75;
        const from = yours ? mouths[0]! : mouths[Math.floor(this.rand() * mouths.length)]!;
        this.spawn(L, yours ? o.breath : 0, from);
      }
    } else {
      this.spawnDebt = 0;
    }

    // Too many free particles: send the surplus out by the cheapest route.
    let excess = free - want;
    if (excess > 0) {
      const per = Math.min(excess, Math.max(2, Math.ceil(excess * 0.2)));
      for (let i = 0; i < per; i++) {
        const idx = Math.floor(this.rand() * this.ps.length);
        const p = this.ps[idx];
        if (!p || p.mode !== 0) continue;
        const ex = pickExit(o.windowOpen, o.plant, this.rand());
        if (ex === 'leave') {
          p.mode = 1;
          p.tx = L.win.x + L.win.w * (0.3 + this.rand() * 0.4);
          p.ty = L.win.y + L.win.h * (0.25 + this.rand() * 0.4);
        } else if (ex === 'absorb' && o.leaves.length) {
          const lf = o.leaves[Math.floor(this.rand() * o.leaves.length)]!;
          p.mode = 2;
          p.tx = lf.x;
          p.ty = lf.y;
        } else {
          p.mode = 3;
        }
        p.age = 0;
        excess--;
      }
    }

    const room = L.room;
    const minY = room.y + room.h * 0.04;
    const maxY = L.bottomY - L.u * 0.25;
    const t = o.time;
    for (let i = this.ps.length - 1; i >= 0; i--) {
      const p = this.ps[i]!;
      p.age += dt;
      let dead = false;
      if (p.mode === 0) {
        p.a = Math.min(1, p.a + dt * 2.2);
        // Roam toward a personal spot (this is what fills the whole room), with a gentle wobble.
        const k = 0.34 + p.seed * 0.2;
        const settle = clamp((p.age - 0.5) / 2);
        const ax = (p.tx - p.x) * k * settle + Math.sin(p.y * 0.021 + t * 0.7 + p.seed * 6.28) * 34 * s;
        const ay = (p.ty - p.y) * k * settle + Math.cos(p.x * 0.017 + t * 0.55 + p.seed * 3.1) * 26 * s - 3 * s;
        p.vx += ax * dt;
        p.vy += ay * dt;
        const damp = Math.exp(-1.35 * dt);
        p.vx *= damp;
        p.vy *= damp;
        if (p.age > 7 + p.seed * 6) {
          this.roam(p, L);
          p.age = 1.2;
        }
      } else if (p.mode === 1) {
        if (o.windowOpen < 0.05) {
          p.mode = 0;
          p.age = 1;
          this.roam(p, L);
        } else {
          const dx = p.tx - p.x;
          const dy = p.ty - p.y;
          const d = Math.hypot(dx, dy) || 1;
          const pull = (320 + 260 * clamp(p.age / 2)) * s;
          p.vx += (dx / d) * pull * dt + Math.sin(t * 2 + p.seed * 9) * 22 * s * dt;
          p.vy += (dy / d) * pull * dt;
          const sp = Math.hypot(p.vx, p.vy);
          const cap = 330 * s + 90 * p.age * s;
          if (sp > cap) {
            p.vx *= cap / sp;
            p.vy *= cap / sp;
          }
          p.k = clamp(d / (L.win.h * 0.7));
          if (d < 10 * s + 4 || p.age > 9) dead = true;
        }
      } else if (p.mode === 2) {
        const dx = p.tx - p.x;
        const dy = p.ty - p.y;
        const d = Math.hypot(dx, dy) || 1;
        const pull = (150 + 90 * p.age) * s;
        p.vx += (dx / d) * pull * dt;
        p.vy += (dy / d) * pull * dt;
        const damp = Math.exp(-1.6 * dt);
        p.vx *= damp;
        p.vy *= damp;
        p.k = clamp(d / (L.u * 0.5));
        if (d < 8 * s + 3 || p.age > 7) {
          dead = true;
          this.absorbed++;
        }
      } else {
        p.a -= dt * 0.7;
        p.vx *= Math.exp(-1 * dt);
        p.vy *= Math.exp(-1 * dt);
        if (p.a <= 0) dead = true;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.mode === 0 || p.mode === 3) {
        const lo = room.x + p.r * 0.5;
        const hi = room.x + room.w - p.r * 0.5;
        if (p.x < lo) {
          p.x = lo;
          p.vx = Math.abs(p.vx) * 0.5;
        } else if (p.x > hi) {
          p.x = hi;
          p.vx = -Math.abs(p.vx) * 0.5;
        }
        if (p.y < minY) {
          p.y = minY;
          p.vy = Math.abs(p.vy) * 0.5;
        } else if (p.y > maxY) {
          p.y = maxY;
          p.vy = -Math.abs(p.vy) * 0.5;
        }
      }
      if (dead) {
        this.ps[i] = this.ps[this.ps.length - 1]!;
        this.ps.pop();
      }
    }
  }
}
