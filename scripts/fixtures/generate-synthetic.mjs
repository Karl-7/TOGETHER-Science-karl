#!/usr/bin/env node
/**
 * Deterministic generator for SYNTHETIC rehearsal fixtures (source: synthetic-fixture, label "Rehearsal").
 *
 * Output uses the same line format as fixtures/recorded/*.ndjson:
 *   {"host_t": <s>, "seq": <int>, "packet": {"type":"event","payload":{...Atech sensor event...}}}
 * The first line is a header packet of type "fixture-header" that states the file is synthetic, the
 * generating model, its parameters and the true values a correct analysis should recover. Adapters that
 * only read packets of type "event" skip it, like they skip "boot" packets.
 *
 * These files are for rehearsing the software path only. They are not measurements and must never be shown
 * as such. Timing is idealised: samples are evenly spaced at the nominal rate with small jitter, whereas the
 * live host feed currently delivers samples in batches about 0.5 s apart (see the recorded fixture).
 *
 * Usage: node scripts/fixtures/generate-synthetic.mjs   (rewrites every fixture; output is byte-identical per run)
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const NO_TARGET = 32767;
const RATE_HZ = 9.5; // measured min-distance event rate with the current tester firmware
const GENERATOR = 'scripts/fixtures/generate-synthetic.mjs@1';

/** Small seeded PRNG (mulberry32) and a Gaussian via Box-Muller, so files are reproducible. */
function rng(seed) {
  let a = seed >>> 0;
  const uniform = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const gauss = () => {
    const u = Math.max(uniform(), 1e-12);
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * uniform());
  };
  return { uniform, gauss };
}

const event = (value) => ({
  type: 'event',
  payload: { event_type: 'sensor', key: 'distance_min_distance', value, unit: 'mm', source: 'distance_sensor' },
});

function writeFixture(relPath, header, samples) {
  const lines = [JSON.stringify({ host_t: 0, seq: 0, packet: { type: 'fixture-header', payload: header } })];
  samples.forEach(([t, v], i) => lines.push(JSON.stringify({ host_t: +t.toFixed(3), seq: i + 1, packet: event(v) })));
  const file = join(ROOT, relPath);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, lines.join('\n') + '\n');
  console.log(`wrote ${relPath} (${samples.length} samples)`);
}

/** Sample times at the nominal rate with +-5 ms uniform jitter, starting at 5 ms so no time is negative. */
function sampleTimes(durationS, r) {
  const n = Math.floor(durationS * RATE_HZ);
  return Array.from({ length: n }, (_, i) => 0.005 + i / RATE_HZ + (r.uniform() - 0.5) * 0.01);
}

// ---------------------------------------------------------------------------------------------
// Pendulum seen side-on: sensor 80 mm from the bob's path, backstop 420 mm, 45 deg field of view.
// ---------------------------------------------------------------------------------------------
function pendulum(L, seed, { durationS = 20, out } = {}) {
  const g = 9.82;
  const A0 = 0.075; // m, release displacement
  const theta0 = Math.asin(A0 / L);
  const T0 = 2 * Math.PI * Math.sqrt(L / g);
  const T = T0 * (1 + theta0 ** 2 / 16); // first-order finite-amplitude correction
  const tau = 120; // s, amplitude e-folding time (light damping, dense bob)
  const d = 80, r = 15, backstop = 420, offset = 4; // mm; sensor sits 4 mm off the lowest point
  const halfView = d * Math.tan((22.5 * Math.PI) / 180) + r; // bob counts as visible when any part is in view
  const phase = 0.3;
  const R = rng(seed);
  const samples = sampleTimes(durationS, R).map((t) => {
    const x = A0 * 1000 * Math.exp(-t / tau) * Math.cos((2 * Math.PI * t) / T + phase);
    const seen = Math.abs(x - offset) < halfView;
    const v = seen ? d - r + R.gauss() * 3 : backstop + R.gauss() * 5;
    return [t, Math.round(v)];
  });
  const tag = L.toFixed(2);
  writeFixture(out ?? `experiments/mechanics.pendulum-period/fixtures/synthetic-pendulum-L${tag}.ndjson`, {
    source: 'synthetic-fixture',
    label: 'Rehearsal - synthetic, not a measurement',
    generator: GENERATOR,
    channel: 'tof.min_distance',
    model: 'x(t) = A0*exp(-t/tau)*cos(2*pi*t/T + phase); range = bob distance while any part of the bob is in the 45 deg view, else backstop; Gaussian noise',
    params: { L_m: L, g_m_s2: g, A0_mm: A0 * 1000, tau_s: tau, sensorDistance_mm: d, bobRadius_mm: r, backstop_mm: backstop, sensorOffset_mm: offset, rateHz: RATE_HZ, durationS, seed },
    truth: { periodS: +T.toFixed(4), smallAnglePeriodS: +T0.toFixed(4), passesPerPeriod: 2 },
    timing: 'idealised even spacing with +-5 ms jitter; live host feed is batched',
  }, samples);
}

