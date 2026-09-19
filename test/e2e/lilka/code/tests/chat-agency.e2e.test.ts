import type { Page } from '@playwright/test';
import { finalizeAgencyTaskResponse, sendTaskResponse } from '../../agency/helpers/fixture-builders';
import { expect, test } from '../code-fixture';
import { errorResponse } from '../helpers/fixture-builders';

async function pickAgency(page: Page, name: string) {
  await page.reload();
  await page.getByRole('button', { name: /^Agencies(?: \d+)?$/ }).click();
  await page.getByRole('listbox', { name: 'Linked agencies' }).getByText(name, { exact: true }).click();
}

async function runTask(page: Page, input: string) {
  const close = page.getByRole('button', {
    name: 'Close task history',
    exact: true,
  });
  if (await close.isVisible()) await close.click();
  await page.getByRole('button', { name: 'Create task', exact: true }).click();
  const form = page.getByRole('dialog', { name: 'Create task' });
  await form.locator('textarea').fill(input);
  await form.getByRole('button', { name: 'Run', exact: true }).click();
  await expect(form).not.toBeVisible();
  await page.getByText(input, { exact: true }).first().click();
}

test.describe('Work agency execution', () => {
  test('routes through three steps and renders the final output', async ({ page, mockApi }) => {
    const seed = await mockApi.seedAgency({
      agencyName: 'Code Review Agency',
      agents: ['Analyzer', 'Reviewer', 'Reporter'],
      steps: [
        { name: 'Analyze', order: 0, agentName: 'Analyzer' },
        { name: 'Review', order: 1, agentName: 'Reviewer' },
        { name: 'Report', order: 2, agentName: 'Reporter' },
      ],
    });
    await mockApi.registerStepFixture(seed.stepIds.Analyze, sendTaskResponse('Analysis found 3 issues', seed.stepIds.Review));
    await mockApi.registerStepFixture(seed.stepIds.Review, sendTaskResponse('Review confirmed 2 issues', seed.stepIds.Report));
    await mockApi.registerStepFixture(seed.stepIds.Report, finalizeAgencyTaskResponse(seed.stepIds.Finalizado, 'Report: all issues resolved'));
    await pickAgency(page, 'Code Review Agency');
    await runTask(page, 'Review my code for issues');
    await expect(page.getByText('Report: all issues resolved').first()).toBeVisible({ timeout: 30_000 });
    expect((await mockApi.generationLog()).map((entry) => entry.agentName)).toEqual(['Analyzer', 'Reviewer', 'Reporter']);
  });

  test('renders a failed step without claiming completion', async ({ page, mockApi }) => {
    const seed = await mockApi.seedAgency({
      agencyName: 'Error Agency',
      agents: ['Faulty'],
      steps: [{ name: 'FaultyStep', order: 0, agentName: 'Faulty', maxRetries: 0 }],
    });
    await mockApi.registerStepFixture(seed.stepIds.FaultyStep, errorResponse('Step execution failed: model overloaded'));
    await pickAgency(page, 'Error Agency');
    await runTask(page, 'Trigger failure');
    await expect(
      page.getByRole('button', {
        name: 'Open history for task Trigger failure, step Failed, failed',
        exact: true,
      }),
    ).toBeVisible({
      timeout: 30_000,
    });
    await page.getByRole('tab', { name: 'Live execution', exact: true }).click();
    await expect(page.getByText(/model overloaded/).first()).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.getByLabel('Status: completed')).toHaveCount(0);
  });

  test('keeps completed output when reopening task history', async ({ page, mockApi }) => {
    const seed = await mockApi.seedAgency({
      agencyName: 'Persistent Agency',
      agents: ['Writer'],
      steps: [{ name: 'Write', order: 0, agentName: 'Writer' }],
    });
    await mockApi.registerStepFixture(seed.stepIds.Write, finalizeAgencyTaskResponse(seed.stepIds.Finalizado, 'Persistent task output'));
    await pickAgency(page, 'Persistent Agency');
    await runTask(page, 'Write a report');
    await expect(page.getByText('Persistent task output').first()).toBeVisible({
      timeout: 30_000,
    });
    await page.reload();
    await expect(page.getByText('Persistent task output').first()).toBeVisible({
      timeout: 15_000,
    });
  });

  test('runs two tasks on the same agency without reusing their responses', async ({ page, mockApi }) => {
    const seed = await mockApi.seedAgency({
      agencyName: 'Sequential Tasks Agency',
      agents: ['Worker'],
      steps: [{ name: 'Execute', order: 0, agentName: 'Worker' }],
    });
    await mockApi.registerStepFixture(seed.stepIds.Execute, finalizeAgencyTaskResponse(seed.stepIds.Finalizado, 'Task 1 done'));
    await mockApi.registerStepFixture(seed.stepIds.Execute, finalizeAgencyTaskResponse(seed.stepIds.Finalizado, 'Task 2 done'));
    await pickAgency(page, 'Sequential Tasks Agency');
    await runTask(page, 'First task');
    await expect(page.getByText('Task 1 done').first()).toBeVisible({
      timeout: 30_000,
    });
    await runTask(page, 'Second task');
    await expect(page.getByText('Task 2 done').first()).toBeVisible({
      timeout: 30_000,
    });
    expect(await mockApi.generationLog()).toHaveLength(2);
  });
});
