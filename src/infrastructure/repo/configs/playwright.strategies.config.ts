import { resolve } from 'node:path';
import { defineConfig } from '@playwright/test';

const rootDir = process.cwd();

export default defineConfig({
  testDir: resolve(rootDir, 'test/e2e/lilka/chat'),
  testMatch: ['harness-layout.e2e.test.ts', 'closed-operational.e2e.test.ts'],
  timeout: 45_000,
  retries: 0,
  workers: 1,
  forbidOnly: true,
  outputDir: resolve('output/playwright/strategy-traces'),
  reporter: [['list'], ['json', { outputFile: resolve('output/playwright/strategy-results.json') }]],
  use: { browserName: 'firefox', headless: true, baseURL: 'http://localhost:5174', trace: 'retain-on-failure', screenshot: 'only-on-failure' },
  webServer: {
    command: 'bun run test/e2e/lilka/chat/server.ts',
    cwd: rootDir,
    port: 5174,
    reuseExistingServer: !process.env.CI,
    timeout: 90_000,
  },
});
