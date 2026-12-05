import { describe, expect, it, vi } from 'vitest';
import type { Sample } from '@together/protocol';
import { LabEngine } from '../engine/lab';
import { CATALOG, planById } from '../presets';
import { BoardLink, OLD_FIRMWARE, SILENT, ingestSamples, silentAfter } from './board';
import { newSim, rawInputs, SLIDERS } from './inputs';

/** One labbase "s" line as the bridge delivers it: 15 numbers, the last the board's drawing time (null: older firmware). */
function line(millis: number, o: { dist?: number; knob?: number; mask?: number; presses?: [number, number, number]; drawUs?: number | null } = {}): Sample {
  const p = o.presses ?? [0, 0, 0];
  const draw = o.drawUs === null ? [] : [o.drawUs ?? 5120];
  return {
    stationId: 'test',
    channelId: 'labbase.raw',
    t: millis / 1000,
    clockDomain: 'device-monotonic',
    value: [o.dist ?? 300, 0, 0, 1, 0, 0, 0, o.knob ?? 0, o.mask ?? 0, p[0], p[1], p[2], 0, millis, ...draw],
    unit: '',
    source: 'physical-live',
    quality: ['ok'],
  };
}

function hooks() {
  return { restartTiming: vi.fn(), forgetOutputs: vi.fn(), notice: vi.fn(), changed: vi.fn() };
}

/** A connected board fed lines every `step` ms of board time; the host's clock runs a little slower, as a real one may. */
function liveBoard(step = 50, count = 10, o: Parameters<typeof line>[1] = {}) {
  const h = hooks();
  const board = new BoardLink(h);
  board.connect();
  let t = 0;
  for (let i = 0; i < count; i++) {
    t += step;
    ingestSamples(board, [line(t, o)], (t / 1000) * 1.001);
  }
  return { board, h, t };
}

describe('labbase.raw samples become the lab page frame', () => {
  it('skips the replay of buffered lines and goes live on the first line that had to wait', () => {
    const h = hooks();
    const board = new BoardLink(h);
    board.connect();
    // Three buffered lines 50 ms apart on the board, delivered in one burst.
    ingestSamples(board, [line(1000), line(1050), line(1100)], 5);
    expect(board.live()).toBe(false);
    ingestSamples(board, [line(1150)], 5.06);
    expect(board.live()).toBe(true);
    expect(board.last?.dev).toBeCloseTo(0.15, 9);
  });

  it("takes the board's drawing time as a 15th field, and lines without it from older firmware", () => {
    for (const drawUs of [5120, null]) {
      const { board, h, t } = liveBoard(33, 4, { dist: 222, drawUs });
      ingestSamples(board, [line(t + 33, { dist: 333, drawUs })], ((t + 33) / 1000) * 1.001);
      expect(board.live()).toBe(true);
      expect(board.last!.dist).toBe(333);
      expect(h.notice.mock.calls.filter(([n]) => n)).toEqual([]);
    }
  });

  it('ignores a line seen twice', () => {
    const { board, t } = liveBoard();
    const dev = board.last!.dev;
    ingestSamples(board, [line(t)], t / 1000 + 0.05);
    expect(board.last!.dev).toBe(dev);
  });

  it('counts the knob from where it stood at the first live line, plus the on-screen knob', () => {
    const { board, t } = liveBoard(50, 3, { knob: 37 });
    const sim = newSim();
    expect(rawInputs(board, sim, 0, false, null).knob).toBe(0);
    ingestSamples(board, [line(t + 50, { knob: 41 })], (t + 50) / 1000);
    sim.knob = -1;
    expect(rawInputs(board, sim, 0, false, null).knob).toBe(3);
  });

  it('a press between two lines is still one press after lines were missed, and on-screen presses add to it', () => {
    const { board, t } = liveBoard();
    const eng = LabEngine.create(CATALOG);
    eng.load(planById('reaction'));
    const sim = newSim();
    const tick = (now: number) => eng.tick(rawInputs(board, sim, now, false, null), now).inputs!.press;
    expect(tick(1)[1]).toBe(false);
    // Lines 2..5 are lost; the board pressed button 1 twice meanwhile and let go: the mask never showed it down.
    ingestSamples(board, [line(t + 300, { presses: [2, 0, 0] })], (t + 300) / 1000);
    expect(rawInputs(board, sim, 0, false, null).presses).toEqual([2, 0, 0]);
    expect(rawInputs(board, sim, 0, false, null).down).toEqual([false, false, false]);
    expect(tick(1.033)[1]).toBe(true);
    expect(tick(1.066)[1]).toBe(false);
    sim.presses[0] = 1;
    expect(rawInputs(board, sim, 0, false, null).presses).toEqual([3, 0, 0]);
  });

  it('restarts timing when lines were lost', () => {
    const { board, h, t } = liveBoard();
    h.restartTiming.mockClear();
    ingestSamples(board, [line(t + 500)], (t + 500) / 1000);
    expect(h.restartTiming).toHaveBeenCalledTimes(1);
  });

  it('goes silent after a wait longer than any recent interval allows, then the simulator drives', () => {
    const { board, h, t } = liveBoard(50, 10, { dist: 222 });
    const sim = newSim();
    expect(rawInputs(board, sim, 0, false, null).dist).toBe(222);
    const limit = silentAfter(board.link.hostGaps);
    const host = board.link.host;
    board.watch(host + limit * 0.99);
    expect(board.link.silent).toBe(false);
    board.watch(host + limit * 1.01);
    expect(board.link.silent).toBe(true);
    expect(h.notice).toHaveBeenLastCalledWith(SILENT);
    expect(board.live()).toBe(false);
    expect(rawInputs(board, sim, 0, false, null).dist).toBe(SLIDERS.dist.value);
    // It speaks again.
    ingestSamples(board, [line(t + 50, { dist: 222 })], host + 1);
    expect(board.link.silent).toBe(false);
    expect(h.notice).toHaveBeenLastCalledWith('');
    expect(rawInputs(board, sim, 0, false, null).dist).toBe(222);
  });

  it('a clock that runs backwards is a restarted board: it forgot its outputs', () => {
    const { board, h } = liveBoard();
    h.forgetOutputs.mockClear();
    ingestSamples(board, [line(20)], 10);
    expect(h.forgetOutputs).toHaveBeenCalledTimes(1);
    expect(board.last).toBeNull();
  });

  it('follows the 32-bit clock across its wrap', () => {
    const h = hooks();
    const board = new BoardLink(h);
    board.connect();
    const top = 4294967296;
    ingestSamples(board, [line(top - 100)], 1);
    ingestSamples(board, [line(top - 50)], 1.05);
    ingestSamples(board, [line(0)], 1.1);
    expect(board.live()).toBe(true);
    expect(board.last!.dev).toBeCloseTo(0.1, 9);
  });

  it('warns once about firmware that sends no clock', () => {
    const h = hooks();
    const board = new BoardLink(h);
    board.connect();
    const old = line(50);
    old.value = (old.value as number[]).slice(0, 12);
    ingestSamples(board, [old, old], 1);
    expect(h.notice.mock.calls.filter((c) => c[0] === OLD_FIRMWARE)).toHaveLength(1);
    expect(board.last).toBeNull();
  });

  it('keeps the depth picture from tof.zones, nulls included', () => {
    const { board } = liveBoard();
    const values = Array.from({ length: 64 }, (_, i) => (i % 9 ? 400 : null));
    ingestSamples(board, [{ ...line(0), channelId: 'tof.zones', value: { rows: 8, cols: 8, values } }], 1);
    expect(rawInputs(board, newSim(), 0, true, null).zones).toBe(values);
  });
});
