import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'test/e2e/lilka',
  testMatch: [
    'chat/**/*.e2e.test.ts',
    'code/**/*.e2e.test.ts',
    'prompts/**/*.e2e.test.ts',
    'knowledge/**/*.e2e.test.ts',
    'playground/**/*.e2e.test.ts',
    'cost/**/*.e2e.test.ts',
  ],
  timeout: 60_000,
  retries: 0,
  workers: 1,
  use: {
    headless: true,
    baseURL: 'http://localhost:5174',
    browserName: 'chromium',
  },
  projects: [{ name: 'frontend' }],
  webServer: {
    command: 'bun run test:e2e:chat:server',
    port: 5174,
    reuseExistingServer: !process.env.CI,
    timeout: 30_000,
  },
});

