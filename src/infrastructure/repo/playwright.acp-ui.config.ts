import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: '../../../test/e2e/lilka/acp-ui',
  testMatch: ['acp-ui.e2e.test.ts'],
  timeout: 60_000,
  workers: 1,
  use: { headless: true, browserName: 'chromium', baseURL: 'http://localhost:5178' },
  webServer: {
    command: 'bun run test/e2e/lilka/acp-ui/server.ts',
    cwd: '../../..',
    port: 5178,
    reuseExistingServer: true,
    timeout: 90_000,
  },
});
