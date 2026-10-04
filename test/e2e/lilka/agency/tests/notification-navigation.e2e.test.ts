import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { expect, test } from '../agency-fixture';
import { finalizeAgencyTaskResponse } from '../helpers/fixture-builders';

// Real task completion, notification, project switching, and UI routing.
test.use({ actionTimeout: 15_000 });
test('notification opens its task project and leaves workspace navigation available', async ({ page, agencyApi }, testInfo) => {
  test.setTimeout(120_000);
  const folders: string[] = [];
  const server = readFileSync(resolve('test/e2e/lilka/agency/.server-url'), 'utf8').trim();
  async function mutate(procedure: string, input: unknown) {
    const response = await fetch(`${server}/trpc/${procedure}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
    const body = await response.json();
    expect(response.ok, JSON.stringify(body)).toBe(true);
    return body.result.data;
  }
  async function project(name: string) {
    const folder = realpathSync(mkdtempSync(join(tmpdir(), 'lilka-notification-')));
    folders.push(folder);
    execFileSync('git', ['init', '--quiet', '--initial-branch=main'], { cwd: folder });
    return mutate('projectRouter.createProject', { name, localFolderPath: folder });
  }
  try {
    const seed = await agencyApi.seed({
      agencyName: 'Notification navigation QA',
      agents: ['Notifier QA'],
      steps: [{ name: 'Verify', order: 0, agentName: 'Notifier QA' }],
    });
    const origin = await project('Notification origin');
    const other = await project('Last visited project');
    await mutate('projectRouter.linkAgency', { projectId: origin.id, agencyId: seed.agencyId });
    await agencyApi.registerStepFixture(seed.stepIds.Verify, finalizeAgencyTaskResponse(seed.stepIds.Finalizado, 'Notification navigation evidence'));
    const task = await mutate('taskRouter.createTask', {
      type: 'agency',
      agencyId: seed.agencyId,
      projectId: origin.id,
      input: 'Check notification navigation',
      autoStart: false,
    });
    await mutate('taskRouter.startTask', { id: task.id });
    expect((await agencyApi.waitForTask(task.id)).status).toBe('completed');
    await page.goto(`/projects/${origin.id}/work?view=agencies&agency=${seed.agencyId}&task=${task.id}`);
    await expect(page.getByRole('dialog', { name: `Task ${task.id.slice(0, 8)}`, exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Conversations', exact: true }).click();
    await expect(page).toHaveURL(`/projects/${origin.id}/work`);
    await expect(page.getByRole('dialog', { name: /^Task / })).toHaveCount(0);
    // Visiting a different project must not change the notification's destination.
    await page.goto(`/projects/${other.id}/work`);
    await expect(page.getByRole('button', { name: 'Conversations', exact: true })).toBeVisible();
    await page.getByRole('link', { name: 'Projects', exact: true }).click();
    await page.getByRole('button', { name: /notifications|inbox/i, exact: true }).click();
    await page.getByRole('button').filter({ hasText: 'Notification navigation QA concluída' }).click();
    await expect(page).toHaveURL(new RegExp(`/projects/${origin.id}/work\\?view=agencies&agency=${seed.agencyId}&task=${task.id}`));
    await expect(page.getByRole('dialog', { name: `Task ${task.id.slice(0, 8)}`, exact: true })).toBeVisible();
    await expect(page.getByRole('dialog', { name: /notifications|inbox/i })).toHaveCount(0);
    await page.screenshot({ path: testInfo.outputPath('notification-task-navigation.png') });
    await page.getByRole('button', { name: 'Conversations', exact: true }).click();
    await expect(page).toHaveURL(`/projects/${origin.id}/work`);
    // Exercise the app's public floating-notification entry event as well.
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('lilka:open-inbox-modal')));
    await expect(page.getByRole('dialog', { name: /notifications|inbox/i })).toBeVisible();
    await page
      .getByRole('dialog', { name: /notifications|inbox/i })
      .getByRole('button')
      .filter({ hasText: 'Notification navigation QA concluída' })
      .click();
    await expect(page.getByRole('dialog', { name: /notifications|inbox/i })).toHaveCount(0);
    await expect(page.getByRole('dialog', { name: `Task ${task.id.slice(0, 8)}`, exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Conversations', exact: true }).click();
    await page.getByRole('link', { name: 'Projects', exact: true }).click();
    await expect(page).toHaveURL('/projects');
  } finally {
    for (const folder of folders) rmSync(folder, { recursive: true, force: true });
  }
});
