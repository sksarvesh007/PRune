import { defineConfig } from 'vitest/config';

export default defineConfig({
  define: {
    __PRUNE_TARGET__: JSON.stringify('chromium'),
    __PRUNE_TEST_MODE__: JSON.stringify(false),
  },
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: ['tests/setup.ts'],
    include: ['tests/unit/**/*.test.ts', 'tests/integration/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'html'],
      include: ['src/**/*.ts', 'src/**/*.tsx'],
      exclude: ['src/ui/popup.tsx', 'src/ui/options.tsx'],
    },
  },
});
