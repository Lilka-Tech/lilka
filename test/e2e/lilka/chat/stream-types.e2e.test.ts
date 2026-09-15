import type { Page } from '@playwright/test';
import type { MessageStreamChunk } from '@/server/shared/types/message-generation.type';
import { expect, openAgentDraft, test } from './chat-fixture';
import { multiStepFixture, reasoningFixture, textFixture, toolCallFixture } from './mocks/fixtures';

// The seeded default chat agent (see chat/setup.ts); fixtures resolve by exact
// agent name and the draft is opened with this agent pre-selected.
const AGENT_NAME = 'Assistente Geral';

function messages(page: Page) {
  return page.getByRole('region', { name: 'Conversation messages' });
}

test.describe('Stream Types', () => {
  test.beforeEach(async ({ page }) => {
    await openAgentDraft(page, AGENT_NAME);
  });

  test('text-delta: renders streamed text response', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, textFixture('Hello from the mocked LLM response'));
    await page.fill('textarea[aria-label="Message"]', 'Say hello');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await expect(messages(page).getByText('Hello from the mocked LLM response').first()).toBeVisible({ timeout: 15000 });
  });

  test('reasoning-delta: renders thinking section', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, reasoningFixture('Let me think about this...', 'Here is my answer'));
    await page.fill('textarea[aria-label="Message"]', 'Think about something');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await expect(messages(page).getByText('Here is my answer').first()).toBeVisible({ timeout: 15000 });
  });

  test('error: renders error state', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, [{ type: 'error', error: 'Something went wrong' }]);
    await page.fill('textarea[aria-label="Message"]', 'Trigger error');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    // A failed stream surfaces an alert describing the interruption.
    await expect(
      page
        .getByRole('alert')
        .filter({ hasText: /geração foi interrompida|Something went wrong/ })
        .first(),
    ).toBeVisible({ timeout: 15000 });
  });

  test('finish: renders complete response with text', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, [
      { type: 'text-delta', text: 'Complete ' },
      { type: 'text-delta', text: 'response.' },
      { type: 'finish', finishReason: 'stop', totalUsage: { inputTokens: 50, outputTokens: 20, totalTokens: 70 } },
    ]);
    await page.fill('textarea[aria-label="Message"]', 'Give me a complete response');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await expect(messages(page).getByText('Complete response.').first()).toBeVisible({ timeout: 15000 });
  });

  test('keeps the completed live response visible until server persistence finishes', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, [
      { type: 'text-delta', text: 'Visible while persisting' },
      { type: 'finish', finishReason: 'stop' },
      { type: 'mock-delay', ms: 1000 } as unknown as MessageStreamChunk,
    ]);
    await page.fill('textarea[aria-label="Message"]', 'Do not hide the response at finish');
    await page.press('textarea[aria-label="Message"]', 'Enter');

    const response = messages(page).getByText('Visible while persisting').first();
    await expect(response).toBeVisible({ timeout: 15000 });
    await page.waitForTimeout(400);
    await expect(response).toBeVisible();
    // Work permits composing the next message while the response is persisted.
    await expect(response).toBeVisible();
    await expect(page.locator('textarea[aria-label="Message"]')).toBeEnabled({ timeout: 15000 });
  });

  test('multi-step: tool-call then text response', async ({ page, mockApi }) => {
    await mockApi.registerFixture(
      AGENT_NAME,
      multiStepFixture([{ toolName: 'file_read', input: { path: '/tmp/test.txt' }, output: 'file content here' }], 'I read the file for you.'),
    );
    await page.fill('textarea[aria-label="Message"]', 'Read the file');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await messages(page).getByRole('button', { name: 'Show activity details' }).click();
    await expect(messages(page).getByText('file_read').first()).toBeVisible({ timeout: 15000 });
    await expect(messages(page).getByText('I read the file for you.').first()).toBeVisible({ timeout: 15000 });
  });

  test('tool-call with result: shows tool name and output', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('calculate', { expression: '2+2' }, '4'));
    await page.fill('textarea[aria-label="Message"]', 'Run a calculation');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await expect(messages(page).getByText('calculate').first()).toBeVisible({ timeout: 15000 });
    await expect(messages(page).getByText('Used calculate successfully.').first()).toBeVisible({ timeout: 15000 });
  });
});
