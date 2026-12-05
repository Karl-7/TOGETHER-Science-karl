/**
 * Referee: hostile packages, SVG assets, JSON imports and code smuggled into manifests. Complements
 * library.test.ts (which covers the basic traversal, script and checksum cases) with the variants an
 * attacker tries next. Each hostile archive starts from the genuine hero package with one attack applied.
 */
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { deflateSync, unzipSync, zipSync, type Zippable } from 'fflate';
import { checkFile, packExperiment, parseJsonSafely, svgProblem, unpackExperiment, unsafePathReason } from '@together/library';
import { compile, parseManifest } from '@together/compiler';
import { checkRunBundle, createRunBundle, RunManager, buildProfile } from '@together/runtime';
import { HERO, REGISTRY, ROOT, devStation, read } from './helpers';

type Files = Record<string, Uint8Array>;
const enc = new TextEncoder();
const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');

function heroFiles(): Files {
  const base = join(ROOT, 'experiments', HERO);
  const out: Files = {};
  const walk = (rel: string) => {
    for (const name of readdirSync(join(base, rel))) {
      const r = rel ? `${rel}/${name}` : name;
      if (statSync(join(base, r)).isDirectory()) walk(r);
      else out[r] = new Uint8Array(readFileSync(join(base, r)));
    }
  };
  walk('');
  return out;
}

let genuine: Uint8Array;
let meta: any;
beforeAll(async () => {
  const packed = await packExperiment(heroFiles(), { packedAt: '2026-12-05T00:00:00Z' });
  genuine = packed.archive;
  meta = packed.meta;
});

/** Re-zip with freshly computed checksums, so the attack is the only thing wrong. */
function rebuild(files: Files, metaPatch?: (m: any) => void): Uint8Array {
  const entries = Object.keys(files).sort().map((path) => ({ path, size: files[path]!.length, sha256: sha(files[path]!), kind: meta.files.find((f: any) => f.path === path)?.kind ?? 'content' }));
  const lines = entries.map((e) => `${e.path}\0${e.sha256}\n`).join('');
  const m = { ...structuredClone(meta), files: entries, packageHash: sha(enc.encode(lines)) };
  metaPatch?.(m);
  const z: Zippable = { 'together-package.json': enc.encode(JSON.stringify(m)) };
  for (const [p, b] of Object.entries(files)) z[p] = b;
  return zipSync(z);
}
const contents = (): Files => { const all = unzipSync(genuine); delete all['together-package.json']; return all; };

async function rejected(bytes: Uint8Array) {
  const r = await unpackExperiment(bytes);
  expect(r.ok).toBe(false);
  expect(Object.keys(r.files)).toEqual([]);
  return r.diagnostics.filter((d) => d.severity === 'error').map((d) => d.code);
}

/** Locates the central-directory record of `name` so a test can lie about its fields. */
function centralRecord(zip: Uint8Array, name: string): number {
  const dv = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  for (let i = 0; i < zip.length - 46; i++) {
    if (dv.getUint32(i, true) !== 0x02014b50) continue;
    const len = dv.getUint16(i + 28, true);
    if (new TextDecoder().decode(zip.subarray(i + 46, i + 46 + len)) === name) return i;
  }
  throw new Error(`no central record for ${name}`);
}

afterEach(() => {
  // Nothing in this file may leave the global prototype changed.
  expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  expect(Object.prototype.hasOwnProperty.call(Object.prototype, 'polluted')).toBe(false);
});

