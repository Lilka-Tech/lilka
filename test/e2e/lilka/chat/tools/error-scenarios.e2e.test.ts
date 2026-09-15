import { randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import type { MockFixture } from '../chat-fixture';
import { expect, openAgentDraft, test } from '../chat-fixture';
import { toolErrorFixture } from '../mocks/fixtures';

const AGENT_NAME = 'Assistente Geral';

function messages(page: Page) {
  return page.getByRole('region', { name: 'Conversation messages' });
}

test.describe('Error Scenarios', () => {
  test.beforeEach(async ({ page }) => {
    await openAgentDraft(page, AGENT_NAME);
  });

  test('tool-error: renders tool failure in UI', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolErrorFixture('file_read', { path: '/nonexistent' }, 'ENOENT: no such file or directory'));
    await page.fill('textarea[aria-label="Message"]', 'Read missing file');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await expect(messages(page).getByText('file_read').first()).toBeVisible({ timeout: 15000 });
  });

  test('partial failure: first tool succeeds, second fails', async ({ page, mockApi }) => {
    const id1 = randomUUID();
    const id2 = randomUUID();
    const fixture: MockFixture = [
      { type: 'tool-call', toolCallId: id1, toolName: 'file_read', input: { path: '/tmp/ok.txt' } },
      { type: 'tool-result', toolCallId: id1, toolName: 'file_read', output: 'file content' },
      { type: 'tool-call', toolCallId: id2, toolName: 'file_write', input: { path: '/readonly', content: 'x' } },
      { type: 'tool-error', toolCallId: id2, toolName: 'file_write', error: 'EACCES: permission denied' },
      { type: 'text-delta', text: 'The first file was read but writing failed.' },
      { type: 'finish', finishReason: 'stop' },
    ];
    await mockApi.registerFixture(AGENT_NAME, fixture);
    await page.fill('textarea[aria-label="Message"]', 'Read then write');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await messages(page).getByRole('button', { name: 'Show activity details' }).click();
    await expect(messages(page).getByText('file_read').first()).toBeVisible({ timeout: 15000 });
    await expect(messages(page).getByText('file_write').first()).toBeVisible({ timeout: 15000 });
    await expect(messages(page).getByText('The first file was read but writing failed.').first()).toBeVisible({ timeout: 15000 });
  });

  test('stream error mid-response: handles gracefully', async ({ page, mockApi }) => {
    const fixture: MockFixture = [
      { type: 'text-delta', text: 'Starting response...' },
      { type: 'error', error: 'Connection reset by peer' },
    ];
    await mockApi.registerFixture(AGENT_NAME, fixture);
    await page.fill('textarea[aria-label="Message"]', 'Trigger mid-stream error');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await page.waitForTimeout(5000);
    // Should show some indication of error or partial content
    const region = messages(page);
    const hasContent = await region.getByText('Starting response').or(region.getByText('erro')).or(page.getByRole('alert')).count();
    expect(hasContent).toBeGreaterThan(0);
  });
});
