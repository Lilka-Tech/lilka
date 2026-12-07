import { resolve } from 'node:path';
import { defineConfig } from '@playwright/test';

const rootDir = process.cwd();

export default defineConfig({
  testDir: resolve(rootDir, 'test/e2e/lilka/acp-ui'),
  testMatch: ['acp-ui.e2e.test.ts'],
  timeout: 60_000,
  workers: 1,
  use: { headless: true, browserName: 'chromium', baseURL: 'http://localhost:5178' },
  webServer: {
    command: 'bun run test/e2e/lilka/acp-ui/server.ts',
    cwd: rootDir,
    port: 5178,
    reuseExistingServer: true,
    timeout: 90_000,
  },
});