describe('zip-slip and name tricks beyond the basic cases', () => {
  const names = [
    'content/./notes.md', 'content//notes.md', 'content/..%2fnotes.md', 'content/%2e%2e/notes.md', 'content/․․/notes.md',
    'content/．．/notes.md', 'content\\..\\notes.md', 'content/..\u0000/notes.md','content/.hidden.md',
    'content/__proto__/notes.md', 'content/constructor/x.md', 'file:///etc/passwd', 'C:notes.md', '\\\\server\\share\\x.md',
    'content/' + 'a'.repeat(260) + '.md',
  ];
  it.each(names)('unsafePathReason refuses %j', (name) => {
    expect(unsafePathReason(name)).not.toBeNull();
  });

  it('an archive whose entry name is a traversal variant is rejected as a whole', async () => {
    for (const name of ['content/%2e%2e/notes.md', 'content/．．/notes.md', 'content/./notes.md']) {
      const files = contents();
      files[name] = enc.encode('# hello');
      const codes = await rejected(rebuild(files));
      expect(codes, name).toContain('UNSAFE_PATH');
    }
  });

  it('a central directory that claims zip64 is refused before reading entries', async () => {
    const z = new Uint8Array(genuine);
    const dv = new DataView(z.buffer);
    for (let i = z.length - 22; i >= 0; i--) if (dv.getUint32(i, true) === 0x06054b50) { dv.setUint16(i + 10, 0xffff, true); break; }
    expect(await rejected(z)).toContain('NOT_A_PACKAGE');
  });
});

describe('oversized archives', () => {
  it('a file above the archive limit is refused without being parsed', async () => {
    const big = new Uint8Array(34 * 1024 * 1024);
    big.set(genuine, 0);
    const t0 = performance.now();
    expect(await rejected(big)).toContain('PACKAGE_TOO_LARGE');
    expect(performance.now() - t0).toBeLessThan(500);
  });

  it('more entries than the file limit are refused', async () => {
    const files = contents();
    for (let i = 0; i < 300; i++) files[`content/n${i}.md`] = enc.encode(`# ${i}`);
    expect(await rejected(rebuild(files))).toContain('TOO_MANY_FILES');
  });

  it('an entry that declares a huge size is refused before inflation', async () => {
    const z = new Uint8Array(genuine);
    const rec = centralRecord(z, 'experiment.yaml');
    new DataView(z.buffer).setUint32(rec + 24, 900 * 1024 * 1024, true);
    const codes = await rejected(z);
    expect(codes.some((c) => ['FILE_TOO_LARGE', 'PACKAGE_TOO_LARGE', 'COMPRESSION_BOMB'].includes(c))).toBe(true);
  });

  // FINDINGS runtime: the ratio check only runs for entries declared above 64 KiB, and inflation writes into a
  // buffer of the declared size while fflate keeps decoding the whole stream. An entry that declares 50 bytes
  // but carries ~256 KiB of deflate data costs ~0.4 s of main-thread decoding here (256 MiB of output); a
  // 32 MiB archive scales to tens of seconds. Expected: refuse compressed data larger than its declared size
  // could need (deflate never expands by more than a few bytes per block), before inflating.
  it('an entry whose compressed data is far larger than its declared size is refused before inflation', async () => {
    const bomb = deflateSync(new Uint8Array(256 * 1024 * 1024), { level: 9 });
    const z = zipSync({ 'together-package.json': enc.encode(JSON.stringify(meta)), 'experiment.yaml': [new Uint8Array(1), { level: 0 }] as any });
    // Splice the bomb in as the manifest entry's data: method 8, declared size 50.
    const parts = unzipSync(z);
    expect(parts['experiment.yaml']).toBeTruthy();
    const crafted = craftZip([{ name: 'together-package.json', data: enc.encode(JSON.stringify(meta)), method: 0, size: JSON.stringify(meta).length }, { name: 'experiment.yaml', data: bomb, method: 8, size: 50 }]);
    const t0 = performance.now();
    const codes = await rejected(crafted);
    const ms = performance.now() - t0;
    expect(codes.some((c) => ['COMPRESSION_BOMB', 'FILE_TOO_LARGE', 'NOT_A_PACKAGE'].includes(c)), codes.join(',')).toBe(true);
    expect(ms).toBeLessThan(100);
  });
});

