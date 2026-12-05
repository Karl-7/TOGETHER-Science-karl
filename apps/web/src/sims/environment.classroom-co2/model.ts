// Classroom CO2 with the well-mixed room model:
//   dC/dt = N·G/V - (Q/V)·(C - C_out)
// C in ppm, N students, G the CO2 each breathes out, V room volume, Q fresh air flow.
// With N and Q held steady over a step, the exact solution is
//   C(t + dt) = C_ss + (C - C_ss)·exp(-Q·dt/V),  C_ss = C_out + 1e6·N·G/Q

/** Outdoor air, ppm. */
export const C_OUT = 420;
/** Room: 8 m x 7 m x 3 m. */
export const VOLUME_M3 = 168;
/** CO2 breathed out by one seated teenager, m³ per second (about 0.0045 litres per second). */
export const G_PER_STUDENT = 4.5e-6;
/** Fresh air, room volumes per hour: windows shut (leaks only) and windows open. */
export const ACH_CLOSED = 1;
export const ACH_OPEN = 8;
/** Comfort line used in schools. */
export const COMFORT_PPM = 1000;
export const STUDENTS_MAX = 60;

export interface RoomState {
  students: number;
  windowsOpen: boolean;
}

/** Fresh air flow, m³/s. */
export function airflow(windowsOpen: boolean, volume = VOLUME_M3): number {
  return ((windowsOpen ? ACH_OPEN : ACH_CLOSED) * volume) / 3600;
}

/** The level the room settles at, ppm. */
export function steadyState(room: RoomState, volume = VOLUME_M3): number {
  return C_OUT + (1e6 * room.students * G_PER_STUDENT) / airflow(room.windowsOpen, volume);
}

/** Rate of change right now, ppm per second. */
export function rate(c: number, room: RoomState, volume = VOLUME_M3): number {
  const q = airflow(room.windowsOpen, volume);
  return (1e6 * room.students * G_PER_STUDENT) / volume - (q / volume) * (c - C_OUT);
}

/** Advance the CO2 level by dt seconds of room time. */
export function step(c: number, dtS: number, room: RoomState, volume = VOLUME_M3): number {
  const css = steadyState(room, volume);
  const q = airflow(room.windowsOpen, volume);
  return css + (c - css) * Math.exp((-q * dtS) / volume);
}

/** Room minutes that pass per real second at each speed. */
export const TIME_LAPSE = { normal: 2, fast: 6 } as const;
