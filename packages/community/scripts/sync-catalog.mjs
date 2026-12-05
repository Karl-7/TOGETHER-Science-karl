#!/usr/bin/env node
// Writes packages/community/src/catalog.generated.json: the ids of the featured labs (labs/*.json) and the
// starter-pack experiences (apps/web/src/experiences/<id>/entry.ts), so the server can keep shared star counts
// for exactly those. The community tests fail while the file is out of date.
// Usage: node packages/community/scripts/sync-catalog.mjs
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const out = `${root}packages/community/src/catalog.generated.json`;

/** The catalog as it should be, read from the repo. */
export function readCatalog() {
  const featured = readdirSync(`${root}labs`)
    .filter((f) => f.endsWith('.json'))
    .map((f) => {
      try {
        const id = JSON.parse(readFileSync(`${root}labs/${f}`, 'utf8')).id;
        return typeof id === 'string' ? id : f.slice(0, -5);
      } catch {
        return f.slice(0, -5);
      }
    });
  const dir = `${root}apps/web/src/experiences`;
  const starter = readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && !d.name.startsWith('_') && (existsSync(`${dir}/${d.name}/entry.ts`) || existsSync(`${dir}/${d.name}/entry.tsx`)))
    .map((d) => {
      const meta = `${dir}/${d.name}/meta.ts`;
      const m = existsSync(meta) ? readFileSync(meta, 'utf8').match(/\bid:\s*['"]([a-z0-9-]+)['"]/) : null;
      return m ? m[1] : d.name;
    });
  const clean = (ids) => [...new Set(ids)].filter((id) => /^[a-z0-9][a-z0-9-]{0,79}$/.test(id)).sort();
  return { featured: clean(featured), starter: clean(starter) };
}

export function syncCatalog() {
  const next = `${JSON.stringify(readCatalog(), null, 2)}\n`;
  const prev = existsSync(out) ? readFileSync(out, 'utf8') : '';
  if (prev === next) return false;
  writeFileSync(out, next);
  return true;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  console.log(syncCatalog() ? 'packages/community/src/catalog.generated.json updated' : 'catalog up to date');
}
