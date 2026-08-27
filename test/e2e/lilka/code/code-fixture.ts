import { execSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { test as base, expect } from '@playwright/test';
import type { MessageStreamChunk } from '../../../../src/server/shared/types/message-generation.type';
import { waitForCodeExplorer } from './helpers/code-ui';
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
  generationLog(): Promise<Array<{ agentName: string; text: string }>>;
  seedAgency(payload: SeedPayload): Promise<SeedResult>;
  seedAgent(name: string): Promise<{ agentId: string }>;
  seedProject(name: string, localFolderPath: string): Promise<{ projectId: string }>;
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
    let currentProjectId: string | null = null;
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
      async generationLog() {
        const res = await fetch(`${serverUrl}/__e2e/generations`);
        return res.json();
      },
      async seedAgency(payload) {
        const res = await fetch(`${serverUrl}/__e2e/agency/seed`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...payload, projectId: currentProjectId }),
        });
        if (!res.ok) throw new Error(`Seed failed: ${await res.text()}`);
        return res.json();
      },
      async seedAgent(name) {
        const res = await fetch(`${serverUrl}/__e2e/agent/seed`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name, projectId: currentProjectId }),
        });
        if (!res.ok) throw new Error(`Seed agent failed: ${await res.text()}`);
        return res.json();
      },
      async seedProject(name, localFolderPath) {
        const res = await fetch(`${serverUrl}/__e2e/project/seed`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name, localFolderPath }),
        });
        if (!res.ok) throw new Error(`Seed project failed: ${await res.text()}`);
        const project = (await res.json()) as { projectId: string };
        currentProjectId = project.projectId;
        return project;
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
    async ({ page, projectDir, mockApi }, use) => {
      await page.addInitScript(() => {
        localStorage.setItem('lilka:coworkChatHidden', 'false');
      });
      const { projectId } = await mockApi.seedProject(`Code E2E ${Date.now()}`, projectDir);
      await page.goto(`/projects/${projectId}/code`, { waitUntil: 'domcontentloaded' });
      await waitForCodeExplorer(page);
      await use();
    },
    { auto: true },
  ],
});

export { expect };
