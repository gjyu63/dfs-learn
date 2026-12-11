import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: 'tests/e2e',
  workers: 1,
  retries: 0,
  timeout: 45000,
  use: {
    channel: process.env.DFS_BROWSER || 'chrome',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
});
