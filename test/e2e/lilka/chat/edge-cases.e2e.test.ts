import type { MockFixture } from './chat-fixture';
import { expect, test } from './chat-fixture';

const AGENT_NAME = 'E2E Agent';

test.describe('Conversation Edge Cases', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/chat');
    await page.waitForSelector('textarea');
  });

  test('multiple messages in same conversation maintain history', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, [
      { type: 'text-delta', text: 'First response' },
      { type: 'finish', finishReason: 'stop' },
    ]);
    await page.fill('textarea', 'First message');
    await page.press('textarea', 'Enter');
    await expect(page.locator('text=First response')).toBeVisible({ timeout: 15000 });

    // Send second message in the same conversation
    await mockApi.registerFixture(AGENT_NAME, [
      { type: 'text-delta', text: 'Second response' },
      { type: 'finish', finishReason: 'stop' },
    ]);
    await page.fill('textarea', 'Second message');
    await page.press('textarea', 'Enter');
    await expect(page.locator('text=Second response')).toBeVisible({ timeout: 15000 });

    // Both messages should be visible
    await expect(page.locator('text=First response')).toBeVisible();
  });

  test('very long response renders without UI freeze', async ({ page, mockApi }) => {
    const fixture: MockFixture = [];
    // Simulate a long response (500 tokens)
    for (let i = 0; i < 500; i++) {
      fixture.push({ type: 'text-delta', text: `word${i} ` });
    }
    fixture.push({ type: 'finish', finishReason: 'stop' });
    await mockApi.registerFixture(AGENT_NAME, fixture);

    await page.fill('textarea', 'Generate long response');
    await page.press('textarea', 'Enter');

    // Should eventually complete without timeout
    await expect(page.locator('text=word499')).toBeVisible({ timeout: 30000 });
  });

  test('response with markdown renders formatted content', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, [
      { type: 'text-delta', text: '# Heading\n\nSome **bold** text and `code`.' },
      { type: 'finish', finishReason: 'stop' },
    ]);
    await page.fill('textarea', 'Give markdown');
    await page.press('textarea', 'Enter');
    await expect(page.locator('text=Heading')).toBeVisible({ timeout: 15000 });
    await expect(page.locator('strong:has-text("bold")')).toBeVisible({ timeout: 5000 });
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
    await page.fill('textarea', 'Use multiple tools');
    await page.press('textarea', 'Enter');
    await expect(page.locator('text=file_read')).toBeVisible({ timeout: 15000 });
    await expect(page.locator('text=file_write')).toBeVisible({ timeout: 15000 });
    await expect(page.locator('text=git_commit')).toBeVisible({ timeout: 15000 });
    await expect(page.locator('text=All three tools executed.')).toBeVisible({ timeout: 15000 });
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
    await page.fill('textarea', 'Check file');
    await page.press('textarea', 'Enter');
    await expect(page.locator('text=file_read')).toBeVisible({ timeout: 15000 });
    await expect(page.locator('text=Done! The file exists.')).toBeVisible({ timeout: 15000 });
  });
});
