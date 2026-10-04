import { resolve } from 'node:path';
import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests',
  testMatch: '**/*.e2e.test.ts',
  timeout: 60_000,
  workers: 1,
  retries: 0,
  outputDir: '../../../../output/playwright/agency-regression',
  use: { baseURL: 'http://localhost:5175', browserName: 'firefox', headless: true },
  // The fixtures talk directly to the isolated Nest server started by this
  // process. Starting it here keeps `.server-url` fresh and makes this suite
  // runnable with its documented single command.
  webServer: {
    command: 'bun run test/e2e/lilka/agency/server.ts',
    cwd: resolve(__dirname, '../../../..'),
    url: 'http://localhost:5175',
    reuseExistingServer: !process.env.CI,
    timeout: 90_000,
  },
});
