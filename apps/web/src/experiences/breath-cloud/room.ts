// Where everything sits in the classroom cutaway. Pure geometry, shared by the stage and the card.

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface StudentSpot {
  /** Desk centre x. */
  x: number;
  deskY: number;
  headY: number;
  /** Which student is "you" (the one breathing). */
  you: boolean;
  /** 0..1, later yawners near 1. */
  personality: number;
}

export interface RoomLayout {
  /** Inner room (wall and floor). The cut-edge frame is drawn just outside. */
  room: Rect;
  frame: number;
  u: number;
  floorY: number;
  bottomY: number;
  win: Rect;
  board: Rect;
  students: StudentSpot[];
  plant: { x: number; baseY: number; r: number };
  mouth: { x: number; y: number };
  sensor: { x: number; y: number };
  meter: Rect;
  wide: boolean;
}

export function layoutRoom(w: number, h: number, reserveBottom = 128, reserveTop = 54): RoomLayout {
  const wide = w / Math.max(1, h) > 1.1;
  const pad = Math.max(10, Math.min(36, w * 0.035));
  const frame = Math.max(6, Math.min(14, w * 0.011));
  const availW = Math.max(120, w - 2 * pad - 2 * frame);
  const availH = Math.max(120, h - reserveTop - reserveBottom - 2 * frame);
  const rw = Math.min(availW, availH * 2);
  const rh = Math.min(availH, rw * (wide ? 1.3 : 1.3));
  const rx = (w - rw) / 2;
  const ry = reserveTop + frame + Math.max(0, (availH - rh) * 0.5);
  const room: Rect = { x: rx, y: ry, w: rw, h: rh };
  const u = wide ? Math.min(rw * 0.1, rh * 0.22) : Math.min(rw * 0.185, rh * 0.22);
  const floorY = ry + rh * (wide ? 0.68 : 0.72);
  const band = ry + rh - floorY;
  const deskTop = floorY + band * 0.34;

  const count = wide ? 4 : 3;
  const x0 = wide ? 0.3 : 0.38;
  const x1 = wide ? 0.83 : 0.85;
  const personalities = [0.35, 0.05, 0.8, 0.55];
  const students: StudentSpot[] = [];
  for (let i = 0; i < count; i++) {
    const f = x0 + ((x1 - x0) * i) / (count - 1);
    students.push({
      x: rx + rw * f,
      deskY: deskTop,
      headY: deskTop - u * 1.48,
      you: i === 1,
      personality: personalities[i % personalities.length] ?? 0.5,
    });
  }
  const you = students[1]!;

  const winW = rw * (wide ? 0.37 : 0.42);
  const winH = Math.min(rh * 0.4, winW * (wide ? 0.72 : 1.0));
  const win: Rect = { x: rx + rw * (wide ? 0.58 : 0.53), y: ry + rh * 0.07, w: winW, h: winH };
  const boardW = rw * (wide ? 0.4 : 0.42);
  const board: Rect = { x: rx + rw * (wide ? 0.07 : 0.05), y: ry + rh * 0.09, w: boardW, h: Math.min(rh * 0.3, boardW * (wide ? 0.6 : 0.95)) };

  const plantR = u * (wide ? 1.15 : 1.05);
  const plant = { x: rx + Math.max(plantR * 0.95, rw * (wide ? 0.09 : 0.15)), baseY: floorY + band * 0.62, r: plantR };

  const meterW = Math.min(280, Math.max(150, rw * 0.5));
  const meter: Rect = { x: (w - meterW) / 2, y: Math.max(12, ry - frame - 34), w: meterW, h: 16 };

  return {
    room,
    frame,
    u,
    floorY,
    bottomY: ry + rh,
    win,
    board,
    students,
    plant,
    mouth: { x: you.x, y: you.headY + u * 0.16 },
    sensor: { x: you.x + u * 0.58, y: you.deskY - u * 0.17 },
    meter,
    wide,
  };
}

export const insideRect = (r: Rect, x: number, y: number) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
