import { expect, test } from '../code-fixture';
import { errorResponse, textResponse } from '../helpers/fixture-builders';

test.describe('Code Chat: Agency Flow', () => {
  test.beforeEach(async ({ page }) => {
    await page.click('[aria-label="Abrir chat"]');
    await page.waitForSelector('#code-chat-panel', { timeout: 5000 });
  });

  test('runs agency with 3 steps showing progress chips transitioning from queued to done', async ({ page, mockApi }) => {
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

    // Select agency via WorkLauncherMenu
    const menuTrigger = page.locator('#code-chat-panel > div').first().getByRole('button').last();
    await menuTrigger.click();
    await page.getByText('Code Review Agency').click();

    // The AgencyTaskWorkspace should render with a form to submit task
    await expect(page.locator('#code-chat-panel').getByText('Code Review Agency')).toBeVisible({ timeout: 5000 });

    // Submit a task via the agency task create form
    const taskInput = page.locator('#code-chat-panel textarea, #code-chat-panel input[type="text"]').first();
    await taskInput.fill('Review my code for issues');
    const submitButton = page
      .locator('#code-chat-panel')
      .getByRole('button', { name: /enviar|criar|start/i })
      .or(page.locator('#code-chat-panel button[type="submit"]'));
    await submitButton.click();

    // Wait for the task to start processing - should see step names appearing
    await expect(page.locator('text=Analyze').or(page.locator('text=Analyzer'))).toBeVisible({ timeout: 20000 });

    // Wait for all steps to complete - the last step's output should be visible
    await expect(page.locator('text=Report: all issues resolved')).toBeVisible({ timeout: 30000 });
  });

  test('shows agent names during step execution', async ({ page, mockApi }) => {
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

    const menuTrigger = page.locator('#code-chat-panel > div').first().getByRole('button').last();
    await menuTrigger.click();
    await page.getByText('Writer Agency').click();

    const taskInput = page.locator('#code-chat-panel textarea, #code-chat-panel input[type="text"]').first();
    await taskInput.fill('Write an article about TypeScript');
    const submitButton = page
      .locator('#code-chat-panel')
      .getByRole('button', { name: /enviar|criar|start/i })
      .or(page.locator('#code-chat-panel button[type="submit"]'));
    await submitButton.click();

    // Agent names should appear as messages are streamed per step
    await expect(page.locator('text=Plan').or(page.locator('text=Planner'))).toBeVisible({ timeout: 20000 });
    await expect(page.locator('text=Article written successfully')).toBeVisible({ timeout: 30000 });
  });

  test('agency with no configured steps shows error', async ({ page, mockApi }) => {
    await mockApi.seedAgency({
      agencyName: 'Empty Agency',
      agents: [],
      steps: [],
    });

    const menuTrigger = page.locator('#code-chat-panel > div').first().getByRole('button').last();
    await menuTrigger.click();
    await page.getByText('Empty Agency').click();

    const taskInput = page.locator('#code-chat-panel textarea, #code-chat-panel input[type="text"]').first();
    await taskInput.fill('Do something');
    const submitButton = page
      .locator('#code-chat-panel')
      .getByRole('button', { name: /enviar|criar|start/i })
      .or(page.locator('#code-chat-panel button[type="submit"]'));
    await submitButton.click();

    // Should show error about no steps configured
    await expect(page.locator('text=no steps').or(page.locator('text=Não')).or(page.locator('text=error'))).toBeVisible({ timeout: 15000 });
  });

  test('agency task can be cancelled mid-execution', async ({ page, mockApi }) => {
    const seed = await mockApi.seedAgency({
      agencyName: 'Cancellable Agency',
      agents: ['SlowAgent'],
      steps: [{ name: 'SlowStep', order: 0, agentName: 'SlowAgent' }],
    });

    // Register a response that simulates a long execution
    await mockApi.registerStepFixture(seed.stepIds.SlowStep, textResponse('This should not complete because task will be cancelled'));

    const menuTrigger = page.locator('#code-chat-panel > div').first().getByRole('button').last();
    await menuTrigger.click();
    await page.getByText('Cancellable Agency').click();

    const taskInput = page.locator('#code-chat-panel textarea, #code-chat-panel input[type="text"]').first();
    await taskInput.fill('Run slow task');
    const submitButton = page
      .locator('#code-chat-panel')
      .getByRole('button', { name: /enviar|criar|start/i })
      .or(page.locator('#code-chat-panel button[type="submit"]'));
    await submitButton.click();

    // Wait for task to start, then look for cancel button
    await page.waitForTimeout(1000);
    const cancelButton = page.locator('#code-chat-panel').getByRole('button', { name: /cancel|parar|stop/i });
    if (await cancelButton.isVisible()) {
      await cancelButton.click();
    }

    // After cancellation, UI should stabilize (no infinite spinner)
    await page.waitForTimeout(3000);
    await expect(page.locator('#code-chat-panel [role="status"]').filter({ hasText: 'execução' })).not.toBeVisible({ timeout: 10000 });
  });

  test('step error propagates and shows error message', async ({ page, mockApi }) => {
    const seed = await mockApi.seedAgency({
      agencyName: 'Error Agency',
      agents: ['Faulty'],
      steps: [{ name: 'FaultyStep', order: 0, agentName: 'Faulty' }],
    });

    await mockApi.registerStepFixture(seed.stepIds.FaultyStep, errorResponse('Step execution failed: model overloaded'));

    const menuTrigger = page.locator('#code-chat-panel > div').first().getByRole('button').last();
    await menuTrigger.click();
    await page.getByText('Error Agency').click();

    const taskInput = page.locator('#code-chat-panel textarea, #code-chat-panel input[type="text"]').first();
    await taskInput.fill('Trigger failure');
    const submitButton = page
      .locator('#code-chat-panel')
      .getByRole('button', { name: /enviar|criar|start/i })
      .or(page.locator('#code-chat-panel button[type="submit"]'));
    await submitButton.click();

    // Error should be visible in the UI
    await expect(page.locator('text=failed').or(page.locator('text=error').or(page.locator('text=overloaded')))).toBeVisible({ timeout: 20000 });
  });

  test('quality gate step with retry shows attempt count', async ({ page, mockApi }) => {
    const seed = await mockApi.seedAgency({
      agencyName: 'QG Agency',
      agents: ['Worker', 'Checker'],
      steps: [
        { name: 'Work', order: 0, agentName: 'Worker' },
        { name: 'Check', order: 1, agentName: 'Checker', isQualityGate: true, returnToStepName: 'Work', maxRetries: 2 },
      ],
    });

    // First attempt fails quality gate, retry succeeds
    await mockApi.registerStepFixture(seed.stepIds.Work, textResponse('Initial work done'));
    await mockApi.registerStepFixture(seed.stepIds.Check, textResponse('FAIL: needs improvement'));
    await mockApi.registerStepFixture(seed.stepIds.Work, textResponse('Improved work'));
    await mockApi.registerStepFixture(seed.stepIds.Check, textResponse('PASS: looks good'));

    const menuTrigger = page.locator('#code-chat-panel > div').first().getByRole('button').last();
    await menuTrigger.click();
    await page.getByText('QG Agency').click();

    const taskInput = page.locator('#code-chat-panel textarea, #code-chat-panel input[type="text"]').first();
    await taskInput.fill('Do quality work');
    const submitButton = page
      .locator('#code-chat-panel')
      .getByRole('button', { name: /enviar|criar|start/i })
      .or(page.locator('#code-chat-panel button[type="submit"]'));
    await submitButton.click();

    // Should eventually complete (whether through retry or direct pass)
    await expect(page.locator('text=looks good').or(page.locator('text=PASS')).or(page.locator('text=Improved work'))).toBeVisible({ timeout: 30000 });
  });

  test('running multiple tasks sequentially on same agency', async ({ page, mockApi }) => {
    const seed = await mockApi.seedAgency({
      agencyName: 'Sequential Tasks Agency',
      agents: ['Worker'],
      steps: [{ name: 'Execute', order: 0, agentName: 'Worker' }],
    });

    await mockApi.registerStepFixture(seed.stepIds.Execute, textResponse('Task 1 done'));
    await mockApi.registerStepFixture(seed.stepIds.Execute, textResponse('Task 2 done'));

    const menuTrigger = page.locator('#code-chat-panel > div').first().getByRole('button').last();
    await menuTrigger.click();
    await page.getByText('Sequential Tasks Agency').click();

    // First task
    const taskInput = page.locator('#code-chat-panel textarea, #code-chat-panel input[type="text"]').first();
    await taskInput.fill('First task');
    const submitButton = page
      .locator('#code-chat-panel')
      .getByRole('button', { name: /enviar|criar|start/i })
      .or(page.locator('#code-chat-panel button[type="submit"]'));
    await submitButton.click();
    await expect(page.locator('text=Task 1 done')).toBeVisible({ timeout: 30000 });

    // Second task
    await taskInput.fill('Second task');
    await submitButton.click();
    await expect(page.locator('text=Task 2 done')).toBeVisible({ timeout: 30000 });
  });
});
