import type { PropKind } from './types';
import type { ResolvedConfig } from './config';
import { KitHub } from './kitHub';
import { loudness, pourFromTilt, tiltFromPitchRoll } from './smoothing';

/** Which registry channels feed each kind. */
export const KIT_CHANNELS: Record<PropKind, string[]> = {
  distance: ['tof.min_distance'],
  tilt: ['imu.tilt', 'imu.pitch', 'imu.roll'],
  pourRate: ['imu.tilt', 'imu.pitch', 'imu.roll'],
  shake: ['imu.shake'],
  sound: ['mic.level'],
  pitch: [],
  temperature: ['climate.temperature', 'co2.temperature'],
  co2: ['co2.ppm'],
  moisture: ['soil.moisture'],
  knob: ['knob.position'],
  button: ['button.pressed'],
  button2: ['button2.pressed'],
};

const SHAKE_DECAY_MS = 500;

function kitTilt(hub: KitHub, now: number): number | undefined {
  if (hub.fresh('imu.tilt', now)) {
    const e = hub.get('imu.tilt')!;
    if (e.valid) return e.value;
  }
  if (hub.fresh('imu.pitch', now) && hub.fresh('imu.roll', now)) {
    return tiltFromPitchRoll(hub.get('imu.pitch')!.value, hub.get('imu.roll')!.value);
  }
  return undefined;
}

/**
 * The kit's physical value for a kind, or undefined unless real samples for it arrived within the
 * freshness window. Never invents a value.
 */
export function readKit(kind: PropKind, hub: KitHub, now: number, c: ResolvedConfig): number | undefined {
  switch (kind) {
    case 'distance': {
      if (!hub.fresh('tof.min_distance', now)) return undefined;
      const e = hub.get('tof.min_distance')!;
      // Nothing in view is a real answer: far away.
      return e.valid ? e.value : c.max;
    }
    case 'tilt':
      return kitTilt(hub, now);
    case 'pourRate': {
      const t = kitTilt(hub, now);
      return t === undefined ? undefined : pourFromTilt(t, c.threshold, c.full);
    }
    case 'shake': {
      if (!hub.freshPrefix('imu.', now)) return undefined;
      const age = hub.shakeAgeMs(now);
      return Number.isFinite(age) ? Math.exp(-Math.max(0, age) / SHAKE_DECAY_MS) : 0;
    }
    case 'sound': {
      if (!hub.fresh('mic.level', now)) return undefined;
      return loudness(hub.get('mic.level')!.value / 32767);
    }
    case 'temperature': {
      const cands = ['climate.temperature', 'co2.temperature'].filter((id) => hub.fresh(id, now) && hub.get(id)!.valid);
      if (!cands.length) return undefined;
      cands.sort((a, b) => hub.get(b)!.at - hub.get(a)!.at);
      return hub.get(cands[0]!)!.value;
    }
    case 'co2':
      return hub.fresh('co2.ppm', now) && hub.get('co2.ppm')!.valid ? hub.get('co2.ppm')!.value : undefined;
    case 'moisture':
      return hub.fresh('soil.moisture', now) && hub.get('soil.moisture')!.valid ? hub.get('soil.moisture')!.value : undefined;
    case 'knob': {
      if (!hub.sticky('knob.position', now)) return undefined;
      const e = hub.get('knob.position')!;
      return Math.max(c.min, Math.min(c.max, e.value - e.first));
    }
    case 'button':
    case 'button2': {
      const channel = KIT_CHANNELS[kind][0]!;
      return hub.sticky(channel, now) ? (hub.get(channel)!.value > 0 ? 1 : 0) : undefined;
    }
    case 'pitch':
      return undefined; // the kit microphone reports a level, not a pitch
  }
}
