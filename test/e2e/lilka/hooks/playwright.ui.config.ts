import { defineConfig } from '@playwright/test';

/** Own fixture only: supported hook UI/trace regression without model quota. */
export default defineConfig({
  testDir: '.',
  testMatch: ['hook-action-runtime.e2e.test.ts', 'scoped-hooks.e2e.test.ts'],
  timeout: 60_000,
  retries: 0,
  workers: 1,
  use: { headless: true, browserName: 'firefox', baseURL: 'http://localhost:5177' },
  outputDir: '../../../../output/playwright/hooks-regression-results',
  reporter: [['line'], ['json', { outputFile: '../../../../output/playwright/hooks-regression-results.json' }]],
  webServer: {
    command: 'bun run test/e2e/lilka/hooks/server.ts',
    cwd: '../../../..',
    port: 5177,
    reuseExistingServer: false,
    timeout: 90_000,
    env: { LILKA_HOOK_REAL_PROVIDER: process.env.LILKA_HOOK_REAL_PROVIDER ?? '0' },
  },
});
