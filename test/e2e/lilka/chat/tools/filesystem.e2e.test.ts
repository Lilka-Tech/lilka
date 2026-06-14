import { expect, test } from '../chat-fixture';
import { toolCallFixture } from '../mocks/fixtures';

const AGENT_NAME = 'E2E Agent';

test.describe('Filesystem Tools', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/chat');
    await page.waitForSelector('textarea');
  });

  test('file_read', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('file_read', { path: '/tmp/test.txt' }, 'Hello World'));
    await page.fill('textarea', 'Read file');
    await page.press('textarea', 'Enter');
    await expect(page.locator('text=file_read')).toBeVisible({ timeout: 15000 });
  });

  test('file_write', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('file_write', { path: '/tmp/out.txt', content: 'data' }, 'Written successfully'));
    await page.fill('textarea', 'Write file');
    await page.press('textarea', 'Enter');
    await expect(page.locator('text=file_write')).toBeVisible({ timeout: 15000 });
  });

  test('file_create', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('file_create', { path: '/tmp/new.txt', content: 'new' }, 'Created'));
    await page.fill('textarea', 'Create file');
    await page.press('textarea', 'Enter');
    await expect(page.locator('text=file_create')).toBeVisible({ timeout: 15000 });
  });

  test('file_append', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('file_append', { path: '/tmp/log.txt', content: 'line' }, 'Appended'));
    await page.fill('textarea', 'Append to file');
    await page.press('textarea', 'Enter');
    await expect(page.locator('text=file_append')).toBeVisible({ timeout: 15000 });
  });

  test('file_replace_text', async ({ page, mockApi }) => {
    await mockApi.registerFixture(
      AGENT_NAME,
      toolCallFixture('file_replace_text', { path: '/tmp/f.txt', search: 'old', replace: 'new' }, 'Replaced 1 occurrence'),
    );
    await page.fill('textarea', 'Replace text');
    await page.press('textarea', 'Enter');
    await expect(page.locator('text=file_replace_text')).toBeVisible({ timeout: 15000 });
  });

  test('file_line_count', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('file_line_count', { path: '/tmp/f.txt' }, '42'));
    await page.fill('textarea', 'Count lines');
    await page.press('textarea', 'Enter');
    await expect(page.locator('text=file_line_count')).toBeVisible({ timeout: 15000 });
  });

  test('file_stat', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('file_stat', { path: '/tmp/f.txt' }, { size: 1024, mtime: '2024-01-01' }));
    await page.fill('textarea', 'Stat file');
    await page.press('textarea', 'Enter');
    await expect(page.locator('text=file_stat')).toBeVisible({ timeout: 15000 });
  });

  test('file_read_range', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('file_read_range', { path: '/tmp/f.txt', startLine: 1, endLine: 10 }, 'lines 1-10 content'));
    await page.fill('textarea', 'Read range');
    await page.press('textarea', 'Enter');
    await expect(page.locator('text=file_read_range')).toBeVisible({ timeout: 15000 });
  });

  test('file_diff', async ({ page, mockApi }) => {
    await mockApi.registerFixture(
      AGENT_NAME,
      toolCallFixture('file_diff', { pathA: '/tmp/a.txt', pathB: '/tmp/b.txt' }, '--- a\n+++ b\n@@ -1 +1 @@\n-old\n+new'),
    );
    await page.fill('textarea', 'Diff files');
    await page.press('textarea', 'Enter');
    await expect(page.locator('text=file_diff')).toBeVisible({ timeout: 15000 });
  });

  test('file_delete', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('file_delete', { path: '/tmp/del.txt' }, 'Deleted'));
    await page.fill('textarea', 'Delete file');
    await page.press('textarea', 'Enter');
    await expect(page.locator('text=file_delete')).toBeVisible({ timeout: 15000 });
  });

  test('file_move', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('file_move', { source: '/tmp/a.txt', destination: '/tmp/b.txt' }, 'Moved'));
    await page.fill('textarea', 'Move file');
    await page.press('textarea', 'Enter');
    await expect(page.locator('text=file_move')).toBeVisible({ timeout: 15000 });
  });

  test('file_copy', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('file_copy', { source: '/tmp/a.txt', destination: '/tmp/c.txt' }, 'Copied'));
    await page.fill('textarea', 'Copy file');
    await page.press('textarea', 'Enter');
    await expect(page.locator('text=file_copy')).toBeVisible({ timeout: 15000 });
  });

  test('file_rename', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('file_rename', { path: '/tmp/old.txt', newName: 'new.txt' }, 'Renamed'));
    await page.fill('textarea', 'Rename file');
    await page.press('textarea', 'Enter');
    await expect(page.locator('text=file_rename')).toBeVisible({ timeout: 15000 });
  });

  test('file_search', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('file_search', { directory: '/tmp', pattern: '*.txt' }, ['a.txt', 'b.txt']));
    await page.fill('textarea', 'Search files');
    await page.press('textarea', 'Enter');
    await expect(page.locator('text=file_search')).toBeVisible({ timeout: 15000 });
  });

  test('dir_create', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('dir_create', { path: '/tmp/newdir' }, 'Directory created'));
    await page.fill('textarea', 'Create directory');
    await page.press('textarea', 'Enter');
    await expect(page.locator('text=dir_create')).toBeVisible({ timeout: 15000 });
  });
});
