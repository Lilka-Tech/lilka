import { randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import type { MockFixture } from '../chat-fixture';
import { expect, openAgentDraft, test } from '../chat-fixture';
import { toolCallFixture } from '../mocks/fixtures';

const AGENT_NAME = 'Assistente Geral';

function messages(page: Page) {
  return page.getByRole('region', { name: 'Conversation messages' });
}

async function send(page: Page, prompt: string) {
  await page.fill('textarea[aria-label="Message"]', prompt);
  await page.press('textarea[aria-label="Message"]', 'Enter');
}

test.describe('General / Shell / Computer-Use / Subagent Tools', () => {
  test.beforeEach(async ({ page }) => {
    await openAgentDraft(page, AGENT_NAME);
  });

  test('run_shell', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('run_shell', { command: 'echo hello' }, 'hello\n'));
    await send(page, 'Please run a shell command');
    await expect(messages(page).getByText('run_shell').first()).toBeVisible({ timeout: 15000 });
  });

  test('http_request', async ({ page, mockApi }) => {
    await mockApi.registerFixture(
      AGENT_NAME,
      toolCallFixture('http_request', { url: 'https://api.example.com', method: 'GET' }, { status: 200, body: '{"ok":true}' }),
    );
    await send(page, 'Please make an HTTP request');
    await expect(messages(page).getByText('http_request').first()).toBeVisible({ timeout: 15000 });
  });

  test('calculate', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('calculate', { expression: '(2+3)*4' }, '20'));
    await send(page, 'Please evaluate an expression');
    await expect(messages(page).getByText('calculate').first()).toBeVisible({ timeout: 15000 });
  });

  test('json_parse', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('json_parse', { text: '{"key":"value"}' }, { key: 'value' }));
    await send(page, 'Please parse some JSON');
    await expect(messages(page).getByText('json_parse').first()).toBeVisible({ timeout: 15000 });
  });

  test('computer_screenshot', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('computer_screenshot', {}, 'screenshot_captured'));
    await send(page, 'Please take a screenshot');
    await expect(messages(page).getByText('computer_screenshot').first()).toBeVisible({ timeout: 15000 });
  });

  test('computer_click', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('computer_click', { x: 100, y: 200, button: 'left' }, 'clicked'));
    await send(page, 'Please click at a position');
    await expect(messages(page).getByText('computer_click').first()).toBeVisible({ timeout: 15000 });
  });

  test('computer_move', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('computer_move', { x: 300, y: 400 }, 'moved'));
    await send(page, 'Please move the cursor');
    await expect(messages(page).getByText('computer_move').first()).toBeVisible({ timeout: 15000 });
  });

  test('computer_drag', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('computer_drag', { startX: 0, startY: 0, endX: 100, endY: 100 }, 'dragged'));
    await send(page, 'Please drag an element');
    await expect(messages(page).getByText('computer_drag').first()).toBeVisible({ timeout: 15000 });
  });

  test('computer_type', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('computer_type', { text: 'Hello World' }, 'typed'));
    await send(page, 'Please type some text');
    await expect(messages(page).getByText('computer_type').first()).toBeVisible({ timeout: 15000 });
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
