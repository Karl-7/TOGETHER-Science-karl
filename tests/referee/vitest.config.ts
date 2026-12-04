// Referee test config: the root config only collects packages/** and apps/**, so the referee suite
// reuses its aliases and points vitest at tests/referee instead.
import { defineConfig, mergeConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';
import root from '../../vitest.config';

export default mergeConfig(
  root,
  defineConfig({
    root: fileURLToPath(new URL('../../', import.meta.url)),
    test: { include: ['tests/referee/**/*.test.ts'], testTimeout: 60_000 },
  }),
);
