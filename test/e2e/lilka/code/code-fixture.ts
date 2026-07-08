import { execSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { test as base, expect } from '@playwright/test';
import type { MessageStreamChunk } from '../../../../src/server/shared/types/message-generation.type';
import type { SeedPayload, SeedResult } from './setup';

export type MockFixture = MessageStreamChunk[];

function getServerUrl(): string {
  try {
    return readFileSync(path.resolve(__dirname, '.server-url'), 'utf-8').trim();
  } catch {
    return 'http://127.0.0.1:3000';
  }
}

export interface CodeMockApi {
  registerFixture(agentName: string, fixture: MockFixture): Promise<void>;
  registerStepFixture(stepId: string, fixture: MockFixture): Promise<void>;
  registerSequentialFixture(fixture: MockFixture): Promise<void>;
  clearFixtures(): Promise<void>;
  seedAgency(payload: SeedPayload): Promise<SeedResult>;
  seedAgent(name: string): Promise<{ agentId: string }>;
}

export interface CodeTestFixtures {
  mockApi: CodeMockApi;
  projectDir: string;
  codePage: undefined;
}

export const test = base.extend<CodeTestFixtures>({
  // biome-ignore lint/correctness/noEmptyPattern: Playwright fixture that depends on no other fixtures.
  mockApi: async ({}, use) => {
    const serverUrl = getServerUrl();
    const api: CodeMockApi = {
      async registerFixture(agentName, fixture) {
        await fetch(`${serverUrl}/__e2e/fixtures`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ agentName, fixture }),
        });
      },
      async registerStepFixture(stepId, fixture) {
        await fetch(`${serverUrl}/__e2e/fixtures`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ stepId, fixture }),
        });
      },
      async registerSequentialFixture(fixture) {
        await fetch(`${serverUrl}/__e2e/fixtures`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sequential: true, fixture }),
        });
      },
      async clearFixtures() {
        await fetch(`${serverUrl}/__e2e/fixtures/clear`, { method: 'POST' });
      },
      async seedAgency(payload) {
        const res = await fetch(`${serverUrl}/__e2e/agency/seed`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        if (!res.ok) throw new Error(`Seed failed: ${await res.text()}`);
        return res.json();
      },
      async seedAgent(name) {
        const res = await fetch(`${serverUrl}/__e2e/agent/seed`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name }),
        });
        if (!res.ok) throw new Error(`Seed agent failed: ${await res.text()}`);
        return res.json();
      },
    };
    await api.clearFixtures();
    await use(api);
  },

  // biome-ignore lint/correctness/noEmptyPattern: Playwright fixture that depends on no other fixtures.
  projectDir: async ({}, use) => {
    const tmpDir = mkdtempSync(path.join(os.tmpdir(), 'lilka-code-e2e-'));

    // Create initial project structure
    mkdirSync(path.join(tmpDir, 'src'), { recursive: true });
    writeFileSync(path.join(tmpDir, 'README.md'), '# E2E Test Project\n\nThis is a test project.\n');
    writeFileSync(path.join(tmpDir, 'src/main.ts'), 'export function hello(): string {\n  return "hello world";\n}\n');
    writeFileSync(path.join(tmpDir, '.gitignore'), 'node_modules\ndist\n');

    // Initialize git repo with initial commit
    execSync('git init', { cwd: tmpDir, stdio: 'pipe' });
    execSync('git add -A', { cwd: tmpDir, stdio: 'pipe' });
    execSync('git -c user.name="E2E" -c user.email="e2e@test.local" commit -m "init"', { cwd: tmpDir, stdio: 'pipe' });

    await use(tmpDir);

    rmSync(tmpDir, { recursive: true, force: true });
  },

  codePage: [
    async ({ page, projectDir }, use) => {
      // Code is now project-scoped: create a project rooted at the temp folder and
      // open its Cowork (code) surface at /projects/{id}/code. The explorer root
      // comes from the project's localFolderPath (see CodePage), not localStorage.
      const serverUrl = getServerUrl();
      const res = await fetch(`${serverUrl}/trpc/projectRouter.createProject`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: `Code E2E ${Date.now()}`, localFolderPath: projectDir }),
      });
      if (!res.ok) throw new Error(`Failed to create code e2e project: ${await res.text()}`);
      const body = (await res.json()) as { result?: { data?: { id?: string } } };
      const projectId = body?.result?.data?.id;
      if (!projectId) throw new Error(`Code e2e project has no id: ${JSON.stringify(body)}`);

      await page.goto(`/projects/${projectId}/code`);
      // Wait for the explorer to load with the project files
      await page.waitForSelector('[aria-label="Arquivos do Code"]', { timeout: 20000 });
      await use();
    },
    { auto: true },
  ],
});

export { expect };
