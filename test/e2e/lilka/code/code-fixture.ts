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
}

export interface CodeTestFixtures {
  mockApi: CodeMockApi;
  projectDir: string;
  codePage: void;
}

export const test = base.extend<CodeTestFixtures>({
  mockApi: async (_fixtures, use) => {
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
    };
    await api.clearFixtures();
    await use(api);
  },

  projectDir: async (_fixtures, use) => {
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
      // Set the project root via localStorage before navigating
      await page.addInitScript((dir) => {
        localStorage.setItem('lilka:code:projectRoot', dir);
      }, projectDir);
      await page.goto('/code');
      // Wait for the explorer to load with the project files
      await page.waitForSelector('[aria-label="Arquivos do Code"]', { timeout: 15000 });
      await use();
    },
    { auto: true },
  ],
});

export { expect };
