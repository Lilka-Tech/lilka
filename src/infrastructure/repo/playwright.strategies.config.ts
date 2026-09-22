import { resolve } from 'node:path';
import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: '../../../test/e2e/lilka/chat',
  testMatch: ['execution-strategies.e2e.test.ts', 'harness-layout.e2e.test.ts', 'closed-operational.e2e.test.ts'],
  timeout: 45_000,
  retries: 0,
  workers: 1,
  forbidOnly: true,
  outputDir: resolve('output/playwright/strategy-traces'),
  reporter: [['list'], ['json', { outputFile: resolve('output/playwright/strategy-results.json') }]],
  use: { browserName: 'firefox', headless: true, baseURL: 'http://localhost:5174', trace: 'retain-on-failure', screenshot: 'only-on-failure' },
  webServer: {
    command: 'bun run test/e2e/lilka/chat/server.ts',
    cwd: '../../..',
    port: 5174,
    reuseExistingServer: !process.env.CI,
    timeout: 90_000,
  },
});
