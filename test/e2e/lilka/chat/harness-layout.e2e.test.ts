import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { expect, openAgentDraft, test } from './chat-fixture';

async function projectId(): Promise<string> {
  const base = readFileSync(resolve('test/e2e/lilka/chat/.server-url'), 'utf8').trim();
  const response = await fetch(`${base}/trpc/projectRouter.queryProjects`);
  return ((await response.json()) as { result: { data: Array<{ id: string }> } }).result.data[0].id;
}

test('guide type create/edit/delete, loading filters and narrow layout remain usable', async ({ page }) => {
  await page.goto(`/projects/${await projectId()}/harness/resources/guides`);
  await page.getByRole('button', { name: 'New Guide type', exact: true }).click();
  await page.getByRole('textbox', { name: 'Guide type name', exact: true }).fill('Offline smoke runbooks');
  await page.getByRole('textbox', { name: 'Guide type folder name', exact: true }).fill('offline-smoke');
  await page.getByRole('textbox', { name: 'Guide type description', exact: true }).fill('Local validation only');
  await page.getByRole('button', { name: 'Create Guide type', exact: true }).click();
  const manager = page.getByRole('region', {
    name: 'Guide types',
    exact: true,
  });
  await expect(manager.getByText('Offline smoke runbooks', { exact: true })).toBeVisible();
  await expect(manager.getByText('guides/offline-smoke/', { exact: true })).toBeVisible();
  await manager.getByRole('button', { name: 'Edit', exact: true }).click();
  await page.getByRole('textbox', { name: 'Guide type name', exact: true }).fill('Verified runbooks');
  await page.getByRole('button', { name: 'Save Guide type', exact: true }).click();
  await page.reload();
  await expect(manager.getByText('Verified runbooks', { exact: true })).toBeVisible();
  await page.getByLabel('Filter Guides by loading policy', { exact: true }).selectOption('on-demand');
  await expect(page.getByRole('button', { name: /^agents\.md/ })).toHaveCount(0);
  await page.getByLabel('Filter Guides by loading policy', { exact: true }).selectOption('');
  await expect(page.getByRole('button', { name: /^agents\.md/ })).toBeVisible();
  await page.setViewportSize({ width: 390, height: 1000 });
  await manager.scrollIntoViewIfNeeded();
  await expect(manager.getByRole('button', { name: 'Edit', exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.screenshot({ path: resolve('output/playwright/guides-390.png') });
  await manager.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(manager.getByText('Verified runbooks', { exact: true })).toHaveCount(0);
  await page.reload();
  await expect(manager).toBeVisible();
  await expect(manager.getByText('Verified runbooks', { exact: true })).toHaveCount(0);
  await page.screenshot({
    path: resolve('output/playwright/guides-after-delete.png'),
  });
});

test('project switcher and sliding workspace sidebars preserve the chat composer', async ({ page }) => {
  await openAgentDraft(page);
  await expect
    .poll(async () => {
      const left = await page.getByRole('complementary', { name: 'Conversation list', exact: true }).boundingBox();
      const right = await page.getByRole('complementary', { name: 'Workspace files', exact: true }).boundingBox();
      return !!left && !!right && Math.round(left.x) >= 0 && Math.round(right.x + right.width) <= page.viewportSize()!.width;
    })
    .toBe(true);
  await page.getByRole('button', { name: /^Current project:/ }).click();
  await expect(page.getByRole('menu', { name: 'Select project', exact: true })).toBeVisible();
  await expect(page.getByRole('menuitemradio', { checked: true })).toHaveCount(1);
  await page.getByRole('menu', { name: 'Select project', exact: true }).screenshot({
    path: resolve('output/playwright/project-switcher-menu.png'),
  });
  await page.screenshot({
    path: resolve('output/playwright/project-switcher.png'),
  });
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu', { name: 'Select project', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Hide conversation list', exact: true }).click();
  await expect(page.getByRole('complementary', { name: 'Conversation list', exact: true })).not.toBeVisible();
  await page.getByRole('button', { name: 'Show conversation list', exact: true }).click();
  await expect(page.getByRole('complementary', { name: 'Conversation list', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Hide side panel', exact: true }).click();
  await expect(page.getByRole('complementary', { name: 'Workspace files', exact: true })).not.toBeVisible();
  await page.getByRole('button', { name: 'Show files and terminals', exact: true }).click();
  await expect(page.getByRole('complementary', { name: 'Workspace files', exact: true })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Message', exact: true })).toBeEnabled();
  await expect
    .poll(async () => {
      const box = await page.getByRole('complementary', { name: 'Workspace files', exact: true }).boundingBox();
      return Math.round((box?.x ?? Number.POSITIVE_INFINITY) + (box?.width ?? 0));
    })
    .toBeLessThanOrEqual(page.viewportSize()!.width);
  await page.mouse.move(600, 300);
  await page.getByRole('textbox', { name: 'Message', exact: true }).focus();
  await expect
    .poll(() => page.getByRole('button', { name: 'Hide side panel', exact: true }).evaluate((button) => getComputedStyle(button, '::after').opacity))
    .toBe('0');
  await page.screenshot({
    path: resolve('output/playwright/workspace-sidebars.png'),
  });
});

test('project switcher navigates to a second isolated project and back', async ({ page }) => {
  const originalId = await projectId();
  const base = readFileSync(resolve('test/e2e/lilka/chat/.server-url'), 'utf8').trim();
  const name = `Offline switcher ${Date.now()}`;
  const folder = mkdtempSync(join(tmpdir(), 'lilka-switcher-e2e-'));
  execFileSync('git', ['init', '--quiet', '--initial-branch=main'], {
    cwd: folder,
  });
  const response = await fetch(`${base}/trpc/projectRouter.createProject`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, localFolderPath: folder }),
  });
  expect(response.ok).toBe(true);
  const created = ((await response.json()) as { result: { data: { id: string } } }).result.data;
  try {
    await page.goto(`/projects/${originalId}/work`);
    await page.getByRole('button', { name: /^Current project:/ }).click();
    await page.getByRole('menuitemradio').filter({ hasText: name }).click();
    await expect(page).toHaveURL(new RegExp(`/projects/${created.id}/work$`));
    await expect(
      page.getByRole('button', {
        name: `Current project: ${name}`,
        exact: true,
      }),
    ).toBeVisible();
    await page.getByRole('button', { name: `Current project: ${name}`, exact: true }).click();
    await expect(page.getByRole('menuitemradio', { checked: true })).toContainText(name);
    await page.getByRole('menuitemradio', { checked: false }).click();
    await expect(page).toHaveURL(new RegExp(`/projects/${originalId}/work$`));
  } finally {
    const removed = await fetch(`${base}/trpc/projectRouter.deleteProject`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: created.id }),
    });
    expect(removed.ok).toBe(true);
    rmSync(folder, { recursive: true, force: true });
  }
});
