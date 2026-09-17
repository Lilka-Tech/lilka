import type { Page } from '@playwright/test';
import { expect, openAgentDraft, test } from '../chat-fixture';
import { toolCallFixture } from '../mocks/fixtures';

const AGENT_NAME = 'Assistente Geral';

function messages(page: Page) {
  return page.getByRole('region', { name: 'Conversation messages' });
}

test.describe('Filesystem Tools', () => {
  test.beforeEach(async ({ page }) => {
    await openAgentDraft(page, AGENT_NAME);
  });

  test('file_read', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('file_read', { path: '/tmp/test.txt' }, 'Hello World'));
    await page.fill('textarea[aria-label="Message"]', 'Read file');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await expect(messages(page).getByText('file_read').first()).toBeVisible({ timeout: 15000 });
  });

  test('file_write', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('file_write', { path: '/tmp/out.txt', content: 'data' }, 'Written successfully'));
    await page.fill('textarea[aria-label="Message"]', 'Write file');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await expect(messages(page).getByText('file_write').first()).toBeVisible({ timeout: 15000 });
  });

  test('file_create', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('file_create', { path: '/tmp/new.txt', content: 'new' }, 'Created'));
    await page.fill('textarea[aria-label="Message"]', 'Create file');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await expect(messages(page).getByText('file_create').first()).toBeVisible({ timeout: 15000 });
  });

  test('file_append', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('file_append', { path: '/tmp/log.txt', content: 'line' }, 'Appended'));
    await page.fill('textarea[aria-label="Message"]', 'Append to file');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await expect(messages(page).getByText('file_append').first()).toBeVisible({ timeout: 15000 });
  });

  test('file_replace_text', async ({ page, mockApi }) => {
    await mockApi.registerFixture(
      AGENT_NAME,
      toolCallFixture('file_replace_text', { path: '/tmp/f.txt', search: 'old', replace: 'new' }, 'Replaced 1 occurrence'),
    );
    await page.fill('textarea[aria-label="Message"]', 'Replace text');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await expect(messages(page).getByText('file_replace_text').first()).toBeVisible({ timeout: 15000 });
  });

  test('file_line_count', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('file_line_count', { path: '/tmp/f.txt' }, '42'));
    await page.fill('textarea[aria-label="Message"]', 'Count lines');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await expect(messages(page).getByText('file_line_count').first()).toBeVisible({ timeout: 15000 });
  });

  test('file_stat', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('file_stat', { path: '/tmp/f.txt' }, { size: 1024, mtime: '2024-01-01' }));
    await page.fill('textarea[aria-label="Message"]', 'Stat file');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await expect(messages(page).getByText('file_stat').first()).toBeVisible({ timeout: 15000 });
  });

  test('file_read_range', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('file_read_range', { path: '/tmp/f.txt', startLine: 1, endLine: 10 }, 'lines 1-10 content'));
    await page.fill('textarea[aria-label="Message"]', 'Read range');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await expect(messages(page).getByText('file_read_range').first()).toBeVisible({ timeout: 15000 });
  });

  test('file_diff', async ({ page, mockApi }) => {
    await mockApi.registerFixture(
      AGENT_NAME,
      toolCallFixture('file_diff', { pathA: '/tmp/a.txt', pathB: '/tmp/b.txt' }, '--- a\n+++ b\n@@ -1 +1 @@\n-old\n+new'),
    );
    await page.fill('textarea[aria-label="Message"]', 'Diff files');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await expect(messages(page).getByText('file_diff').first()).toBeVisible({ timeout: 15000 });
  });

  test('file_delete', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('file_delete', { path: '/tmp/del.txt' }, 'Deleted'));
    await page.fill('textarea[aria-label="Message"]', 'Delete file');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await expect(messages(page).getByText('file_delete').first()).toBeVisible({ timeout: 15000 });
  });

  test('file_move', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('file_move', { source: '/tmp/a.txt', destination: '/tmp/b.txt' }, 'Moved'));
    await page.fill('textarea[aria-label="Message"]', 'Move file');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await expect(messages(page).getByText('file_move').first()).toBeVisible({ timeout: 15000 });
  });

  test('file_copy', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('file_copy', { source: '/tmp/a.txt', destination: '/tmp/c.txt' }, 'Copied'));
    await page.fill('textarea[aria-label="Message"]', 'Copy file');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await expect(messages(page).getByText('file_copy').first()).toBeVisible({ timeout: 15000 });
  });

  test('file_rename', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('file_rename', { path: '/tmp/old.txt', newName: 'new.txt' }, 'Renamed'));
    await page.fill('textarea[aria-label="Message"]', 'Rename file');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await expect(messages(page).getByText('file_rename').first()).toBeVisible({ timeout: 15000 });
  });

  test('file_search', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('file_search', { directory: '/tmp', pattern: '*.txt' }, ['a.txt', 'b.txt']));
    await page.fill('textarea[aria-label="Message"]', 'Search files');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await expect(messages(page).getByText('file_search').first()).toBeVisible({ timeout: 15000 });
  });

  test('dir_create', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('dir_create', { path: '/tmp/newdir' }, 'Directory created'));
    await page.fill('textarea[aria-label="Message"]', 'Create directory');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await expect(messages(page).getByText('dir_create').first()).toBeVisible({ timeout: 15000 });
  });
});
