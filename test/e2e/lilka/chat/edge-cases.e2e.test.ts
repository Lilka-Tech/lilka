import type { Page } from '@playwright/test';
import type { MockFixture } from './chat-fixture';
import { expect, openAgentDraft, test } from './chat-fixture';

const AGENT_NAME = 'Assistente Geral';

function messages(page: Page) {
  return page.getByRole('region', { name: 'Conversation messages' });
}

test.describe('Conversation Edge Cases', () => {
  test.beforeEach(async ({ page }) => {
    await openAgentDraft(page, AGENT_NAME);
  });

  test('multiple messages in same conversation maintain history', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, [
      { type: 'text-delta', text: 'First response' },
      { type: 'finish', finishReason: 'stop' },
    ]);
    await page.fill('textarea[aria-label="Message"]', 'First message');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await expect(messages(page).getByText('First response').first()).toBeVisible({ timeout: 15000 });

    // Send second message in the same conversation
    await mockApi.registerFixture(AGENT_NAME, [
      { type: 'text-delta', text: 'Second response' },
      { type: 'finish', finishReason: 'stop' },
    ]);
    await page.fill('textarea[aria-label="Message"]', 'Second message');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await expect(messages(page).getByText('Second response').first()).toBeVisible({ timeout: 15000 });

    // Both messages should be visible
    await expect(messages(page).getByText('First response').first()).toBeVisible();
  });

  test('very long response renders without UI freeze', async ({ page, mockApi }) => {
    const fixture: MockFixture = [];
    // Simulate a long response (500 tokens)
    for (let i = 0; i < 500; i++) {
      fixture.push({ type: 'text-delta', text: `word${i} ` });
    }
    fixture.push({ type: 'finish', finishReason: 'stop' });
    await mockApi.registerFixture(AGENT_NAME, fixture);

    await page.fill('textarea[aria-label="Message"]', 'Generate long response');
    await page.press('textarea[aria-label="Message"]', 'Enter');

    // Should eventually complete without timeout
    await expect(messages(page).getByText('word499').first()).toBeVisible({ timeout: 30000 });
  });

  test('response with markdown renders formatted content', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, [
      { type: 'text-delta', text: '# Heading\n\nSome **bold** text and `code`.' },
      { type: 'finish', finishReason: 'stop' },
    ]);
    await page.fill('textarea[aria-label="Message"]', 'Give markdown');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await expect(messages(page).getByText('Heading').first()).toBeVisible({ timeout: 15000 });
    await expect(messages(page).locator('strong:has-text("bold")').first()).toBeVisible({ timeout: 5000 });
  });

  test('multiple tool calls in sequence render all', async ({ page, mockApi }) => {
    const fixture: MockFixture = [
      { type: 'tool-call', toolCallId: 'tc1', toolName: 'file_read', input: { path: '/a.txt' } },
      { type: 'tool-result', toolCallId: 'tc1', toolName: 'file_read', output: 'content A' },
      { type: 'tool-call', toolCallId: 'tc2', toolName: 'file_write', input: { path: '/b.txt', content: 'x' } },
      { type: 'tool-result', toolCallId: 'tc2', toolName: 'file_write', output: 'written' },
      { type: 'tool-call', toolCallId: 'tc3', toolName: 'git_commit', input: { message: 'fix' } },
      { type: 'tool-result', toolCallId: 'tc3', toolName: 'git_commit', output: '[main abc1234]' },
      { type: 'text-delta', text: 'All three tools executed.' },
      { type: 'finish', finishReason: 'stop' },
    ];
    await mockApi.registerFixture(AGENT_NAME, fixture);
    await page.fill('textarea[aria-label="Message"]', 'Use multiple tools');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await messages(page).getByRole('button', { name: 'Show activity details' }).click();
    await expect(messages(page).getByText('file_read').first()).toBeVisible({ timeout: 15000 });
    await expect(messages(page).getByText('file_write').first()).toBeVisible({ timeout: 15000 });
    await expect(messages(page).getByText('git_commit').first()).toBeVisible({ timeout: 15000 });
    await expect(messages(page).getByText('All three tools executed.').first()).toBeVisible({ timeout: 15000 });
  });

  test('interleaved text and tool calls render in order', async ({ page, mockApi }) => {
    const fixture: MockFixture = [
      { type: 'text-delta', text: 'Let me check the file.' },
      { type: 'tool-call', toolCallId: 'tc1', toolName: 'file_read', input: { path: '/x.txt' } },
      { type: 'tool-result', toolCallId: 'tc1', toolName: 'file_read', output: 'found' },
      { type: 'finish-step', finishReason: 'tool-calls' },
      { type: 'text-delta', text: ' Done! The file exists.' },
      { type: 'finish', finishReason: 'stop' },
    ];
    await mockApi.registerFixture(AGENT_NAME, fixture);
    await page.fill('textarea[aria-label="Message"]', 'Check file');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await messages(page).getByRole('button', { name: 'Show activity details' }).click();
    await expect(messages(page).getByText('file_read').first()).toBeVisible({ timeout: 15000 });
    await expect(messages(page).getByText('Done! The file exists.').first()).toBeVisible({ timeout: 15000 });
  });
});
