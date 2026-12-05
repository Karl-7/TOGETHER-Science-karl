import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

const r = (p: string) => fileURLToPath(new URL(p, import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      '@together/protocol': r('./packages/protocol/src/index.ts'),
      '@together/units': r('./packages/units/src/index.ts'),
      '@together/operators': r('./packages/operators/src/index.ts'),
      '@together/compiler': r('./packages/compiler/src/index.ts'),
      '@together/runtime': r('./packages/runtime/src/index.ts'),
      '@together/library': r('./packages/library/src/index.ts'),
      '@together/planner': r('./packages/planner/src/index.ts'),
      '@together/scene': r('./packages/scene/src/index.ts'),
      '@together/discovery': r('./packages/discovery/src/index.ts'),
      '@together/conformance': r('./packages/conformance/src/index.ts'),
      '@together/authoring': r('./packages/authoring/src/index.ts'),
      '@together/labspec': r('./packages/labspec/src/index.ts'),
      '@together/labgen/plan': r('./packages/labgen/src/plan/index.ts'),
      '@together/labgen': r('./packages/labgen/src/index.ts'),
      '@together/community': r('./packages/community/src/index.ts'),
    },
  },
  test: {
    include: ['packages/**/*.test.ts', 'apps/**/*.test.ts', 'apps/**/*.test.tsx', 'scripts/**/*.test.ts', 'tests/referee/**/*.test.ts', 'tests/unit/**/*.test.ts'],
    environment: 'node',
  },
});
