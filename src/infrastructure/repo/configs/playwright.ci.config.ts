import { resolve } from 'node:path';
import { defineConfig } from '@playwright/test';
import base from './playwright.config';

const smoke = process.env.LILKA_UI_SUITE !== 'full';
const matches: Record<string, string[]> = {
  chat: ['chat/lifecycle.e2e.test.ts', 'chat/attachments.e2e.test.ts'],
  code: ['code/tests/work-smoke.e2e.test.ts'],
  agency: ['agency/tests/sequential.e2e.test.ts', 'agency/tests/failure.e2e.test.ts'],
};
export default defineConfig({
  ...base,
  retries: 0,
  forbidOnly: true,
  reporter: [['list'], ['junit', { outputFile: resolve('reports/ui/junit.xml') }]],
  outputDir: resolve('reports/ui/traces'),
  use: { ...base.use, trace: 'retain-on-failure', screenshot: 'only-on-failure' },
  projects: base.projects?.map((project) => ({
    ...project,
    ...(smoke
      ? { testMatch: matches[project.name ?? ''] }
      : project.name === 'code'
        ? { testMatch: [...(project.testMatch as string[]), 'code/tests/work-smoke.e2e.test.ts'] }
        : {}),
  })),
});
