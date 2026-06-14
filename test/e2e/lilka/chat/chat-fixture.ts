import { readFileSync } from 'node:fs';
import * as path from 'node:path';
import { test as base, expect } from '@playwright/test';
import type { MessageStreamChunk } from '../../../src/server/shared/types/message-generation.type';

export type MockFixture = MessageStreamChunk[];

function getServerUrl(): string {
  try {
    return readFileSync(path.resolve(__dirname, '.server-url'), 'utf-8').trim();
  } catch {
    return 'http://127.0.0.1:3000';
  }
}

export interface MockApi {
  registerFixture(agentName: string, fixture: MockFixture): Promise<void>;
  clearFixtures(): Promise<void>;
}

export const test = base.extend<{ mockApi: MockApi }>({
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
