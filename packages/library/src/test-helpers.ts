/** Shared fixtures for the library tests. */
import { unzipSync, zipSync, type Zippable, type ZipAttributes } from 'fflate';
import { parse } from 'yaml';
import { ExperimentManifest } from '@together/protocol';
import { computePackageHash, type PackageMeta } from './archive.js';
import { classifyPath, META_FILE } from './format.js';
import { sha256Hex } from './sha256.js';

export const MANIFEST_YAML = `schema: together.experiment/0.1
id: kinematics.distance-basics
version: 1.2.0
title: How far is it?
summary: Students measure the distance to an object and compare it with a ruler.
family: kinematics
learning:
  question: Does the sensor agree with the ruler?
  objective: Explain what a time-of-flight sensor measures.
  mode: guided
  durationMin: { value: 30, basis: estimated }
apparatus:
  objects: [Atech board with distance sensor, ruler]
  requires:
    - id: range
      accepts: [tof.min_distance]
      minRateHz: 5
      why: Distance from the sensor to the nearest target.
  setup:
    - id: mount
      text: Fix the board so the sensor window faces the target area.
    - id: target
      text: Place a book 200 mm in front of the sensor.
variables:
  - id: distance
    label: Distance to target
    quantity: length
    unit: mm
    role: observed
    source: { kind: channel, capability: tof.min_distance }
acquisition:
  trials: { conditions: [], repeats: 3 }
  durationS: 10
  minRateHz: 5
analysis:
  - id: summary
    op: robust_summary
    inputs: { signal: var:distance }
    params: { trim: 0.1 }
visualization:
  scene: sensor-bench
  plots:
    - { id: raw, title: Distance over time, kind: timeseries, x: t, y: [var:distance] }
    - { id: hist, title: Spread, kind: bar, x: bin, y: [node:summary] }
learner:
  prompts: [What do you expect the sensor to read?]
safety:
  scope: Passive sensing of ordinary objects on a table.
  supervision: teacher-present
provenance:
  authors: [A. Teacher]
  license: CC-BY-4.0
status:
  validation: hardware-tested
  hardwareTested:
    - { configurationHash: abc123, boardId: atech-10-medium, date: 2026-12-04, evidence: runs/2026-12-04.json }
  reviewedBy:
    - { role: physics teacher, date: 2026-12-04, note: Works as described. }
`;

export const manifestObject = (): ExperimentManifest => ExperimentManifest.parse(parse(MANIFEST_YAML));

export const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);

export const packageFiles = (): Record<string, Uint8Array | string> => ({
  'experiment.yaml': MANIFEST_YAML,
  'README.md': '# How far is it?\n\nMeasure a distance two ways.\n',
  'content/teacher-notes.md': '# Teacher notes\n\nExpect readings within 10 mm.\n',
  'content/sv/elevblad.md': '# Hur långt är det?\n\nMät avståndet.\n',
  'fixtures/recorded/static.ndjson': '{"host_t":0.02,"seq":1,"packet":{"type":"event"}}\n',
  'fixtures/synthetic-ramp.csv': 't,distance_mm\n0,200\n0.1,201\n',
  'assets/setup.png': PNG,
});

/**
 * Re-zips an archive after `mutate` edits its files. With `resign`, together-package.json is
 * rewritten with correct checksums so only the targeted check can fail.
 */
export function forge(
  archive: Uint8Array,
  mutate: (files: Record<string, Uint8Array>, meta: PackageMeta) => void,
  { resign = true, attrs = {} as Record<string, ZipAttributes> } = {},
): Uint8Array {
  const files = unzipSync(archive);
  const meta = JSON.parse(new TextDecoder().decode(files[META_FILE]!)) as PackageMeta;
  delete files[META_FILE];
  mutate(files, meta);
  if (resign) {
    meta.files = Object.keys(files).sort().map((path) => ({
      path,
      size: files[path]!.length,
      sha256: sha256Hex(files[path]!),
      kind: classifyPath(path) ?? 'asset',
    }));
    meta.packageHash = computePackageHash(meta.files);
  }
  const zippable: Zippable = { [META_FILE]: new TextEncoder().encode(JSON.stringify(meta)) };
  for (const [path, data] of Object.entries(files)) zippable[path] = [data, attrs[path] ?? {}];
  return zipSync(zippable);
}
