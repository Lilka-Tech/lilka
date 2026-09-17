import type { Page } from '@playwright/test';
import { expect, openAgentDraft, test } from '../chat-fixture';
import { toolCallFixture } from '../mocks/fixtures';

const AGENT_NAME = 'Assistente Geral';

function messages(page: Page) {
  return page.getByRole('region', { name: 'Conversation messages' });
}

test.describe('Git Tools', () => {
  test.beforeEach(async ({ page }) => {
    await openAgentDraft(page, AGENT_NAME);
  });

  test('git_status', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('git_status', { cwd: '/project' }, 'M src/main.ts\n?? new-file.ts'));
    await page.fill('textarea[aria-label="Message"]', 'Git status');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await expect(messages(page).getByText('git_status').first()).toBeVisible({ timeout: 15000 });
  });

  test('git_add', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('git_add', { files: ['src/main.ts'], cwd: '/project' }, 'Added 1 file'));
    await page.fill('textarea[aria-label="Message"]', 'Git add');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await expect(messages(page).getByText('git_add').first()).toBeVisible({ timeout: 15000 });
  });

  test('git_commit', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('git_commit', { message: 'fix: bug', cwd: '/project' }, '[main abc1234] fix: bug'));
    await page.fill('textarea[aria-label="Message"]', 'Git commit');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await expect(messages(page).getByText('git_commit').first()).toBeVisible({ timeout: 15000 });
  });

  test('git_log', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('git_log', { limit: 5, cwd: '/project' }, 'abc1234 fix: bug\ndef5678 feat: new'));
    await page.fill('textarea[aria-label="Message"]', 'Git log');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await expect(messages(page).getByText('git_log').first()).toBeVisible({ timeout: 15000 });
  });

  test('git_diff', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('git_diff', { cwd: '/project' }, '--- a/f.ts\n+++ b/f.ts\n@@ -1 +1 @@'));
    await page.fill('textarea[aria-label="Message"]', 'Git diff');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await expect(messages(page).getByText('git_diff').first()).toBeVisible({ timeout: 15000 });
  });

  test('git_push', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('git_push', { remote: 'origin', branch: 'main', cwd: '/project' }, 'Pushed to origin/main'));
    await page.fill('textarea[aria-label="Message"]', 'Git push');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await expect(messages(page).getByText('git_push').first()).toBeVisible({ timeout: 15000 });
  });

  test('git_pull', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('git_pull', { remote: 'origin', branch: 'main', cwd: '/project' }, 'Already up to date.'));
    await page.fill('textarea[aria-label="Message"]', 'Git pull');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await expect(messages(page).getByText('git_pull').first()).toBeVisible({ timeout: 15000 });
  });

  test('git_fetch', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('git_fetch', { remote: 'origin', cwd: '/project' }, 'Fetched'));
    await page.fill('textarea[aria-label="Message"]', 'Git fetch');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await expect(messages(page).getByText('git_fetch').first()).toBeVisible({ timeout: 15000 });
  });

  test('git_remote_list', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('git_remote_list', { cwd: '/project' }, 'origin\thttps://github.com/user/repo.git (fetch)'));
    await page.fill('textarea[aria-label="Message"]', 'Git remote list');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await expect(messages(page).getByText('git_remote_list').first()).toBeVisible({ timeout: 15000 });
  });

  test('git_clone', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('git_clone', { url: 'https://github.com/user/repo.git', destination: '/tmp/repo' }, 'Cloned'));
    await page.fill('textarea[aria-label="Message"]', 'Git clone');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await expect(messages(page).getByText('git_clone').first()).toBeVisible({ timeout: 15000 });
  });

  test('git_branch_list', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('git_branch_list', { cwd: '/project' }, '* main\n  develop\n  feature/x'));
    await page.fill('textarea[aria-label="Message"]', 'List branches');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await expect(messages(page).getByText('git_branch_list').first()).toBeVisible({ timeout: 15000 });
  });

  test('git_branch_create', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('git_branch_create', { name: 'feature/new', cwd: '/project' }, 'Created branch feature/new'));
    await page.fill('textarea[aria-label="Message"]', 'Create branch');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await expect(messages(page).getByText('git_branch_create').first()).toBeVisible({ timeout: 15000 });
  });

  test('git_branch_checkout', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('git_branch_checkout', { name: 'develop', cwd: '/project' }, 'Switched to branch develop'));
    await page.fill('textarea[aria-label="Message"]', 'Checkout branch');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await expect(messages(page).getByText('git_branch_checkout').first()).toBeVisible({ timeout: 15000 });
  });

  test('git_branch_delete', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('git_branch_delete', { name: 'old-branch', cwd: '/project' }, 'Deleted branch old-branch'));
    await page.fill('textarea[aria-label="Message"]', 'Delete branch');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await expect(messages(page).getByText('git_branch_delete').first()).toBeVisible({ timeout: 15000 });
  });

  test('git_branch_merge', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('git_branch_merge', { branch: 'feature/x', cwd: '/project' }, 'Merge made by recursive'));
    await page.fill('textarea[aria-label="Message"]', 'Merge branch');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await expect(messages(page).getByText('git_branch_merge').first()).toBeVisible({ timeout: 15000 });
  });

  test('git_stash', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('git_stash', { cwd: '/project' }, 'Saved working directory'));
    await page.fill('textarea[aria-label="Message"]', 'Stash');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await expect(messages(page).getByText('git_stash').first()).toBeVisible({ timeout: 15000 });
  });

  test('git_stash_list', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('git_stash_list', { cwd: '/project' }, 'stash@{0}: WIP on main'));
    await page.fill('textarea[aria-label="Message"]', 'Stash list');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await expect(messages(page).getByText('git_stash_list').first()).toBeVisible({ timeout: 15000 });
  });

  test('git_stash_pop', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('git_stash_pop', { cwd: '/project' }, 'Dropped stash@{0}'));
    await page.fill('textarea[aria-label="Message"]', 'Stash pop');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await expect(messages(page).getByText('git_stash_pop').first()).toBeVisible({ timeout: 15000 });
  });

  test('git_stash_apply', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('git_stash_apply', { index: 0, cwd: '/project' }, 'Applied stash@{0}'));
    await page.fill('textarea[aria-label="Message"]', 'Stash apply');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await expect(messages(page).getByText('git_stash_apply').first()).toBeVisible({ timeout: 15000 });
  });

  test('git_stash_drop', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('git_stash_drop', { index: 0, cwd: '/project' }, 'Dropped stash@{0}'));
    await page.fill('textarea[aria-label="Message"]', 'Stash drop');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await expect(messages(page).getByText('git_stash_drop').first()).toBeVisible({ timeout: 15000 });
  });

  test('git_tag_list', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('git_tag_list', { cwd: '/project' }, 'v1.0.0\nv1.1.0'));
    await page.fill('textarea[aria-label="Message"]', 'List tags');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await expect(messages(page).getByText('git_tag_list').first()).toBeVisible({ timeout: 15000 });
  });

  test('git_tag_create', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('git_tag_create', { name: 'v2.0.0', message: 'Release', cwd: '/project' }, 'Created tag v2.0.0'));
    await page.fill('textarea[aria-label="Message"]', 'Create tag');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await expect(messages(page).getByText('git_tag_create').first()).toBeVisible({ timeout: 15000 });
  });

  test('git_tag_delete', async ({ page, mockApi }) => {
    await mockApi.registerFixture(AGENT_NAME, toolCallFixture('git_tag_delete', { name: 'v0.1.0', cwd: '/project' }, 'Deleted tag v0.1.0'));
    await page.fill('textarea[aria-label="Message"]', 'Delete tag');
    await page.press('textarea[aria-label="Message"]', 'Enter');
    await expect(messages(page).getByText('git_tag_delete').first()).toBeVisible({ timeout: 15000 });
  });
});
