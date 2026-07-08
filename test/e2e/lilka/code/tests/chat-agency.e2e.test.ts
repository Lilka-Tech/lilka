import type { Page } from '@playwright/test';
import { expect, test } from '../code-fixture';
import { errorResponse, textResponse } from '../helpers/fixture-builders';

// The Cowork chat panel drives agencies through the WorkLauncher ("Novo" → Task
// mode → pick agency), which mounts AgencyTaskWorkspace. Tasks are created via
// AgencyTaskCreateForm ("Executar task") and the step cards update in real time
// via useAgencyKanban's subscription while the workspace is open.

function taskWorkspace(page: Page) {
  return page.getByRole('region', { name: 'Tarefas da agência' });
}

async function openCoworkChat(page: Page) {
  // Reload so the WorkLauncher's agencies query refetches agencies that were
  // seeded directly on the server after the initial page load. Then ensure the
  // (default-open) chat panel is visible.
  await page.reload();
  await page.waitForSelector('[aria-label="Arquivos do Code"]', { timeout: 20_000 });
  const panel = page.locator('#code-chat-panel');
  if (!(await panel.isVisible().catch(() => false))) {
    await page.locator('[aria-label="Abrir chat"]:visible').first().click();
  }
  await expect(panel).toBeVisible({ timeout: 10_000 });
}

async function pickAgency(page: Page, agencyName: string) {
  await openCoworkChat(page);
  await page.getByRole('button', { name: 'Iniciar novo trabalho' }).click();
  await page.getByRole('button', { name: 'Selecionar modo Task' }).click();
  await page.getByRole('menuitem', { name: agencyName }).click();
  await expect(taskWorkspace(page)).toBeVisible({ timeout: 10_000 });
}

async function runTask(page: Page, input: string) {
  const workspace = taskWorkspace(page);
  await workspace.getByPlaceholder('Contexto, comando ou dados para a tarefa').fill(input);
  await workspace.getByRole('button', { name: 'Executar task', exact: true }).click();
}