/** Minimal zip writer that lets a test declare any size for an entry (CRC left zero: the product does not check it). */
function craftZip(entries: { name: string; data: Uint8Array; method: 0 | 8; size: number }[]): Uint8Array {
  const chunks: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const e of entries) {
    const name = enc.encode(e.name);
    const lh = new Uint8Array(30 + name.length);
    const dv = new DataView(lh.buffer);
    dv.setUint32(0, 0x04034b50, true); dv.setUint16(4, 20, true); dv.setUint16(8, e.method, true);
    dv.setUint32(18, e.data.length, true); dv.setUint32(22, e.size, true); dv.setUint16(26, name.length, true);
    lh.set(name, 30);
    const ch = new Uint8Array(46 + name.length);
    const cv = new DataView(ch.buffer);
    cv.setUint32(0, 0x02014b50, true); cv.setUint16(4, 20, true); cv.setUint16(6, 20, true); cv.setUint16(10, e.method, true);
    cv.setUint32(20, e.data.length, true); cv.setUint32(24, e.size, true); cv.setUint16(28, name.length, true); cv.setUint32(42, offset, true);
    ch.set(name, 46);
    chunks.push(lh, e.data);
    central.push(ch);
    offset += lh.length + e.data.length;
  }
  const cdSize = central.reduce((n, c) => n + c.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true); ev.setUint16(8, entries.length, true); ev.setUint16(10, entries.length, true);
  ev.setUint32(12, cdSize, true); ev.setUint32(16, offset, true);
  const all = [...chunks, ...central, eocd];
  const out = new Uint8Array(all.reduce((n, c) => n + c.length, 0));
  let p = 0;
  for (const c of all) { out.set(c, p); p += c.length; }
  return out;
}

