import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { execFileSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { connect } from 'node:net';
import { fileURLToPath } from 'node:url';

const r = (p: string) => fileURLToPath(new URL(p, import.meta.url));
const repoRoot = r('../..');

// --- 3D vendor chunks ----------------------------------------------------------------------------
// three.js and the React renderer for it are large and change far less often than the app's own scene
// code. Giving each its own chunk keeps their file names (and browser caches) stable across releases,
// lets them download in parallel, and keeps them out of everything that does not draw a scene.
const VENDOR_3D: Record<string, string> = {
  three: 'vendor-three',
  '@react-three/fiber': 'vendor-r3f',
  'react-reconciler': 'vendor-r3f',
  'its-fine': 'vendor-r3f',
  'react-use-measure': 'vendor-r3f',
  'suspend-react': 'vendor-r3f',
  '@react-three/drei': 'vendor-drei',
  'three-stdlib': 'vendor-drei',
  'camera-controls': 'vendor-drei',
  maath: 'vendor-drei',
  'three-mesh-bvh': 'vendor-drei',
  'troika-three-text': 'vendor-drei',
  'troika-three-utils': 'vendor-drei',
  'troika-worker-utils': 'vendor-drei',
  meshline: 'vendor-drei',
  'stats-gl': 'vendor-drei',
  'stats.js': 'vendor-drei',
  '@use-gesture/core': 'vendor-drei',
  '@use-gesture/react': 'vendor-drei',
  '@monogrid/gainmap-js': 'vendor-drei',
};

/** The installed package a module belongs to, from its first node_modules segment (nested copies stay with their parent). */
function packageOf(id: string): string | undefined {
  const path = id.replace(/\\/g, '/');
  const at = path.indexOf('/node_modules/');
  if (at < 0) return undefined;
  const parts = path.slice(at + '/node_modules/'.length).split('/');
  return parts[0].startsWith('@') ? `${parts[0]}/${parts[1]}` : parts[0];
}

// Libraries shared by every page and by the 3D chunks. Rollup copies any unassigned dependency of a
// manual chunk into that chunk, so without this group React (or the lazy-import preloader) would end
// up inside the 3D renderer's chunk and the first page would have to download it.
const VENDOR_CORE = new Set(['react', 'react-dom', 'scheduler', 'zustand', 'use-sync-external-store']);

function manualChunks(id: string): string | undefined {
  if (id.includes('vite/preload-helper') || id.includes('commonjsHelpers')) return 'vendor-core';
  const pkg = packageOf(id);
  if (!pkg) return undefined;
  if (VENDOR_CORE.has(pkg)) return 'vendor-core';
  return VENDOR_3D[pkg];
}

// --- Release plugin ------------------------------------------------------------------------------

interface BuildInfo {
  commit: string;
  commitFull: string | null;
  dirty: boolean;
  builtAt: string;
}

function git(args: string[]): string | null {
  try {
    return execFileSync('git', args, { cwd: repoRoot, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return null;
  }
}

/** The commit being built: the host's build variable when there is one, otherwise the local checkout. */
function buildInfo(): BuildInfo {
  const builtAt = process.env.SOURCE_DATE_EPOCH
    ? new Date(Number(process.env.SOURCE_DATE_EPOCH) * 1000).toISOString()
    : new Date().toISOString();
  const fromEnv = process.env.VERCEL_GIT_COMMIT_SHA || process.env.GITHUB_SHA;
  if (fromEnv) return { commit: fromEnv.slice(0, 7), commitFull: fromEnv, dirty: false, builtAt };
  const full = git(['rev-parse', 'HEAD']);
  if (!full) return { commit: 'unknown', commitFull: null, dirty: false, builtAt };
  const status = git(['status', '--porcelain', '--untracked-files=no']);
  return { commit: full.slice(0, 7), commitFull: full, dirty: !!status, builtAt };
}

const INLINE_SCRIPT = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;

/**
 * Production build steps that keep the deploy checkable and the Content-Security-Policy strict:
 * - Inline classic scripts in index.html (the theme bootstrap) move to a hashed file under /assets, so
 *   the policy can stay `script-src 'self'` with no hashes to keep in sync with index.html edits.
 * - The commit is written to /version.json and to `<meta name="build-commit">` in index.html.
 * - The build fails if the entry chunk would statically pull in a 3D vendor chunk.
 */
function release(): Plugin {
  let base = '/';
  return {
    name: 'together-release',
    apply: 'build',
    enforce: 'post',
    configResolved(config) {
      base = config.base;
    },
    generateBundle(_options, bundle) {
      const info = buildInfo();
      this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify(info, null, 2) + '\n' });

      const html = bundle['index.html'];
      if (html && html.type === 'asset') {
        let source = String(html.source);
        source = source.replace(INLINE_SCRIPT, (tag, attrs: string, body: string) => {
          if (/\bsrc\s*=/i.test(attrs)) return tag;
          const type = /\btype\s*=\s*["']?([^"'\s>]+)/i.exec(attrs)?.[1]?.toLowerCase();
          if (type && type !== 'text/javascript' && type !== 'application/javascript') return tag; // data blocks, modules
          const code = body.trim() + '\n';
          const hash = createHash('sha256').update(code).digest('base64url').replace(/[-_]/g, '').slice(0, 8);
          const fileName = `assets/boot-${hash}.js`;
          if (!bundle[fileName]) this.emitFile({ type: 'asset', fileName, source: code });
          return `<script src="${base}${fileName}"></script>`;
        });
        const meta = `<meta name="build-commit" content="${info.commit}${info.dirty ? '-dirty' : ''}" />`;
        source = source.replace(/<meta charset[^>]*>/i, (m) => `${m}\n    ${meta}`);
        html.source = source;
      }

      // Guard: nothing the first page needs may wait on three.js.
      const vendor = new Set(Object.values(VENDOR_3D));
      for (const chunk of Object.values(bundle)) {
        if (chunk.type !== 'chunk' || !chunk.isEntry) continue;
        const seen = new Set<string>();
        const walk = (file: string, trail: string[] = []) => {
          if (seen.has(file)) return;
          seen.add(file);
          const c = bundle[file];
          if (!c || c.type !== 'chunk') return;
          if (vendor.has(c.name)) this.error(`Entry ${chunk.fileName} statically imports 3D vendor chunk ${c.fileName} via ${[...trail, file].join(' > ')}; modules: ${Object.keys(c.modules).filter((m) => !/drei|three|r3f/.test(m)).slice(0, 8).join(', ')}`);
          c.imports.forEach((f) => walk(f, [...trail, file]));
        };
        walk(chunk.fileName);
      }
    },
  };
}

/**
 * Dev and preview servers only: `GET /__bridge-status` answers `{ "listening": boolean }` for the local
 * sensor bridge. A page served from this computer asks this before it opens the bridge socket
 * (src/state/bridgeAccess.ts), so it connects on its own when the bridge runs and logs no refused
 * connection when it does not. The check is a real WebSocket opening handshake, which the bridge treats
 * as an ordinary local client; a bare TCP connect would make it log a failed handshake.
 */
function bridgeStatus(): Plugin {
  let host = '127.0.0.1';
  let port = 8787;
  const handler = (_req: IncomingMessage, res: ServerResponse) => {
    const sock = connect({ host, port });
    let connected = false;
    let sent = false;
    const reply = (listening: boolean) => {
      if (sent) return;
      sent = true;
      sock.destroy();
      res.setHeader('Content-Type', 'application/json');
      res.setHeader('Cache-Control', 'no-store');
      res.end(JSON.stringify({ listening }));
    };
    sock.setTimeout(800, () => reply(connected));
    sock.once('connect', () => {
      connected = true;
      const key = randomBytes(16).toString('base64');
      sock.write(`GET / HTTP/1.1\r\nHost: ${host}:${port}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: ${key}\r\nSec-WebSocket-Version: 13\r\n\r\n`);
    });
    sock.once('data', () => reply(true));
    sock.once('error', () => reply(connected));
    sock.once('close', () => reply(connected));
  };
  return {
    name: 'together-bridge-status',
    configResolved(config) {
      try {
        const url = new URL(config.env.VITE_BRIDGE_URL || 'ws://127.0.0.1:8787');
        host = url.hostname.replace(/^\[|\]$/g, '');
        port = Number(url.port) || 8787;
      } catch {
        /* keep the default address */
      }
    },
    configureServer(server) {
      server.middlewares.use('/__bridge-status', handler);
    },
    configurePreviewServer(server) {
      server.middlewares.use('/__bridge-status', handler);
    },
  };
}

export default defineConfig({
  plugins: [react(), release(), bridgeStatus()],
  resolve: {
    alias: {
      '@together/protocol': r('../../packages/protocol/src/index.ts'),
      '@together/units': r('../../packages/units/src/index.ts'),
      '@together/operators': r('../../packages/operators/src/index.ts'),
      '@together/compiler': r('../../packages/compiler/src/index.ts'),
      '@together/runtime': r('../../packages/runtime/src/index.ts'),
      '@together/library': r('../../packages/library/src/index.ts'),
      '@together/planner': r('../../packages/planner/src/index.ts'),
      '@together/scene': r('../../packages/scene/src/index.ts'),
      '@together/discovery': r('../../packages/discovery/src/index.ts'),
      '@together/conformance': r('../../packages/conformance/src/index.ts'),
      '@together/authoring': r('../../packages/authoring/src/index.ts'),
      '@together/labspec': r('../../packages/labspec/src/index.ts'),
      '@together/labgen/plan': r('../../packages/labgen/src/plan/index.ts'),
    },
  },
  server: {
    proxy: { '/api': 'http://localhost:5190' },
    // Screenshots and recordings are written here while the app runs; watching them crashes the watcher on Windows.
    watch: { ignored: ['**/public/media/**', '**/docs/media/**', '**/evidence/**'] },
  },
  build: {
    outDir: 'dist',
    sourcemap: true,
    chunkSizeWarningLimit: 2000,
    // Evidence files are opened as links. Browsers refuse to open data: URLs in a new tab, so they always
    // stay real files instead of being inlined when small.
    assetsInlineLimit: (file) => (/[\\/]evidence[\\/]/.test(file) ? false : undefined),
    rollupOptions: { output: { manualChunks } },
  },
});
