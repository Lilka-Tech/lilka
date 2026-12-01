import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { openExplorerFile, waitForCodeExplorer } from '../../code/helpers/code-ui';
import { expect, test } from '../agency-fixture';
import { finalizeAgencyTaskResponse } from '../helpers/fixture-builders';

test('agency worktree appears through live catalog refresh and opens its files before returning to main', async ({ page, agencyApi }, testInfo) => {
  test.setTimeout(120_000);
  page.setDefaultTimeout(15_000);
  const workspace = realpathSync(mkdtempSync(join(tmpdir(), 'lilka-worktree-ui-')));
  const server = readFileSync(resolve('test/e2e/lilka/agency/.server-url'), 'utf8').trim();
  const mutate = async (name: string, input: unknown) => {
    const response = await fetch(`${server}/trpc/${name}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input) });
    const body = await response.json();
    expect(response.ok, JSON.stringify(body)).toBe(true);
    return body.result.data;
  };
  const styleWarnings: string[] = [];
  page.on('console', (message) => {
    if (message.text().includes('Removing a style property')) styleWarnings.push(message.text());
  });
  let worktreePath: string | undefined;
  try {
    execFileSync('git', ['init', '--quiet', '--initial-branch=main'], { cwd: workspace });
    writeFileSync(join(workspace, 'README.md'), 'MAIN_WORKSPACE_QA\n');
    execFileSync('git', ['add', 'README.md'], { cwd: workspace });
    execFileSync('git', ['-c', 'user.name=Isolated QA', '-c', 'user.email=qa@example.invalid', 'commit', '--quiet', '-m', 'fixture: initial workspace'], {
      cwd: workspace,
    });
    const seed = await agencyApi.seed({
      agencyName: 'Worktree UI agency',
      agents: ['Worktree QA'],
      steps: [{ name: 'Inspect isolated workspace', order: 0, agentName: 'Worktree QA' }],
    });
    const project = await mutate('projectRouter.createProject', { name: 'Worktree UI project', localFolderPath: workspace });
    await mutate('projectRouter.linkAgent', { projectId: project.id, agentId: seed.agentIds['Worktree QA'] });
    await mutate('projectRouter.linkAgency', { projectId: project.id, agencyId: seed.agencyId });
    await agencyApi.registerStepFixture(
      seed.stepIds['Inspect isolated workspace'],
      finalizeAgencyTaskResponse(seed.stepIds.Finalizado, 'Isolated execution PASS'),
    );
    const refreshedCatalogs: unknown[] = [];
    page.on('response', async (response) => {
      if (response.url().includes('worktreeRouter.listProjectWorktrees') && response.ok()) {
        try {
          refreshedCatalogs.push(await response.json());
        } catch {}
      }
    });
    await page.goto(`/projects/${project.id}/work?view=agencies&agency=${seed.agencyId}`);
    await page.evaluate(() => {
      (window as unknown as { qaWorktreeDocument: string }).qaWorktreeDocument = 'same-document';
    });
    const switcher = page.getByRole('button', { name: 'Worktrees for Worktree UI project', exact: true });
    await switcher.click();
    await expect(page.getByRole('menuitemradio', { name: 'main', exact: true })).toBeVisible();
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Create task', exact: true }).click();
    const form = page.getByRole('dialog', { name: 'Create task', exact: true });
    await form.getByPlaceholder('Describe the task for the agency…').fill('Create isolated worktree through UI');
    await form.getByRole('switch', { name: 'Separate worktree', exact: true }).click();
    await expect(form.getByRole('switch', { name: 'Separate worktree', exact: true })).toHaveAttribute('aria-checked', 'true');
    const created = page.waitForResponse((response) => response.url().includes('taskRouter.createTask') && response.request().method() === 'POST');
    await form.getByRole('button', { name: 'Run', exact: true }).click();
    expect((await created).ok()).toBe(true);
    await expect.poll(async () => (await agencyApi.queryTasksByAgency(seed.agencyId))[0]?.status, { timeout: 30_000 }).toBe('completed');
    const [task] = await agencyApi.queryTasksByAgency(seed.agencyId);
    const detailResponse = await fetch(`${server}/trpc/taskRouter.queryTaskById?input=${encodeURIComponent(JSON.stringify({ id: task.id }))}`);
    const detail = (await detailResponse.json()).result.data;
    worktreePath = detail.worktreePath ?? detail.context?.worktree?.worktreePath ?? detail.context?.currentPath;
    expect(worktreePath).toBeTruthy();
    expect(worktreePath).not.toBe(workspace);
    // The selector stays closed here: prove task-updated refresh, independently of refetch-on-open.
    await expect.poll(() => refreshedCatalogs.some((catalog) => JSON.stringify(catalog).includes(worktreePath!)), { timeout: 15_000 }).toBe(true);
    // A deterministic QA marker is written through the real scoped filesystem API; the model transport is controlled.
    await mutate('filesystemRouter.writeFile', {
      path: join(worktreePath!, 'isolated-marker.txt'),
      content: 'ISOLATED_WORKTREE_QA\n',
      projectRoot: worktreePath,
      createOnly: true,
    });
    await mutate('filesystemRouter.writeFile', { path: join(worktreePath!, 'README.md'), content: 'ISOLATED_README_QA\n', projectRoot: worktreePath });
    await switcher.click();
    const branch = page.getByRole('menuitemradio').filter({ hasText: /lilka\/task-/ });
    await expect(branch).toHaveCount(1);
    await branch.click();
    await expect(switcher).toContainText('lilka/task-');
    await waitForCodeExplorer(page);
    await openExplorerFile(page, 'isolated-marker.txt');
    await expect(page.getByRole('tablist', { name: 'Open files' }).getByText('isolated-marker.txt', { exact: true })).toBeVisible();
    await expect(page.locator('.monaco-editor .view-lines').last()).toContainText('ISOLATED_WORKTREE_QA');
    await switcher.click();
    await page.getByRole('menuitemradio', { name: 'main', exact: true }).click();
    await expect(switcher).toHaveText('Main workspace');
    await waitForCodeExplorer(page);
    await expect(page.getByRole('button', { name: 'Open file isolated-marker.txt', exact: true })).toHaveCount(0);
    await openExplorerFile(page, 'README.md');
    await expect(page.getByRole('region', { name: 'Workspace files', exact: true }).getByText('MAIN_WORKSPACE_QA', { exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Could not open the file', exact: true })).toHaveCount(0);
    expect(readFileSync(join(workspace, 'README.md'), 'utf8')).toBe('MAIN_WORKSPACE_QA\n');
    expect(await page.evaluate(() => (window as unknown as { qaWorktreeDocument: string }).qaWorktreeDocument)).toBe('same-document');
    expect(styleWarnings).toEqual([]);
    await page.screenshot({ path: testInfo.outputPath('returned-main-workspace.png') });
    writeFileSync(
      testInfo.outputPath('worktree-evidence.json'),
      JSON.stringify(
        { taskId: task.id, status: detail.status, worktreePath, liveCatalogObservedBeforeOpening: true, markerOpened: true, mainRestored: true },
        null,
        2,
      ),
    );
  } finally {
    if (worktreePath && worktreePath !== workspace) {
      try {
        execFileSync('git', ['worktree', 'remove', '--force', worktreePath], { cwd: workspace });
      } catch {}
    }
    rmSync(workspace, { recursive: true, force: true });
  }
});
