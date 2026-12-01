import { mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { expect, test } from '../agency-fixture';
import { slowResponse } from '../helpers/fixture-builders';

test('Work starts an agency in a plain folder and interrupts the observed running execution through UI', async ({ page, agencyApi }, testInfo) => {
  test.setTimeout(60_000);
  const workspace = realpathSync(mkdtempSync(join(tmpdir(), 'lilka-cancel-plain-ui-')));
  const server = readFileSync(resolve('test/e2e/lilka/agency/.server-url'), 'utf8').trim();
  const mutate = async (name: string, input: unknown) => {
    const response = await fetch(`${server}/trpc/${name}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input) });
    expect(response.ok, await response.clone().text()).toBe(true);
    return (await response.json()).result.data;
  };
  try {
    const support = await agencyApi.seed({
      agencyName: 'Plain folder cancellation QA',
      agents: ['Slow plain QA'],
      steps: [{ name: 'Observed long execution', order: 0, agentName: 'Slow plain QA' }],
    });
    const project = await mutate('projectRouter.createProject', { name: 'Plain cancellation UI QA', localFolderPath: workspace });
    await mutate('projectRouter.linkAgent', { projectId: project.id, agentId: support.agentIds['Slow plain QA'] });
    await mutate('projectRouter.linkAgency', { projectId: project.id, agencyId: support.agencyId });
    await agencyApi.registerStepFixture(support.stepIds['Observed long execution'], slowResponse(2000, 'interruptible', 100));
    await page.goto(`/projects/${project.id}/work?view=agencies&agency=${support.agencyId}`);
    await page.getByRole('button', { name: 'Create task', exact: true }).click();
    const form = page.getByRole('dialog', { name: 'Create task', exact: true });
    await form.getByPlaceholder('Describe the task for the agency…').fill('UI interrupt plain workspace');
    const created = page.waitForResponse((response) => response.url().includes('taskRouter.createTask') && response.request().method() === 'POST');
    await form.getByRole('button', { name: 'Run', exact: true }).click();
    const createResponse = await created;
    expect(createResponse.ok(), await createResponse.text()).toBe(true);
    await expect
      .poll(
        async () => {
          const tasks = await agencyApi.queryTasksByAgency(support.agencyId);
          return (
            tasks[0]?.status === 'running' && tasks[0]?.stepExecutions?.some((step) => step.stepName === 'Observed long execution' && step.status === 'running')
          );
        },
        { timeout: 10_000 },
      )
      .toBe(true);
    const [running] = await agencyApi.queryTasksByAgency(support.agencyId);
    await page.getByRole('button', { name: /^Open history for task UI interrupt plain workspace.*running$/ }).click();
    await page.screenshot({ path: testInfo.outputPath('observed-running.png') });
    const cancelled = page.waitForResponse((response) => response.url().includes('taskRouter.cancelTask') && response.request().method() === 'POST');
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    expect((await cancelled).ok()).toBe(true);
    await expect
      .poll(async () => {
        const current = await agencyApi.queryTask(running.id);
        return current.status === 'cancelled' && !current.stepExecutions?.some((step) => step.status === 'running');
      })
      .toBe(true);
    const persisted = await (await fetch(`${server}/__e2e/persisted-task/${running.id}`)).json();
    expect(persisted.status).toBe('cancelled');
    expect(JSON.parse(persisted.stepExecutions).some((step: { status: string }) => step.status === 'running')).toBe(false);
    await page.reload();
    await expect(page.getByText('Cancelled', { exact: true }).first()).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('cancelled-after-reload.png') });
    await testInfo.attach('persisted-cancelled-task', {
      body: JSON.stringify({ id: running.id, status: persisted.status, stepExecutions: JSON.parse(persisted.stepExecutions) }),
      contentType: 'application/json',
    });
  } finally {
    rmSync(workspace, { recursive: true, force: true });
  }
});