describe('malicious SVG assets', () => {
  const svg = (body: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">${body}</svg>`;
  const hostile: [string, string][] = [
    ['script element', svg('<script>alert(1)</script>')],
    ['namespaced script', svg('<svg:script>alert(1)</svg:script>')],
    ['foreignObject with HTML', svg('<foreignObject width="10" height="10"><div xmlns="http://www.w3.org/1999/xhtml">x</div></foreignObject>')],
    ['external <use href>', svg('<use href="https://evil.example/x.svg#a"/>')],
    ['xlink:href on an allowed element', svg('<linearGradient id="g" xlink:href="https://evil.example/g.svg#x"/>')],
    ['href on an allowed element', svg('<rect href="javascript:alert(1)" width="1" height="1"/>')],
    ['<image> with remote href', svg('<image href="https://evil.example/track.png"/>')],
    ['<a> link', svg('<a href="https://evil.example"><text>x</text></a>')],
    ['animate rewriting href', svg('<animate attributeName="href" to="javascript:alert(1)"/>')],
    ['set element', svg('<set attributeName="onclick" to="alert(1)"/>')],
    ['style element with @import', svg('<style>@import url(https://evil.example/x.css);</style>')],
    ['remote paint server', svg('<rect fill="url(https://evil.example/p.svg#p)" width="1" height="1"/>')],
    ['protocol-relative paint server', svg('<rect fill="url(//evil.example/p#p)" width="1" height="1"/>')],
    ['entity-encoded url(', svg('<rect fill="&#117;&#114;&#108;(https://evil.example/p#p)" width="1" height="1"/>')],
    ['style attribute url()', svg('<rect style="fill:url(https://evil.example/p#p)" width="1" height="1"/>')],
    ['event handler', svg('<rect onclick="alert(1)" width="1" height="1"/>')],
    ['event handler, odd case', svg('<rect OnMouseOver="alert(1)" width="1" height="1"/>')],
    ['unquoted handler', '<svg onload=alert(1)></svg>'],
    ['DOCTYPE with entity', '<!DOCTYPE svg [<!ENTITY x "y">]>' + svg('<text>&x;</text>')],
    ['CDATA section', svg('<text><![CDATA[<script>alert(1)</script>]]></text>')],
    ['xml:base', svg('<g xml:base="https://evil.example/"><rect width="1" height="1"/></g>')],
    ['iframe', svg('<iframe src="https://evil.example"></iframe>')],
    ['javascript in an entity-encoded attribute', svg('<rect fill="java&#115;cript:alert(1)" width="1" height="1"/>')],
  ];
  it.each(hostile)('%s is refused', (_label, text) => {
    expect(svgProblem(text)).not.toBeNull();
    const diags = checkFile('assets/drawing.svg', enc.encode(text));
    expect(diags.some((d) => d.severity === 'error')).toBe(true);
  });

  it('a plain drawing with a local gradient is accepted (control)', () => {
    const ok = svg('<defs><linearGradient id="g"><stop offset="0" stop-color="#000"/></linearGradient></defs><rect fill="url(#g)" width="5" height="5"/><text x="1" y="9">L &amp; T</text>');
    expect(svgProblem(ok)).toBeNull();
  });

  // FINDINGS runtime: decodeEntities checks named entities with `ref in NAMED_ENTITIES` on a plain object,
  // so &constructor; / &toString; count as known entities. Browsers reject them (undefined entity, the file
  // fails to render); the checker should refuse them as unknown entities.
  it.each(['&constructor;', '&toString;', '&__proto__;'])('the inherited-name entity %s is refused as unknown', (ent) => {
    expect(svgProblem(svg(`<text x="${ent}">a</text>`))).toMatch(/entity/);
  });
});

describe('prototype pollution through imported JSON', () => {
  const payloads = [
    '{"__proto__": {"polluted": true}}',
    '{"a": {"b": [{"__proto__": {"polluted": true}}]}}',
    '{"constructor": {"prototype": {"polluted": true}}}',
    '{"\\u005f_proto__": {"polluted": true}}',
    '{"x": {"prototype": 1}}',
  ];
  it.each(payloads)('parseJsonSafely refuses %s', (text) => {
    const r = parseJsonSafely(text);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.code).toBe('PROTOTYPE_KEY');
  });

  it('deeply nested JSON is refused without a stack overflow', () => {
    const deep = '['.repeat(5000) + ']'.repeat(5000);
    const r = parseJsonSafely(deep);
    expect(r.ok).toBe(false);
  });

  it('a manifest with __proto__ / constructor keys does not pollute and does not smuggle the keys through', () => {
    const base = read(`experiments/${HERO}/experiment.yaml`);
    for (const extra of ['__proto__:\n  polluted: true\n', 'constructor:\n  prototype:\n    polluted: true\n', 'learning:\n  __proto__:\n    polluted: true\n']) {
      const r = parseManifest(base + '\n' + extra);
      expect(({} as any).polluted).toBeUndefined();
      if (r.manifest) {
        expect(Object.prototype.hasOwnProperty.call(r.manifest, '__proto__')).toBe(false);
        expect(Object.getPrototypeOf(r.manifest)).toBe(Object.prototype);
        expect((r.manifest as any).polluted).toBeUndefined();
      }
    }
  });

  it('a package whose metadata carries __proto__ keys leaves the prototype untouched', async () => {
    const bytes = rebuild(contents(), (m) => { (m as any)['__proto__'] = { polluted: true }; });
    // JSON.stringify drops a real __proto__ assignment, so write the raw key by hand.
    const files = unzipSync(bytes);
    files['together-package.json'] = enc.encode(new TextDecoder().decode(files['together-package.json']!).replace(/^\{/, '{"__proto__":{"polluted":true},'));
    await unpackExperiment(zipSync(files));
    expect(({} as any).polluted).toBeUndefined();
  });

  it('a run file with prototype keys never reaches the run checker', () => {
    const text = JSON.stringify({ format: 'together.run/0.1', run: {}, samples: [] }).replace('"run":{}', '"run":{"__proto__":{"polluted":true}}');
    const parsed = parseJsonSafely(text);
    expect(parsed.ok).toBe(false);
  });
});

describe('code smuggled into manifests', () => {
  const base = read(`experiments/${HERO}/experiment.yaml`);

  it('YAML language tags (!!js/function, !!python/object) never produce executable values', () => {
    for (const tag of ['!!js/function "function(){ globalThis.pwned = 1 }"', '!!js/undefined ""', '!!python/object/apply:os.system ["calc"]']) {
      const r = parseManifest(base.replace(/^title: .*$/m, `title: ${tag}`));
      expect((globalThis as any).pwned).toBeUndefined();
      if (r.manifest) expect(typeof r.manifest.title).toBe('string');
    }
  });

  it('an analysis step naming a non-vetted operator is refused at compile time', () => {
    const swapped = base.replace('op: residual', 'op: eval');
    const r = parseManifest(swapped);
    const report = r.manifest ? compile(r.manifest, { station: devStation(), registry: REGISTRY }) : undefined;
    const codes = [...r.diagnostics, ...(report?.diagnostics ?? [])].filter((d) => d.severity === 'error').map((d) => d.code);
    expect(codes.length, 'eval as an operator must be an error').toBeGreaterThan(0);
  });

  it('a model expression with property access or calls into globals does not parse', () => {
    for (const expr of ['constructor.constructor("return process")()', 'globalThis.process.exit(1)', 'import("fs")', 'require("child_process")', '2*pi*sqrt(L/g); fetch("//evil")']) {
      const r = parseManifest(base.replace('expression: 2*pi*sqrt(L/g)', `expression: '${expr.replace(/'/g, "''")}'`));
      const report = r.manifest ? compile(r.manifest, { station: devStation(), registry: REGISTRY }) : undefined;
      const errors = [...r.diagnostics, ...(report?.diagnostics ?? [])].filter((d) => d.severity === 'error');
      expect(errors.length, expr).toBeGreaterThan(0);
    }
  });

  it('a package carrying code under an allowed name is refused by content, not just extension', () => {
    for (const [path, body] of [['content/notes.md', '<img src=x onerror="alert(1)">'], ['assets/model.gltf', '{"asset":{"version":"2.0"},"x":"<script>alert(1)</script>"}'], ['fixtures/recorded/run.ndjson', '#!/bin/sh\nrm -rf /']] as const) {
      const d = checkFile(path, enc.encode(body));
      expect(d.some((x) => x.severity === 'error'), path).toBe(true);
    }
  });
});

describe('run files: evidence cannot be forged', () => {
  function bundle() {
    let n = 0;
    const station = buildProfile({ stationId: 's1', label: 'Bench', transport: 'bridge-ws' });
    const manifest = parseManifest(read(`experiments/${HERO}/experiment.yaml`)).manifest!;
    const report = compile(manifest, { station: devStation(), registry: REGISTRY });
    const rm = new RunManager({ id: () => `ref${++n}`, clock: () => new Date('2026-12-05T01:00:00Z') });
    rm.createRun({ manifest, report, station, source: 'physical-recorded' });
    rm.startTrial({ conditions: { length: 0.5 } });
    const sample = (t: number, value: number, seq: number) => ({ stationId: 's1', channelId: 'tof.min_distance', t, clockDomain: 'host-monotonic' as const, value, unit: 'mm', source: 'physical-recorded' as const, quality: ['ok' as const], seq });
    rm.ingest([sample(0, 300, 1), sample(0.04, 290, 2), sample(0.08, 280, 3)]);
    rm.stopTrial();
    rm.finish();
    return JSON.parse(JSON.stringify(createRunBundle(rm.record!, rm.samples())));
  }

  it('the run checker accepts the genuine file and refuses an edited sample (control)', () => {
    expect(checkRunBundle(bundle()).ok).toBe(true);
    const b = bundle();
    b.samples[1].value = 150;
    expect(checkRunBundle(b)).toMatchObject({ ok: false, code: 'checksum' });
  });

  it('a recorded file cannot be relabelled as live data', () => {
    const b = bundle();
    b.run.source = 'physical-live';
    for (const s of b.samples) s.source = 'physical-live';
    expect(checkRunBundle(b).ok).toBe(false);
  });
});