// ---------------------------------------------------------------------------------------------
// Constant speed: target pushed away from the sensor from 200 mm to 700 mm at 50 mm/s (2 s to 12 s).
// ---------------------------------------------------------------------------------------------
function constantSpeed(seed) {
  const R = rng(seed);
  const x0 = 200, v = 50, start = 2, stop = 12; // mm, mm/s, s (200 mm to 700 mm)
  const samples = sampleTimes(16, R).map((t) => {
    const x = x0 + v * Math.min(Math.max(t - start, 0), stop - start);
    return [t, Math.round(x + R.gauss() * (2 + 0.005 * x))];
  });
  writeFixture('experiments/kinematics.constant-speed/fixtures/synthetic-constant-speed-50mms.ndjson', {
    source: 'synthetic-fixture',
    label: 'Rehearsal - synthetic, not a measurement',
    generator: GENERATOR,
    channel: 'tof.min_distance',
    model: 'range = x0 + v*(t - start) between start and stop, constant outside; Gaussian noise sd = 2 mm + 0.5% of range',
    params: { x0_mm: x0, v_mm_s: v, start_s: start, stop_s: stop, rateHz: RATE_HZ, durationS: 16, seed },
    truth: { speed_mm_s: v },
    timing: 'idealised even spacing with +-5 ms jitter; live host feed is batched',
  }, samples);
}

// ---------------------------------------------------------------------------------------------
// Repeatability: static target at 300 mm with a +6 mm offset and 0.6% noise; 3% dropouts to 32767.
// ---------------------------------------------------------------------------------------------
function repeatability(trueMm, seed) {
  const R = rng(seed);
  const samples = sampleTimes(10, R).map((t) => {
    if (R.uniform() < 0.03) return [t, NO_TARGET];
    return [t, Math.round(trueMm + 6 + R.gauss() * (1.5 + 0.006 * trueMm))];
  });
  writeFixture(`experiments/engineering.repeatability-vs-distance/fixtures/synthetic-static-${trueMm}mm.ndjson`, {
    source: 'synthetic-fixture',
    label: 'Rehearsal - synthetic, not a measurement',
    generator: GENERATOR,
    channel: 'tof.min_distance',
    model: 'range = true + 6 mm offset + Gaussian noise sd = 1.5 mm + 0.6% of range; 3% of samples are 32767 (no target)',
    params: { trueDistance_mm: trueMm, offset_mm: 6, rateHz: RATE_HZ, durationS: 10, seed },
    truth: { trueDistance_mm: trueMm, offset_mm: 6 },
    timing: 'idealised even spacing with +-5 ms jitter; live host feed is batched',
  }, samples);
}

[0.4, 0.5, 0.6, 0.8].forEach((L, i) => pendulum(L, 1000 + i));
pendulum(0.5, 1100, { durationS: 40, out: 'experiments/computing.sampling-and-aliasing/fixtures/synthetic-pendulum-L0.50-40s.ndjson' });
pendulum(0.62, 1200, { durationS: 30, out: 'experiments/mechanics.hidden-length/fixtures/synthetic-pendulum-hidden.ndjson' });
constantSpeed(2000);
[100, 300, 600, 1000].forEach((d, i) => repeatability(d, 3000 + i));
