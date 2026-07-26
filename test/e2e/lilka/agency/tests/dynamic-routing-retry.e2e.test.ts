import { expect, test } from '../agency-fixture';
import { finalizeAgencyTaskResponse, sendTaskResponse, textResponse } from '../helpers/fixture-builders';

function allStepExecutions(tasks: Array<{ stepExecutions?: Array<{ stepName: string; status: string; input?: string; attempt?: number }> | null }>) {
  return tasks.flatMap((task) => task.stepExecutions ?? []);
}

test.describe('Agency: Dynamic routing with send_task', () => {
  test('reviewer routes back for revision, then workflow completes in the same task', async ({ agencyApi }) => {
    const seed = await agencyApi.seed({
      agencyName: 'Dynamic Retry Agency',
      agents: ['Executor', 'Reviewer', 'Finalizer'],
      steps: [
        { name: 'Execute', order: 0, agentName: 'Executor' },
        {
          name: 'Review',
          order: 1,
          agentName: 'Reviewer',
          allowedNextStepNames: ['Execute', 'Finalize'],
        },
        { name: 'Finalize', order: 2, agentName: 'Finalizer' },
      ],
    });

    await agencyApi.registerStepFixture(seed.stepIds.Execute, textResponse('First draft: incomplete'));
    await agencyApi.registerStepFixture(seed.stepIds.Review, sendTaskResponse('Missing details, add more context', seed.stepIds.Execute));
    await agencyApi.registerStepFixture(seed.stepIds.Execute, textResponse('Second draft: complete with details'));
    await agencyApi.registerStepFixture(seed.stepIds.Review, textResponse('Good quality, approved'));
    await agencyApi.registerStepFixture(
      seed.stepIds.Finalize,
      finalizeAgencyTaskResponse(seed.stepIds.Finalizado, 'Final output: published'),
    );

    const { id: taskId } = await agencyApi.createAndStartTask(seed.agencyId, 'Write an article');
    const tasks = await agencyApi.waitForAgencyWorkflow(seed.agencyId);
    const steps = allStepExecutions(tasks);

    expect(tasks.every((task) => task.status === 'completed')).toBe(true);
    expect(tasks.some((task) => task.id === taskId)).toBe(true);
    expect(tasks).toHaveLength(1);

    const executeAttempts = steps.filter((step) => step.stepName === 'Execute');
    expect(executeAttempts.length).toBe(2);

    const reviewAttempts = steps.filter((step) => step.stepName === 'Review');
    expect(reviewAttempts.length).toBe(2);

    const finalizeAttempts = steps.filter((step) => step.stepName === 'Finalize');
    expect(finalizeAttempts.length).toBe(1);
    expect(finalizeAttempts[0]?.status).toBe('completed');

    const rootTask = tasks.find((task) => task.id === taskId);
    expect(rootTask?.output).toBeTruthy();
  });

  test('same task receives feedback routed via send_task', async ({ agencyApi }) => {
    const seed = await agencyApi.seed({
      agencyName: 'Dynamic Feedback Agency',
      agents: ['Worker', 'Checker'],
      steps: [
        { name: 'Work', order: 0, agentName: 'Worker' },
        {
          name: 'Check',
          order: 1,
          agentName: 'Checker',
          allowedNextStepNames: ['Work'],
        },
      ],
    });

    await agencyApi.registerStepFixture(seed.stepIds.Work, textResponse('Attempt 1 output'));
    await agencyApi.registerStepFixture(seed.stepIds.Check, sendTaskResponse('Needs more data', seed.stepIds.Work));
    await agencyApi.registerStepFixture(
      seed.stepIds.Work,
      finalizeAgencyTaskResponse(seed.stepIds.Finalizado, 'Attempt 2 output with more data'),
    );

    await agencyApi.createAndStartTask(seed.agencyId, 'Do work');
    const tasks = await agencyApi.waitForAgencyWorkflow(seed.agencyId);
    const workAttempts = allStepExecutions(tasks).filter((step) => step.stepName === 'Work');

    expect(tasks).toHaveLength(1);
    expect(workAttempts.length).toBe(2);
    expect(workAttempts[1]?.input).toContain('Needs more data');
  });
});