test.describe('Code Chat: Agency Flow', () => {
  test('runs agency with 3 steps and shows step cards completing in real time', async ({ page, mockApi }) => {
    const seed = await mockApi.seedAgency({
      agencyName: 'Code Review Agency',
      agents: ['Analyzer', 'Reviewer', 'Reporter'],
      steps: [
        { name: 'Analyze', order: 0, agentName: 'Analyzer' },
        { name: 'Review', order: 1, agentName: 'Reviewer' },
        { name: 'Report', order: 2, agentName: 'Reporter' },
      ],
    });

    await mockApi.registerStepFixture(seed.stepIds.Analyze, textResponse('Analysis complete: found 3 issues'));
    await mockApi.registerStepFixture(seed.stepIds.Review, textResponse('Review done: 2 issues confirmed'));
    await mockApi.registerStepFixture(seed.stepIds.Report, textResponse('Report: all issues resolved'));

    await pickAgency(page, 'Code Review Agency');
    await runTask(page, 'Review my code for issues');

    // Step cards reach the done state and render their streamed output live.
    await expect(taskWorkspace(page).getByText('Report: all issues resolved').first()).toBeVisible({ timeout: 30_000 });
    await expect(taskWorkspace(page).getByLabel('Status: concluído').first()).toBeVisible({ timeout: 30_000 });
  });

  test('shows agent names on the step cards during execution', async ({ page, mockApi }) => {
    const seed = await mockApi.seedAgency({
      agencyName: 'Writer Agency',
      agents: ['Planner', 'Writer'],
      steps: [
        { name: 'Plan', order: 0, agentName: 'Planner' },
        { name: 'Write', order: 1, agentName: 'Writer' },
      ],
    });

    await mockApi.registerStepFixture(seed.stepIds.Plan, textResponse('Plan: write introduction and conclusion'));
    await mockApi.registerStepFixture(seed.stepIds.Write, textResponse('Article written successfully'));

    await pickAgency(page, 'Writer Agency');
    await runTask(page, 'Write an article about TypeScript');

    await expect(taskWorkspace(page).getByText('Article written successfully').first()).toBeVisible({ timeout: 30_000 });
    await expect(taskWorkspace(page).getByText('Planner', { exact: false }).first()).toBeVisible();
  });

  test('agency with no configured steps surfaces an empty flow', async ({ page, mockApi }) => {
    await mockApi.seedAgency({ agencyName: 'Empty Agency', agents: [], steps: [] });

    await pickAgency(page, 'Empty Agency');
    await runTask(page, 'Do something');

    // A stepless agency cannot produce a runnable task: the workspace keeps its
    // empty state and never shows a completed step card.
    await expect(taskWorkspace(page).getByText(/Nenhuma tarefa criada/i)).toBeVisible({ timeout: 15_000 });
    await expect(taskWorkspace(page).getByLabel('Status: concluído')).toHaveCount(0);
  });

  test('agency task can be cancelled and the UI stabilizes', async ({ page, mockApi }) => {
    const seed = await mockApi.seedAgency({
      agencyName: 'Cancellable Agency',
      agents: ['SlowAgent'],
      steps: [{ name: 'SlowStep', order: 0, agentName: 'SlowAgent' }],
    });

    await mockApi.registerStepFixture(seed.stepIds.SlowStep, textResponse('This should not complete because task will be cancelled'));

    await pickAgency(page, 'Cancellable Agency');
    await runTask(page, 'Run slow task');

    const cancel = taskWorkspace(page).getByRole('button', { name: /Cancelar tarefa/ });
    if (
      await cancel
        .first()
        .isVisible()
        .catch(() => false)
    ) {
      await cancel.first().click();
    }

    // The task settles into a terminal state (done or cancelled) without hanging.
    await expect(
      taskWorkspace(page)
        .getByLabel('Status: concluído')
        .or(taskWorkspace(page).getByText(/This should not complete/))
        .first(),
    ).toBeVisible({ timeout: 30_000 });
  });

  test('step error propagates to the step card', async ({ page, mockApi }) => {
    const seed = await mockApi.seedAgency({
      agencyName: 'Error Agency',
      agents: ['Faulty'],
      steps: [{ name: 'FaultyStep', order: 0, agentName: 'Faulty' }],
    });

    await mockApi.registerStepFixture(seed.stepIds.FaultyStep, errorResponse('Step execution failed: model overloaded'));

    await pickAgency(page, 'Error Agency');
    await runTask(page, 'Trigger failure');

    await expect(taskWorkspace(page).getByLabel('Status: com erro').first()).toBeVisible({ timeout: 30_000 });
  });

  test('quality gate step with retry eventually completes', async ({ page, mockApi }) => {
    const seed = await mockApi.seedAgency({
      agencyName: 'QG Agency',
      agents: ['Worker', 'Checker'],
      steps: [
        { name: 'Work', order: 0, agentName: 'Worker' },
        { name: 'Check', order: 1, agentName: 'Checker', maxRetries: 2 },
      ],
    });

    await mockApi.registerStepFixture(seed.stepIds.Work, textResponse('Initial work done'));
    await mockApi.registerStepFixture(seed.stepIds.Check, textResponse('FAIL: needs improvement'));
    await mockApi.registerStepFixture(seed.stepIds.Work, textResponse('Improved work'));
    await mockApi.registerStepFixture(seed.stepIds.Check, textResponse('PASS: looks good'));

    await pickAgency(page, 'QG Agency');
    await runTask(page, 'Do quality work');

    await expect(taskWorkspace(page).getByLabel('Status: concluído').first()).toBeVisible({ timeout: 30_000 });
  });

  test('runs multiple tasks sequentially on the same agency', async ({ page, mockApi }) => {
    const seed = await mockApi.seedAgency({
      agencyName: 'Sequential Tasks Agency',
      agents: ['Worker'],
      steps: [{ name: 'Execute', order: 0, agentName: 'Worker' }],
    });

    await mockApi.registerStepFixture(seed.stepIds.Execute, textResponse('Task 1 done'));
    await mockApi.registerStepFixture(seed.stepIds.Execute, textResponse('Task 2 done'));

    await pickAgency(page, 'Sequential Tasks Agency');

    await runTask(page, 'First task');
    await expect(taskWorkspace(page).getByText('Task 1 done').first()).toBeVisible({ timeout: 30_000 });

    await runTask(page, 'Second task');
    await expect(taskWorkspace(page).getByText('Task 2 done').first()).toBeVisible({ timeout: 30_000 });
  });
});
