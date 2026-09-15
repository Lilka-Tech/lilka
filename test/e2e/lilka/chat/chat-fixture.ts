import { readFileSync } from 'node:fs';
import * as path from 'node:path';
import { test as base, expect, type Page } from '@playwright/test';
import type { MessageStreamChunk } from '@/server/shared/types/message-generation.type';

export type MockFixture = MessageStreamChunk[];

function getServerUrl(): string {
  try {
    return readFileSync(path.resolve(__dirname, '.server-url'), 'utf-8').trim();
  } catch {
    return 'http://127.0.0.1:3000';
  }
}

async function trpcQuery<T>(pathName: string, input?: unknown): Promise<T> {
  const serverUrl = getServerUrl();
  const query = input === undefined ? '' : `?input=${encodeURIComponent(JSON.stringify(input))}`;
  const res = await fetch(`${serverUrl}/trpc/${pathName}${query}`);
  const body = (await res.json()) as { result?: { data?: T } };
  return body?.result?.data as T;
}

/**
 * Opens the project chat as a fresh draft with a specific agent pre-selected via
 * the `?agent=` deep link. This bypasses the chat page's "auto-select most recent
 * conversation" behavior, so a message send deterministically creates a new
 * conversation with a resolved target (avoiding cross-test bleed flakiness).
 */
export async function openAgentDraft(page: Page, agentName = 'Assistente Geral'): Promise<void> {
  const projects = (await trpcQuery<Array<{ id: string }>>('projectRouter.queryProjects')) ?? [];
  const projectId = projects[0]?.id;
  if (!projectId) throw new Error('No default project available in chat e2e server');
  const agents = (await trpcQuery<Array<{ id: string; name: string }>>('agentRouter.queryAgents')) ?? [];
  const agent = agents.find((candidate) => candidate.name === agentName) ?? agents[0];
  if (!agent) throw new Error('No agents available in chat e2e server');
  await page.goto(`/projects/${projectId}/chat?agent=${agent.id}`);
  await page.waitForSelector('textarea[aria-label="Message"]:not([disabled])', { timeout: 15_000 });
}

export interface MockApi {
  registerFixture(agentName: string, fixture: MockFixture): Promise<void>;
  clearFixtures(): Promise<void>;
}

export const test = base.extend<{ mockApi: MockApi }>({
  // biome-ignore lint/correctness/noEmptyPattern: Playwright fixture that depends on no other fixtures.
  mockApi: async ({}, use) => {
    const serverUrl = getServerUrl();
    const api: MockApi = {
      async registerFixture(agentName, fixture) {
        await fetch(`${serverUrl}/__e2e/fixtures`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ agentName, fixture }),
        });
      },
      async clearFixtures() {
        await fetch(`${serverUrl}/__e2e/fixtures/clear`, { method: 'POST' });
      },
    };
    await api.clearFixtures();
    await use(api);
  },
});

export { expect };
