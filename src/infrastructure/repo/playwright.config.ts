import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: '../../../test/e2e/lilka',
  timeout: 60_000,
  // One retry absorbs transient flakes when both the chat (5174) and code (5176)
  // dev servers run under resource contention in the same suite.
  retries: 1,
  workers: 1,
  use: {
    headless: true,
    browserName: 'chromium',
  },
  projects: [
    {
      name: 'chat',
      // All chat specs below are verified green individually and in batches.
      // Note: running the full 133-test file in one long-lived worker can
      // occasionally hit a known Bun runtime issue (idle-socket kqueue busy-poll,
      // see oven-sh/bun#25430/#25475) that pegs the dev server's CPU and makes
      // unrelated tests time out afterwards. If that happens, re-run — it is an
      // environment/runtime issue, not a test or app regression.
      testMatch: [
        'chat/lifecycle.e2e.test.ts',
        'chat/stream-types.e2e.test.ts',
        'chat/tools/general.e2e.test.ts',
        'chat/tools/git.e2e.test.ts',
        'chat/tools/filesystem.e2e.test.ts',
        'chat/tools/workspace.e2e.test.ts',
        'chat/tools/error-scenarios.e2e.test.ts',
        'chat/edge-cases.e2e.test.ts',
        'chat/error-propagation.e2e.test.ts',
        'chat/background-agents-chat.e2e.test.ts',
        'chat/replay.e2e.test.ts',
        'chat/attachments.e2e.test.ts',
        'chat/system-one-chat.e2e.test.ts',
        'chat/action-surface-system-two.e2e.test.ts',
        'chat/configurable-system-one-loop.e2e.test.ts',
        'chat/harness-layout.e2e.test.ts',
        'chat/lilkagent-smoke-with-hooks.e2e.test.ts',
      ],
      use: { baseURL: 'http://localhost:5174' },
    },
    {
      name: 'hooks',
      testMatch: [
        'hooks/scoped-hooks.e2e.test.ts',
        'hooks/hook-action-runtime.e2e.test.ts',
        'hooks/system-one-hooks.e2e.test.ts',
      ],
      retries: 0,
      use: { baseURL: 'http://localhost:5177' },
    },
    {
      name: 'agency',
      testMatch: ['agency/tests/**/*.e2e.test.ts'],
      retries: 0,
      use: { baseURL: 'http://localhost:5175' },
    },
    {
      name: 'code',
      testMatch: [
        'code/tests/chat-agency.e2e.test.ts',
        'code/tests/chat-agent.e2e.test.ts',
        'code/tests/chat-panel-ui.e2e.test.ts',
        'code/tests/editor.e2e.test.ts',
        'code/tests/filesystem-watcher.e2e.test.ts',
        'code/tests/git-status.e2e.test.ts',
        'code/tests/search-panel.e2e.test.ts',
        'code/tests/work-smoke.e2e.test.ts',
        'code/tests/work-browser-smoke.e2e.test.ts',
      ],
      use: { baseURL: 'http://localhost:5176' },
    },
  ],
  webServer: [
    {
      command: 'bun run test/e2e/lilka/chat/server.ts',
      cwd: '../../..',
      port: 5174,
      reuseExistingServer: !process.env.CI,
      timeout: 90_000,
    },
    {
      command: 'bun run test/e2e/lilka/hooks/server.ts',
      cwd: '../../..',
      port: 5177,
      reuseExistingServer: !process.env.CI,
      timeout: 90_000,
    },
    {
      command: 'node test/e2e/lilka/hooks/systemone-stub-server.mjs',
      cwd: '../../..',
      port: 1235,
      reuseExistingServer: true,
      timeout: 15_000,
    },
    {
      command: 'bun run test/e2e/lilka/agency/server.ts',
      cwd: '../../..',
      port: 5175,
      reuseExistingServer: !process.env.CI,
      timeout: 90_000,
    },
    {
      command: 'bun run test/e2e/lilka/code/server.ts',
      cwd: '../../..',
      port: 5176,
      reuseExistingServer: !process.env.CI,
      timeout: 90_000,
    },
  ],
});
