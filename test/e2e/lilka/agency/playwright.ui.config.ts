import { resolve } from 'node:path';
import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests',
  testMatch: 'workshop-ui.e2e.test.ts',
  timeout: 120_000,
  workers: 1,
  retries: 0,
  outputDir: '../../../../output/playwright/agency-workshop',
  use: { baseURL: 'http://localhost:5175', browserName: 'firefox', headless: true, trace: 'retain-on-failure' },
  webServer: {
    command: 'bun run test/e2e/lilka/agency/server.ts',
    cwd: resolve(__dirname, '../../../..'),
    url: 'http://localhost:5175',
    reuseExistingServer: false,
    timeout: 90_000,
  },
});
