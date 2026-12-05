#!/usr/bin/env node
/**
 * Deterministic generator for the SYNTHETIC rehearsal fixtures of the still-card experiments
 * (engineering.repeatability-vs-distance and engineering.target-angle). Every file starts with a
 * "fixture-header" packet that says it is synthetic, gives the model and the values a correct analysis
 * should recover. These files rehearse the software path only. They are not measurements.
 *
 * Timing follows the standard firmware's measured cadence: one reading every 500 ms (2.00 Hz, see
 * evidence/conformance/2026-12-05-stock-captures-analysis.md) with +-20 ms jitter, 30 s per trial.
 *
 * Usage: node fixtures/synthetic/generate-static-target.mjs   (byte-identical output per run)
 */
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const NO_TARGET = 32767;
const RATE_HZ = 2;
const DURATION_S = 30;
const GENERATOR = 'fixtures/synthetic/generate-static-target.mjs@1';
const LABEL = 'Rehearsal - synthetic, not a measurement';
const TIMING = 'one reading every 500 ms with +-20 ms jitter (the standard firmware cadence); not recorded';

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

const event = (value) => ({ type: 'event', payload: { event_type: 'sensor', key: 'distance_min_distance', value, unit: 'mm', source: 'distance_sensor' } });

function times(r) {
  const n = Math.floor(DURATION_S * RATE_HZ);
  return Array.from({ length: n }, (_, i) => 0.02 + i / RATE_HZ + (r.uniform() - 0.5) * 0.04);
}

function writeFixture(dir, name, header, samples) {
  const lines = [JSON.stringify({ host_t: 0, seq: 0, packet: { type: 'fixture-header', payload: header } })];
  samples.forEach(([t, v], i) => lines.push(JSON.stringify({ host_t: +t.toFixed(3), seq: i + 1, packet: event(v) })));
  const file = join(ROOT, dir, name);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, lines.join('\n') + '\n');
  console.log(`wrote ${dir}/${name} (${samples.length} readings)`);
}

function clearSynthetic(dir) {
  const abs = join(ROOT, dir);
  mkdirSync(abs, { recursive: true });
  for (const f of readdirSync(abs)) if (f.startsWith('synthetic-') && f.endsWith('.ndjson')) rmSync(join(abs, f));
}

// Repeatability: the card stands at the ruler distance plus a small placement error that differs per trial;
// the sensor adds a constant +6 mm offset and Gaussian noise (1.5 mm + 0.6 % of range); 3 % "no target".
const REPEAT_DIR = 'experiments/engineering.repeatability-vs-distance/fixtures';
clearSynthetic(REPEAT_DIR);
[100, 300, 600].forEach((ruler, di) => {
  for (let trial = 1; trial <= 3; trial++) {
    const seed = 4000 + di * 10 + trial;
    const r = rng(seed);
    const placement = Math.round(r.gauss() * 1.0 * 10) / 10;
    const noise = 1.5 + 0.006 * ruler;
    const samples = times(r).map((t) => [t, r.uniform() < 0.03 ? NO_TARGET : Math.round(ruler + placement + 6 + r.gauss() * noise)]);
    writeFixture(REPEAT_DIR, `synthetic-static-${ruler}mm-trial${trial}.ndjson`, {
      source: 'synthetic-fixture', label: LABEL, generator: GENERATOR, channel: 'tof.min_distance',
      model: 'reading = ruler distance + placement error + 6 mm sensor offset + Gaussian noise sd 1.5 mm + 0.6 % of range; 3 % of readings are 32767 (no target)',
      params: { rateHz: RATE_HZ, durationS: DURATION_S, seed },
      truth: { rulerDistance_mm: ruler, placementError_mm: placement, sensorOffset_mm: 6, expectedBias_mm: +(placement + 6).toFixed(1), noiseSd_mm: +noise.toFixed(2) },
      timing: TIMING,
    }, samples);
  }
});

// Target angle: a card tilted about a vertical axis through the point straight ahead. The nearest point of a
// large flat card is its perpendicular foot, D*cos(tilt), while that foot lies inside the view (half-angle
// 22.5 deg); beyond that the nearest visible point is on the edge of the view, D*cos(tilt)/cos(tilt - 22.5 deg).
// This is the geometry the lesson asks students to discover; the real sensor's zones blur it further.
const ANGLE_DIR = 'experiments/engineering.target-angle/fixtures';
clearSynthetic(ANGLE_DIR);
const HALF = (22.5 * Math.PI) / 180;
[0, 30, 60].forEach((tiltDeg, ai) => {
  for (let trial = 1; trial <= 2; trial++) {
    const seed = 5000 + ai * 10 + trial;
    const r = rng(seed);
    const D = 300;
    const a = (tiltDeg * Math.PI) / 180;
    const nearest = a <= HALF ? D * Math.cos(a) : (D * Math.cos(a)) / Math.cos(a - HALF);
    const noise = 1.5 + 0.006 * nearest + 0.03 * tiltDeg;
    const dropout = 0.02 + 0.002 * tiltDeg;
    const samples = times(r).map((t) => [t, r.uniform() < dropout ? NO_TARGET : Math.round(nearest + 6 + r.gauss() * noise)]);
    writeFixture(ANGLE_DIR, `synthetic-tilt-${tiltDeg}deg-trial${trial}.ndjson`, {
      source: 'synthetic-fixture', label: LABEL, generator: GENERATOR, channel: 'tof.min_distance',
      model: 'reading = geometric nearest point of a large tilted card within a 22.5 deg half-angle view + 6 mm offset + Gaussian noise; more spread and dropouts at larger tilt',
      params: { rateHz: RATE_HZ, durationS: DURATION_S, seed },
      truth: { tilt_deg: tiltDeg, axisDistance_mm: D, geometricNearest_mm: +nearest.toFixed(1), sensorOffset_mm: 6 },
      timing: TIMING,
    }, samples);
  }
});
