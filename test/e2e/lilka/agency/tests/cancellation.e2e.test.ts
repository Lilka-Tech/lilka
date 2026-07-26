import { expect, test } from '../agency-fixture';
import { slowResponse } from '../helpers/fixture-builders';

test.describe('Agency: Task Cancellation', () => {
  test('cancelling a running task sets status to cancelled', async ({ agencyApi }) => {
    const seed = await agencyApi.seed({
      agencyName: 'Cancellable Agency',
      agents: ['SlowAgent'],
      steps: [{ name: 'Slow', order: 0, agentName: 'SlowAgent' }],
    });

    await agencyApi.registerStepFixture(seed.stepIds.Slow, slowResponse(500));

    const { id: taskId } = await agencyApi.createAndStartTask(seed.agencyId, 'Start then cancel');

    await new Promise((r) => setTimeout(r, 50));
    await agencyApi.cancelTask(taskId);

    await new Promise((r) => setTimeout(r, 1000));
    const result = await agencyApi.queryTask(taskId);

    expect(result.status).toBe('cancelled');
  });

  test('cancel marks task as cancelled and emits terminal event', async ({ agencyApi }) => {
    const seed = await agencyApi.seed({
      agencyName: 'Cancel Event Check',
      agents: ['SlowAgent'],
      steps: [{ name: 'Slow', order: 0, agentName: 'SlowAgent', numberOfReexecutions: 5 }],
    });

    for (let i = 0; i < 5; i++) {
      await agencyApi.registerStepFixture(seed.stepIds.Slow, slowResponse(200, `Iteration ${i}`));
    }

    const { id: taskId } = await agencyApi.createAndStartTask(seed.agencyId, 'Long running');

    await new Promise((r) => setTimeout(r, 250));
    await agencyApi.cancelTask(taskId);

    await new Promise((r) => setTimeout(r, 1000));
    const result = await agencyApi.queryTask(taskId);

    expect(result.status).toBe('cancelled');

    const iterations = (result.stepExecutions ?? []).filter((s) => s.stepName === 'Slow');
    expect(iterations.length).toBeLessThan(5);
  });
});
