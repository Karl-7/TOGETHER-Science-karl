// The server-side module registry must be exactly what registry/modules describes.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { ModuleDescriptor } from '@together/protocol';
import { MODULE_REGISTRY } from './registry';
import { renderRegistry } from '../scripts/sync-registry.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const modulesDir = path.join(root, 'registry', 'modules');
const generatedFile = path.join(root, 'packages', 'authoring', 'src', 'modules.generated.json');
const FIX = 'run npm run registry:sync -w @together/authoring';

/** Descriptors deliberately left out of compiles, with the reason. Empty: every descriptor must validate. */
const SKIPPED: Record<string, string> = {};

describe('module registry', () => {
  it('modules.generated.json matches registry/modules', () => {
    const onDisk = readFileSync(generatedFile, 'utf8').replace(/\r\n/g, '\n');
    expect(onDisk === renderRegistry(modulesDir), `modules.generated.json is out of date: ${FIX}`).toBe(true);
  });

  it('registry/index.json and registry/modules list the same modules', () => {
    const index = JSON.parse(readFileSync(path.join(root, 'registry', 'index.json'), 'utf8')) as { modules: { id: string; file: string }[] };
    const files = readdirSync(modulesDir).filter((f) => f.endsWith('.json'));
    const fileIds = files.map((f) => (JSON.parse(readFileSync(path.join(modulesDir, f), 'utf8')) as { id: string }).id).sort();
    const indexIds = index.modules.map((m) => m.id).sort();
    expect(indexIds, 'every module in registry/index.json needs a descriptor file, and every descriptor an index entry').toEqual(fileIds);
    for (const m of index.modules) expect(existsSync(path.join(root, 'registry', m.file)), `${m.file} named in registry/index.json`).toBe(true);
  });

  it('every generated descriptor validates and reaches MODULE_REGISTRY', () => {
    const raw = JSON.parse(readFileSync(generatedFile, 'utf8')) as { id: string }[];
    for (const d of raw) {
      if (SKIPPED[d.id]) continue;
      const r = ModuleDescriptor.safeParse(d);
      expect(r.success, `${d.id}: ${r.success ? '' : r.error.issues[0]?.message}`).toBe(true);
    }
    expect(MODULE_REGISTRY.map((m) => m.id).sort()).toEqual(raw.map((d) => d.id).filter((id) => !SKIPPED[id]).sort());
  });
});
