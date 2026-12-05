import { describe, expect, it } from 'vitest';
import {
  CAVE,
  CALL_BEEP,
  ECHO_PITCH,
  batLights,
  batScreen,
  echoBeep,
  MOTH_FAR,
  MOTH_NEAR,
  PING_EVERY,
  SPEED_OF_SOUND,
  TRACE_MS,
  WALL_X,
  echoDelayMs,
  echoStrength,
  echoesFor,
  fractionFromDistance,
  mothAt,
  mothDistance,
  pathTo,
  traceMsAt,
  viewRoundTrip,
} from './model';

describe('echo timing', () => {
  it('uses the real speed of sound: 1 m away is about 5.8 ms there and back', () => {
    expect(echoDelayMs(1)).toBeCloseTo((2 / SPEED_OF_SOUND) * 1000, 9);
    expect(echoDelayMs(1)).toBeCloseTo(5.83, 2);
  });

  it('returns sooner when the object is closer', () => {
    expect(echoDelayMs(0.8)).toBeLessThan(echoDelayMs(2));
    expect(echoDelayMs(2)).toBeLessThan(echoDelayMs(4));
  });

  it('the slowed view and the trace agree on when each echo lands', () => {
    for (const m of [0.6, 1.7, 3.2, WALL_X]) expect(traceMsAt(viewRoundTrip(m))).toBeCloseTo(echoDelayMs(m), 9);
  });

  it('the far wall answers before the next call, and the trace covers it', () => {
    expect(viewRoundTrip(WALL_X)).toBeLessThan(PING_EVERY);
    expect(TRACE_MS).toBeGreaterThanOrEqual(echoDelayMs(WALL_X));
  });
});

describe('the moth', () => {
  it('maps the sensor range onto the cave and back', () => {
    expect(mothDistance(30)).toBeCloseTo(MOTH_NEAR, 9);
    expect(mothDistance(400)).toBeCloseTo(MOTH_FAR, 9);
    expect(mothDistance(5)).toBe(mothDistance(30));
    expect(fractionFromDistance(mothDistance(215))).toBeCloseTo((215 - 30) / 370, 9);
  });

  it('stays in front of the wall', () => {
    expect(MOTH_FAR).toBeLessThan(WALL_X);
    expect(mothAt(MOTH_FAR, 3).x).toBeLessThan(WALL_X);
  });
});

describe('echoes', () => {
  it('lists every reflector, nearest first', () => {
    const list = echoesFor([...CAVE, mothAt(1, 0, true)]);
    expect(list.map((e) => e.id)[0]).toBe('moth');
    expect(list.at(-1)!.id).toBe('wall');
    for (let i = 1; i < list.length; i++) expect(list[i]!.delayMs).toBeGreaterThanOrEqual(list[i - 1]!.delayMs);
  });

  it('a nearer moth sends back a stronger echo; a bigger object a stronger one than a small one at the same range', () => {
    expect(echoStrength(mothAt(1, 0, true))).toBeGreaterThan(echoStrength(mothAt(3, 0, true)));
    const rock = CAVE.find((r) => r.kind === 'rock')!;
    const moth = { ...mothAt(1, 0, true), x: rock.x, y: rock.y };
    expect(echoStrength(rock)).toBeGreaterThan(echoStrength(moth));
  });

  it('measures the path to the near surface', () => {
    const wall = CAVE.find((r) => r.kind === 'wall')!;
    expect(pathTo(wall)).toBe(WALL_X);
    const rock = CAVE[0]!;
    expect(pathTo(rock)).toBeLessThan(Math.hypot(rock.x, rock.y));
  });
});

describe('board feedback', () => {
  it('echo beeps: the moth rings higher than rock and wall, stronger echoes last longer', () => {
    expect(ECHO_PITCH.moth).toBeGreaterThan(ECHO_PITCH.rock);
    expect(ECHO_PITCH.rock).toBeGreaterThan(ECHO_PITCH.wall);
    expect(echoBeep('moth', 1).ms).toBeGreaterThan(echoBeep('moth', 0.1).ms);
    expect(CALL_BEEP.f).toBeGreaterThan(ECHO_PITCH.moth);
  });

  it('the light ruler grows with distance and flashes on the echo and the call', () => {
    const lit = (l: number[][]) => l.filter((c) => c.some((v) => v > 0)).length;
    expect(lit(batLights(0, 0, 0))).toBe(1);
    expect(lit(batLights(1, 0, 0))).toBe(9);
    expect(lit(batLights(0.5, 0, 0))).toBeLessThan(lit(batLights(0.9, 0, 0)));
    const flash = batLights(0, 0, 1);
    expect(flash.every((c) => c[0] === 255)).toBe(true);
    expect(batLights(0, 1, 0)[4]![2]).toBeGreaterThan(batLights(0, 0, 0)[4]![2]!);
  });

  it('the screen shows distance and the real echo delay', () => {
    const s = batScreen(1, echoDelayMs(1), 0.3);
    expect(s.big).toBe('1.00 m');
    expect(s.note).toBe('echo 5.8 ms');
    expect(s.title.length).toBeLessThanOrEqual(20);
    expect(s.big.length).toBeLessThanOrEqual(10);
    expect(s.note.length).toBeLessThanOrEqual(20);
  });
});
