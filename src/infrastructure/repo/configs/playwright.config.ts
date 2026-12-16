import { resolve } from 'node:path';
import { defineConfig } from '@playwright/test';

const rootDir = process.cwd();
const port = Number(process.env.LILKA_E2E_PORT ?? 5180);
const baseURL = `http://127.0.0.1:${port}`;
const smokeOnly = process.env.LILKA_UI_SUITE === 'smoke';
const grepPattern = process.env.LILKA_E2E_GREP ? new RegExp(process.env.LILKA_E2E_GREP) : smokeOnly ? /@smoke/ : undefined;

export default defineConfig({
  testDir: resolve(rootDir, 'test/e2e/app'),
  testMatch: ['**/*.e2e.test.ts'],
  grep: grepPattern,
  timeout: 60_000,
  expect: {
    timeout: 15_000,
  },
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  reporter: process.env.CI ? [['list'], ['junit', { outputFile: 'reports/test/e2e-junit.xml' }]] : 'list',
  use: {
    baseURL,
    headless: true,
    browserName: 'chromium',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: {
        browserName: 'chromium',
      },
    },
  ],
  webServer: {
    command: `LILKA_E2E_PORT=${port} bun run test/harnesses/e2e-app-server.ts`,
    cwd: rootDir,
    url: `${baseURL}/__e2e/health`,
    reuseExistingServer: !process.env.CI && process.env.LILKA_E2E_REUSE_SERVER === 'true',
    timeout: 90_000,
  },
});
