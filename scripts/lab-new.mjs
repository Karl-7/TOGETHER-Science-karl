// Write a minimal valid lab template. Usage: npm run lab:new -- <id> "<title>"
import { writeFile, access } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateLabSpec } from '../packages/labspec/src/index.ts';

const [id, title] = process.argv.slice(2);
if (!id || !title || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(id)) {
  console.error('Usage: npm run lab:new -- <id> "<title>"   (id: lowercase letters, digits, hyphens)');
  process.exit(1);
}
const file = join(dirname(fileURLToPath(import.meta.url)), '..', 'labs', `${id}.json`);
try { await access(file); console.error(`labs/${id}.json already exists`); process.exit(1); } catch {}
const spec = {
  version: 1, id, title,
  summary: 'Move your hand and watch the ball follow it.',
  topic: 'other',
  input: { kind: 'distance', label: 'Hand distance', min: 5, max: 60, unit: 'cm' },
  controls: [{ id: 'size', label: 'Ball size', min: 2, max: 10, step: 0.5, value: 5 }],
  variables: [{ id: 'pos', label: 'Position', expr: 'lerp(10, 90, clamp((input - 5) / 55, 0, 1))' }],
  scene: { background: 'lab', objects: [{ type: 'body', shape: 'circle', x: 'pos', y: '31', w: 'size', h: 'size', color: 'blue' }] },
  readouts: [{ label: 'Position', expr: 'pos', digits: 0 }],
  why: 'Explain the science here in a few sentences.',
  facts: [],
};
const r = validateLabSpec(spec);
if (!r.ok) { console.error(r.errors.join('\n')); process.exit(1); }
await writeFile(file, JSON.stringify(spec, null, 2) + '\n');
console.log(`Wrote labs/${id}.json. Edit it, then run npm run lab:validate.`);
