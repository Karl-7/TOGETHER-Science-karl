import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

const r = (p: string) => fileURLToPath(new URL(p, import.meta.url));

export default defineConfig({
  plugins: [react()],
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
    },
  },
  server: {
    proxy: { '/api': 'http://localhost:5190' },
    // Screenshots and recordings are written here while the app runs; watching them crashes the watcher on Windows.
    watch: { ignored: ['**/public/media/**', '**/docs/media/**', '**/evidence/**'] },
  },
  build: { outDir: 'dist', sourcemap: true, chunkSizeWarningLimit: 2000 },
});
