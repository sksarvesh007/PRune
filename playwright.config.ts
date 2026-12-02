import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 45_000,
  expect: {
    timeout: 10_000,
  },
  reporter: [['list']],
  projects: [
    {
      name: 'chromium',
      testMatch: /extension\.spec\.ts$/,
    },
    {
      name: 'firefox',
      testMatch: /firefox\.spec\.ts$/,
    },
  ],
});
