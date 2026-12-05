// Where everything sits in the room. A one-point perspective box in metres, projected to stage pixels.
// Pure geometry, shared by the stage and the card.

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface Pt {
  x: number;
  y: number;
}

/** Room size in metres. Width follows the screen shape; height and depth are fixed. */
export const ROOM_H = 2.7;
export const ROOM_D = 4.6;
const EYE = 1.22;

export interface Seat {
  /** Metres from the left wall. */
  x: number;
  /** Metres into the room from the front. */
  z: number;
  /** True: faces us from behind the table. False: back to us, in front of it. */
  facing: boolean;
}

export interface RoomLayout {
  w: number;
  h: number;
  /** Width of the room in metres. */
  W: number;
  /** Pixels per metre on the front plane. */
  ppm: number;
  /** Camera distance from the front plane, metres. */
  D: number;
  vp: Pt;
  /** Projected back wall. */
  back: Rect;
  /** Window glass on the back wall, in metres (x0..x1, sill y0 .. head y1) and in pixels. */
  winM: { x0: number; x1: number; y0: number; y1: number };
  win: Rect;
  table: { x0: number; x1: number; z0: number; z1: number; top: number };
  seats: Seat[];
  plant: { x: number; z: number; base: Pt; r: number };
  /** Region the haze roams in (stage px) and its floor line. */
  room: Rect;
  bottomY: number;
  /** A length unit in px for particle sizes (about 0.3 m at mid depth). */
  u: number;
  /** Where "you" breathe out. */
  mouth: Pt;
  wide: boolean;
}

/** Perspective scale at depth z metres. */
export const depthScale = (L: Pick<RoomLayout, 'D'>, z: number) => L.D / (L.D + z);

/** Project a point in room metres (x from the left wall, y up from the floor, z into the room). */
export function project(L: Pick<RoomLayout, 'D' | 'vp' | 'ppm' | 'W'>, x: number, y: number, z: number): Pt {
  const s = L.D / (L.D + z);
  return { x: L.vp.x + (x - L.W / 2) * L.ppm * s, y: L.vp.y - (y - EYE) * L.ppm * s };
}

/** Seat order as people join: you first, at the far side of the table facing out. */
export function seatsFor(W: number, table: RoomLayout['table']): Seat[] {
  const cx = (table.x0 + table.x1) / 2;
  const tw = table.x1 - table.x0;
  const far = table.z1 + 0.42;
  const near = table.z0 - 0.42;
  return [
    { x: cx, z: far, facing: true },
    { x: cx - tw * 0.32, z: far, facing: true },
    { x: cx + tw * 0.32, z: far, facing: true },
    { x: cx - tw * 0.24, z: near, facing: false },
    { x: cx + tw * 0.24, z: near, facing: false },
    { x: Math.max(0.35, table.x0 - 0.38), z: (table.z0 + table.z1) / 2 + 0.25, facing: true },
  ].map((s) => ({ ...s, x: Math.min(W - 0.3, s.x) }));
}

export function layoutRoom(w: number, h: number): RoomLayout {
  const wide = w / Math.max(1, h) > 1.1;
  // The front plane fills the stage; on tall screens it is wider than the stage and the side walls are cropped.
  const frontH = Math.max(120, h);
  const frontW = Math.max(w, frontH * 1.02);
  const ppm = frontH / ROOM_H;
  const W = frontW / ppm;
  const k = Math.min(0.62, (w * 0.9) / frontW);
  const D = (ROOM_D * k) / (1 - k);
  const vp = { x: w / 2, y: (h - frontH) / 2 + (ROOM_H - EYE) * ppm };
  const base = { D, vp, ppm, W };
  const tl = project(base, 0, ROOM_H, ROOM_D);
  const br = project(base, W, 0, ROOM_D);
  const back: Rect = { x: tl.x, y: tl.y, w: br.x - tl.x, h: br.y - tl.y };

  const winW = Math.min(1.9, W * 0.42);
  const wx0 = W * (wide ? 0.6 : 0.56) - winW / 2 + (wide ? 0 : 0.1);
  const winM = { x0: wx0, x1: wx0 + winW, y0: 0.88, y1: 2.32 };
  const w0 = project(base, winM.x0, winM.y1, ROOM_D);
  const w1 = project(base, winM.x1, winM.y0, ROOM_D);
  const win: Rect = { x: w0.x, y: w0.y, w: w1.x - w0.x, h: w1.y - w0.y };

  const tw = Math.min(2.0, W * 0.5);
  const tcx = W * 0.5;
  const table = { x0: tcx - tw / 2, x1: tcx + tw / 2, z0: 1.1, z1: 1.95, top: 0.74 };
  // Keep every seat on screen: on narrow screens the side walls are cropped.
  const seats = seatsFor(W, table).map((st) => {
    const sc = depthScale(base, st.z);
    const lo = W / 2 - (w / 2 - 30) / (ppm * sc);
    const hi = W / 2 + (w / 2 - 30) / (ppm * sc);
    return { ...st, x: Math.min(hi, Math.max(lo, st.x)) };
  });

  const pz = ROOM_D - 0.45;
  const px = Math.min(0.55, W * 0.14);
  const plantBase = project(base, px, 0, pz);
  const plant = { x: px, z: pz, base: plantBase, r: 0.9 * ppm * depthScale(base, pz) };

  const mid = 2.4;
  const a = project(base, 0.05, ROOM_H - 0.05, mid);
  const b = project(base, W - 0.05, 0.25, mid);
  const room: Rect = { x: Math.max(0, a.x), y: a.y, w: Math.min(w, b.x) - Math.max(0, a.x), h: b.y - a.y };
  const you = seats[0]!;
  const mouth = project(base, you.x, 1.12, you.z - 0.12);

  return {
    w,
    h,
    W,
    ppm,
    D,
    vp,
    back,
    winM,
    win,
    table,
    seats,
    plant,
    room,
    bottomY: b.y,
    u: 0.3 * ppm * depthScale(base, mid),
    mouth,
    wide,
  };
}

/** Mouth position of the person in seat i. */
export function mouthOf(L: RoomLayout, i: number): Pt {
  const s = L.seats[i] ?? L.seats[0]!;
  return project(L, s.x, 1.12, s.z + (s.facing ? -0.12 : 0.12));
}

export const insideRect = (r: Rect, x: number, y: number) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
