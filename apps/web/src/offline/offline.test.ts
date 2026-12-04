import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { entryVersion } from './register';
import { companionPaths, libraryPath } from './packages';

type Crawl = (text: string, withSiblings: boolean) => Set<string>;

/** Load public/sw.js in a sandbox and return its asset crawler and handlers. */
function loadWorker(v = 'index-abc12345') {
  const handlers: Record<string, unknown> = {};
  const self = { location: { href: `http://localhost/sw.js?v=${v}`, origin: 'http://localhost' }, addEventListener: (t: string, h: unknown) => (handlers[t] = h) };
  const ctx = vm.createContext({ self, URL, Set, RegExp });
  vm.runInContext(readFileSync(fileURLToPath(new URL('../../public/sw.js', import.meta.url)), 'utf8'), ctx);
  return { crawl: ctx.referencedAssets as Crawl, handlers, ctx };
}

describe('service worker asset crawl', () => {
  const { crawl, handlers, ctx } = loadWorker();

  it('reads the entry files from the built index.html', () => {
    const html = '<script type="module" crossorigin src="/assets/index-22wGdtfA.js"></script>\n<link rel="stylesheet" crossorigin href="/assets/index-cqnEWZDL.css">';
    expect([...crawl(html, false)].sort()).toEqual(['/assets/index-22wGdtfA.js', '/assets/index-cqnEWZDL.css']);
  });

  it('follows lazy chunks, preload maps and hashed siblings, but not source maps or source paths', () => {
    const js = [
      'm.f=["assets/Home-DUlEQbBJ.js","assets/LabPage-AH7KMFFW.css"]',
      'import("./LabPage-C1ya1328.js")',
      'import("./experiment-6Vm-hfjP.js")',
      '"/assets/2026-12-04-feed-rate-Cws7vgnT.json"',
      '//# sourceMappingURL=index-22wGdtfA.js.map',
      '"../../../../registry/modules/aht20.json"',
      'require("./helpers.js")',
    ].join(';');
    expect([...crawl(js, true)].sort()).toEqual([
      '/assets/2026-12-04-feed-rate-Cws7vgnT.json',
      '/assets/Home-DUlEQbBJ.js',
      '/assets/LabPage-AH7KMFFW.css',
      '/assets/LabPage-C1ya1328.js',
      '/assets/experiment-6Vm-hfjP.js',
    ]);
  });

  it('names caches by build version and keeps the library cache across versions', () => {
    expect(vm.runInContext('SHELL_CACHE', ctx)).toBe('together-shell-index-abc12345');
    expect(vm.runInContext('LIBRARY_CACHE', ctx)).toBe('together-library-v1');
  });

  it('never answers /api requests', () => {
    let answered = false;
    const fetchHandler = handlers.fetch as (e: unknown) => void;
    fetchHandler({ request: { method: 'GET', url: 'http://localhost/api/author', mode: 'cors' }, respondWith: () => (answered = true) });
    expect(answered).toBe(false);
    fetchHandler({ request: { method: 'GET', url: 'http://localhost/assets/x-12345678.js', mode: 'cors' }, respondWith: (p: Promise<unknown>) => { answered = true; p.catch(() => {}); } });
    expect(answered).toBe(true);
  });
});

describe('offline helpers', () => {
  it('extracts the build version from the entry script', () => {
    expect(entryVersion('<script type="module" crossorigin src="/assets/index-22wGdtfA.js"></script>')).toBe('index-22wGdtfA');
    expect(entryVersion('<script type="module" src="/src/main.tsx"></script>')).toBeUndefined();
  });

  it('accepts only same-origin library paths', () => {
    const o = 'https://school.example';
    expect(libraryPath('library/mechanics.pendulum-period-1.0.0.tgpkg', o)).toBe('/library/mechanics.pendulum-period-1.0.0.tgpkg');
    expect(libraryPath('/library/index.json', o)).toBe('/library/index.json');
    expect(libraryPath('https://elsewhere.example/library/x.tgpkg', o)).toBeUndefined();
    expect(libraryPath('/assets/x.js', o)).toBeUndefined();
  });

  it('keeps the manifest beside a package', () => {
    expect(companionPaths('/library/a-1.0.0.tgpkg')).toEqual(['/library/a-1.0.0.tgpkg', '/library/a-1.0.0.json']);
    expect(companionPaths('/library/index.json')).toEqual(['/library/index.json']);
  });
});
