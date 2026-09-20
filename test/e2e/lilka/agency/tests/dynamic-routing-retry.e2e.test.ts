import { expect, test } from '../agency-fixture';
import { finalizeAgencyTaskResponse, sendTaskResponse } from '../helpers/fixture-builders';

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

    await agencyApi.registerStepFixture(seed.stepIds.Execute, sendTaskResponse('First draft: incomplete', seed.stepIds.Review));
    await agencyApi.registerStepFixture(seed.stepIds.Review, sendTaskResponse('Missing details, add more context', seed.stepIds.Execute));
    await agencyApi.registerStepFixture(seed.stepIds.Execute, sendTaskResponse('Second draft: complete with details', seed.stepIds.Review));
    await agencyApi.registerStepFixture(seed.stepIds.Review, sendTaskResponse('Good quality, approved', seed.stepIds.Finalize));
    await agencyApi.registerStepFixture(seed.stepIds.Finalize, finalizeAgencyTaskResponse(seed.stepIds.Finalizado, 'Final output: published'));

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
      agents: ['Worker', 'Checker', 'Finalizer'],
      steps: [
        { name: 'Work', order: 0, agentName: 'Worker', allowedNextStepNames: ['Check', 'Finalize'] },
        {
          name: 'Check',
          order: 1,
          agentName: 'Checker',
          allowedNextStepNames: ['Work'],
        },
        { name: 'Finalize', order: 2, agentName: 'Finalizer' },
      ],
    });

    await agencyApi.registerStepFixture(seed.stepIds.Work, sendTaskResponse('Attempt 1 output', seed.stepIds.Check));
    await agencyApi.registerStepFixture(seed.stepIds.Check, sendTaskResponse('Needs more data', seed.stepIds.Work));
    // Work remains a handoff step on both visits. Completion belongs to the
    // explicitly configured terminal work step, not an unauthorized shortcut.
    await agencyApi.registerStepFixture(seed.stepIds.Work, sendTaskResponse('Attempt 2 output with more data', seed.stepIds.Finalize));
    await agencyApi.registerStepFixture(seed.stepIds.Finalize, finalizeAgencyTaskResponse(seed.stepIds.Finalizado, 'Feedback incorporated'));

    await agencyApi.createAndStartTask(seed.agencyId, 'Do work');
    const tasks = await agencyApi.waitForAgencyWorkflow(seed.agencyId);
    const workAttempts = allStepExecutions(tasks).filter((step) => step.stepName === 'Work');

    expect(tasks, JSON.stringify(tasks)).toHaveLength(1);
    expect(tasks[0].status, JSON.stringify(tasks)).toBe('completed');
    expect(workAttempts, JSON.stringify(tasks)).toHaveLength(2);
    expect(workAttempts[1]?.input).toContain('Needs more data');
    const finalizeAttempts = allStepExecutions(tasks).filter((step) => step.stepName === 'Finalize');
    expect(finalizeAttempts, JSON.stringify(tasks)).toHaveLength(1);
    expect(finalizeAttempts[0]?.status).toBe('completed');
    expect(finalizeAttempts[0]?.input).toContain('Attempt 2 output with more data');
  });
});
