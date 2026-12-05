// A hot drink cooling, Newton's law of cooling:
//   T(t) = T_room + (T0 - T_room)·e^(-k·t)
// The cooling rate is proportional to how much warmer the drink is than the room, so the curve is
// steep at first and flattens as it nears room temperature. A lid stops most of the evaporation,
// which is a large part of a hot drink's heat loss, so k is smaller with the lid on.

export const T_START = 90;
/** Cooling constants per minute for a mug of tea or coffee. */
export const K_OPEN = 0.035;
export const K_LID = 0.018;
export const ROOM_MIN = 5;
export const ROOM_MAX = 35;
export const ROOM_DEFAULT = 22;
/** Minutes shown on the graph. */
export const GRAPH_MINUTES = 60;

export function coolingConstant(lid: boolean): number {
  return lid ? K_LID : K_OPEN;
}

/** Temperature (°C) after t minutes from t0Temp, with the room held at room °C. */
export function temperature(tMin: number, t0Temp: number, room: number, k: number): number {
  return room + (t0Temp - room) * Math.exp(-k * tMin);
}

/** Exact step of dt minutes (room and lid may change between steps). */
export function step(temp: number, dtMin: number, room: number, lid: boolean): number {
  return temperature(dtMin, temp, room, coolingConstant(lid));
}

/** Cooling rate, °C per minute (negative while the drink is warmer than the room). */
export function rate(temp: number, room: number, lid: boolean): number {
  return -coolingConstant(lid) * (temp - room);
}

/** Minutes until the drink cools from temp to target. 0 if already there, Infinity if never. */
export function minutesToReach(target: number, temp: number, room: number, lid: boolean): number {
  const k = coolingConstant(lid);
  const f = (target - room) / (temp - room);
  if (!(f > 0 && f <= 1)) return f > 1 ? 0 : Infinity;
  return -Math.log(f) / k;
}

/** Drink minutes per real second at each speed. */
export const TIME_LAPSE = { normal: 2, fast: 8 } as const;
