import { randomUUID } from 'node:crypto';
import type { MockFixture } from '../chat-fixture';
import { expect, test } from '../chat-fixture';
import { toolCallFixture } from '../mocks/fixtures';

const AGENT_NAME = 'E2E Agent';

test.describe('General / Shell / Computer-Use / Subagent Tools', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/chat');
    await page.waitForSelector('textarea');
  });

  test('run_shell', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('run_shell', { command: 'echo hello' }, 'hello\n'));
    await page.fill('textarea', 'Run shell command');
    await page.press('textarea', 'Enter');
    await expect(page.locator('text=run_shell')).toBeVisible({ timeout: 15000 });
  });

  test('http_request', async ({ page, mockApi }) => {
    await mockApi.registerFixture(
      AGENT_NAME,
      toolCallFixture('http_request', { url: 'https://api.example.com', method: 'GET' }, { status: 200, body: '{"ok":true}' }),
    );
    await page.fill('textarea', 'Make HTTP request');
    await page.press('textarea', 'Enter');
    await expect(page.locator('text=http_request')).toBeVisible({ timeout: 15000 });
  });

  test('calculate', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('calculate', { expression: '(2+3)*4' }, '20'));
    await page.fill('textarea', 'Calculate expression');
    await page.press('textarea', 'Enter');
    await expect(page.locator('text=calculate')).toBeVisible({ timeout: 15000 });
  });

  test('json_parse', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('json_parse', { text: '{"key":"value"}' }, { key: 'value' }));
    await page.fill('textarea', 'Parse JSON');
    await page.press('textarea', 'Enter');
    await expect(page.locator('text=json_parse')).toBeVisible({ timeout: 15000 });
  });

  test('computer_screenshot', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('computer_screenshot', {}, 'screenshot_captured'));
    await page.fill('textarea', 'Take screenshot');
    await page.press('textarea', 'Enter');
    await expect(page.locator('text=computer_screenshot')).toBeVisible({ timeout: 15000 });
  });

  test('computer_click', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('computer_click', { x: 100, y: 200, button: 'left' }, 'clicked'));
    await page.fill('textarea', 'Click at position');
    await page.press('textarea', 'Enter');
    await expect(page.locator('text=computer_click')).toBeVisible({ timeout: 15000 });
  });

  test('computer_move', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('computer_move', { x: 300, y: 400 }, 'moved'));
    await page.fill('textarea', 'Move cursor');
    await page.press('textarea', 'Enter');
    await expect(page.locator('text=computer_move')).toBeVisible({ timeout: 15000 });
  });

  test('computer_drag', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('computer_drag', { startX: 0, startY: 0, endX: 100, endY: 100 }, 'dragged'));
    await page.fill('textarea', 'Drag element');
    await page.press('textarea', 'Enter');
    await expect(page.locator('text=computer_drag')).toBeVisible({ timeout: 15000 });
  });

  test('computer_type', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('computer_type', { text: 'Hello World' }, 'typed'));
    await page.fill('textarea', 'Type text');
    await page.press('textarea', 'Enter');
    await expect(page.locator('text=computer_type')).toBeVisible({ timeout: 15000 });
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
    await page.fill('textarea', 'Spawn subagent');
    await page.press('textarea', 'Enter');
    await expect(page.locator('text=The subagent completed the research.')).toBeVisible({ timeout: 15000 });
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
    await page.fill('textarea', 'Spawn team');
    await page.press('textarea', 'Enter');
    await expect(page.locator('text=Team completed the task.')).toBeVisible({ timeout: 15000 });
  });
});
