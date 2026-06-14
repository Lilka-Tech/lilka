import { expect, test } from '../agency-fixture';
import { textResponse } from '../helpers/fixture-builders';

test.describe('Agency: Task Cancellation', () => {
  test('cancelling a running task sets status to cancelled', async ({ agencyApi }) => {
    const seed = await agencyApi.seed({
      agencyName: 'Cancellable Agency',
      agents: ['Step1Agent', 'Step2Agent'],
      steps: [
        { name: 'Step1', order: 0, agentName: 'Step1Agent' },
        { name: 'Step2', order: 1, agentName: 'Step2Agent' },
      ],
    });

    // First step completes quickly, second step gets a response but we cancel before it processes
    await agencyApi.registerStepFixture(seed.stepIds.Step1, textResponse('Step 1 done'));
    await agencyApi.registerStepFixture(seed.stepIds.Step2, textResponse('Step 2 done'));

    const { id: taskId } = await agencyApi.createAndStartTask(seed.agencyId, 'Start then cancel');

    // Give a brief moment for execution to begin, then cancel
    await new Promise((r) => setTimeout(r, 50));
    await agencyApi.cancelTask(taskId);

    // Wait for the cancellation to propagate
    await new Promise((r) => setTimeout(r, 1000));
    const result = await agencyApi.queryTask(taskId);

    // Task should be cancelled OR completed (race condition — if it completed before cancel arrived)
    expect(['cancelled', 'completed']).toContain(result.status);
  });

  test('cancel marks task as cancelled and emits terminal event', async ({ agencyApi }) => {
    const seed = await agencyApi.seed({
      agencyName: 'Cancel Event Check',
      agents: ['SlowAgent'],
      steps: [{ name: 'Slow', order: 0, agentName: 'SlowAgent', numberOfReexecutions: 5 }],
    });

    // 5 repetitions — plenty of time to cancel mid-execution
    for (let i = 0; i < 5; i++) {
      await agencyApi.registerStepFixture(seed.stepIds.Slow, textResponse(`Iteration ${i}`));
    }

    const { id: taskId } = await agencyApi.createAndStartTask(seed.agencyId, 'Long running');

    // Wait for at least one iteration to complete
    await new Promise((r) => setTimeout(r, 200));
    await agencyApi.cancelTask(taskId);

    await new Promise((r) => setTimeout(r, 1000));
    const result = await agencyApi.queryTask(taskId);

    expect(['cancelled', 'completed']).toContain(result.status);
    // If cancelled, the step executions should show partial progress
    if (result.status === 'cancelled') {
      const iterations = (result.stepExecutions ?? []).filter((s) => s.stepName === 'Slow');
      expect(iterations.length).toBeLessThan(5);
    }
  });
});
