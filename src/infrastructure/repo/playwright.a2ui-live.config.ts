import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: '../../../test/e2e/lilka',
  testMatch: ['a2ui-demo.live.spec.ts'],
  timeout: 180_000,
  retries: 0,
  workers: 1,
  use: {
    browserName: 'firefox',
    headless: true,
    baseURL: 'http://localhost:5173',
  },
});
