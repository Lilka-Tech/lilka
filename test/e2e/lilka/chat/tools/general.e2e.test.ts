import { randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import type { MockFixture } from '../chat-fixture';
import { expect, expectToolCall, openAgentDraft, test } from '../chat-fixture';
import { toolCallFixture } from '../mocks/fixtures';

const AGENT_NAME = 'Assistente Geral';

function messages(page: Page) {
  return page.getByRole('region', { name: 'Conversation messages' });
}

async function send(page: Page, prompt: string) {
  await page.fill('textarea[aria-label="Message"]', prompt);
  await page.press('textarea[aria-label="Message"]', 'Enter');
}

test.describe('General / Shell / Subagent Tools', () => {
  test.beforeEach(async ({ page }) => {
    await openAgentDraft(page, AGENT_NAME);
  });

  test('run_shell', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('run_shell', { command: 'echo hello' }, 'hello\n'));
    await send(page, 'Please run a shell command');
    await expectToolCall(page, 'run_shell');
  });

  test('http_request', async ({ page, mockApi }) => {
    await mockApi.registerFixture(
      AGENT_NAME,
      toolCallFixture('http_request', { url: 'https://api.example.com', method: 'GET' }, { status: 200, body: '{"ok":true}' }),
    );
    await send(page, 'Please make an HTTP request');
    await expectToolCall(page, 'http_request');
  });

  test('calculate', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('calculate', { expression: '(2+3)*4' }, '20'));
    await send(page, 'Please evaluate an expression');
    await expectToolCall(page, 'calculate');
  });

  test('json_parse', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('json_parse', { text: '{"key":"value"}' }, { key: 'value' }));
    await send(page, 'Please parse some JSON');
    await expectToolCall(page, 'json_parse');
  });

  test('spawn_subagent', async ({ page, mockApi }) => {
    const subagentId = randomUUID();
    const fixture: MockFixture = [
      { type: 'subagent-start', subagentId, depth: 1, role: 'researcher' },
      { type: 'subagent-text-delta', subagentId, depth: 1, text: 'Subagent researching...' },
      { type: 'subagent-done', subagentId, depth: 1, result: 'Research complete' },
      { type: 'text-delta', text: 'The subagent completed the research.' },
      { type: 'finish', finishReason: 'stop' },
    ];
    await mockApi.registerFixture(AGENT_NAME, fixture);
    await send(page, 'Spawn a subagent');
    await expect(messages(page).getByText('The subagent completed the research.').first()).toBeVisible({ timeout: 15000 });
  });

  test('spawn_subagent_team', async ({ page, mockApi }) => {
    const id1 = randomUUID();
    const id2 = randomUUID();
    const fixture: MockFixture = [
      { type: 'subagent-start', subagentId: id1, depth: 1, role: 'analyst' },
      { type: 'subagent-text-delta', subagentId: id1, depth: 1, text: 'Analyzing...' },
      { type: 'subagent-done', subagentId: id1, depth: 1, result: 'Analysis done' },
      { type: 'subagent-start', subagentId: id2, depth: 1, role: 'writer' },
      { type: 'subagent-text-delta', subagentId: id2, depth: 1, text: 'Writing...' },
      { type: 'subagent-done', subagentId: id2, depth: 1, result: 'Written' },
      { type: 'text-delta', text: 'Team completed the task.' },
      { type: 'finish', finishReason: 'stop' },
    ];
    await mockApi.registerFixture(AGENT_NAME, fixture);
    await send(page, 'Spawn a team');
    await expect(messages(page).getByText('Team completed the task.').first()).toBeVisible({ timeout: 15000 });
  });
});
