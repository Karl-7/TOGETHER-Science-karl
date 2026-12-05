// Validate every labs/*.json: valid LabSpec, filename equals id, ids unique.
// Usage: npm run lab:validate
import { readdir, readFile } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateLabSpec } from '../packages/labspec/src/index.ts';

const dir = join(dirname(fileURLToPath(import.meta.url)), '..', 'labs');
const files = (await readdir(dir)).filter((f) => f.endsWith('.json')).sort();
const seen = new Map();
let failed = 0;
for (const f of files) {
  const errors = [];
  let json;
  try {
    json = JSON.parse(await readFile(join(dir, f), 'utf8'));
  } catch (e) {
    errors.push(`not valid JSON: ${e.message}`);
  }
  if (json !== undefined) {
    const r = validateLabSpec(json);
    if (!r.ok) errors.push(...r.errors);
    const id = json && json.id;
    if (id !== f.replace(/\.json$/, '')) errors.push(`filename must equal id (id is "${id}")`);
    if (seen.has(id)) errors.push(`duplicate id, also in ${seen.get(id)}`);
    else seen.set(id, f);
  }
  if (errors.length) {
    failed++;
    console.error(`FAIL labs/${f}`);
    for (const e of errors) console.error(`  - ${e}`);
  } else console.log(`ok   labs/${f}`);
}
console.log(`\n${files.length - failed}/${files.length} labs valid.`);
process.exit(failed ? 1 : 0);
