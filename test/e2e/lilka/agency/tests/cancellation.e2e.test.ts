import { type AgencyMockApi, expect, test } from '../agency-fixture';
import { slowResponse } from '../helpers/fixture-builders';

async function waitForRunningSteps(api: AgencyMockApi, taskId: string, names: string[]) {
  await expect
    .poll(
      async () => {
        const task = await api.queryTask(taskId);
        return task.status === 'running' && names.every((name) => task.stepExecutions?.some((step) => step.stepName === name && step.status === 'running'));
      },
      { timeout: 10_000 },
    )
    .toBe(true);
}

test.describe('Agency: Task Cancellation', () => {
  test('cancelling a running task sets status to cancelled', async ({ agencyApi }) => {
    const seed = await agencyApi.seed({
      agencyName: 'Cancellable Agency',
      agents: ['SlowAgent'],
      steps: [{ name: 'Slow', order: 0, agentName: 'SlowAgent' }],
    });

    await agencyApi.registerStepFixture(seed.stepIds.Slow, slowResponse(500));

    const { id: taskId } = await agencyApi.createAndStartTask(seed.agencyId, 'Start then cancel');

    await waitForRunningSteps(agencyApi, taskId, ['Slow']);
    await agencyApi.cancelTask(taskId);

    await new Promise((r) => setTimeout(r, 1000));
    const result = await agencyApi.queryTask(taskId);

    expect(result.status).toBe('cancelled');
  });

  test('cancel marks an observed running task as cancelled and stops subsequent iterations', async ({ agencyApi }) => {
    const seed = await agencyApi.seed({
      agencyName: 'Cancel Event Check',
      agents: ['SlowAgent'],
      steps: [{ name: 'Slow', order: 0, agentName: 'SlowAgent', numberOfReexecutions: 5 }],
    });

    for (let i = 0; i < 5; i++) {
      await agencyApi.registerStepFixture(seed.stepIds.Slow, slowResponse(200, `Iteration ${i}`));
    }

    const { id: taskId } = await agencyApi.createAndStartTask(seed.agencyId, 'Long running');

    await waitForRunningSteps(agencyApi, taskId, ['Slow']);
    await agencyApi.cancelTask(taskId);

    await new Promise((r) => setTimeout(r, 1000));
    const result = await agencyApi.queryTask(taskId);

    expect(result.status).toBe('cancelled');

    const iterations = (result.stepExecutions ?? []).filter((s) => s.stepName === 'Slow');
    expect(iterations.length).toBeLessThan(5);
  });
  test('cancels both running parallel branches and leaves no running records or downstream work', async ({ agencyApi }) => {
    const seed = await agencyApi.seed({
      agencyName: 'Parallel cancellation QA',
      agents: ['Cancel A', 'Cancel B', 'Never'],
      steps: [
        {
          name: 'Both',
          order: 0,
          parallelChildren: [
            { name: 'Branch A', order: 0, agentName: 'Cancel A' },
            { name: 'Branch B', order: 1, agentName: 'Cancel B' },
          ],
        },
        { name: 'Never reached', order: 1, agentName: 'Never' },
      ],
    });
    for (const name of ['Branch A', 'Branch B']) await agencyApi.registerStepFixture(seed.stepIds[name], slowResponse(500));
    const { id } = await agencyApi.createAndStartTask(seed.agencyId, 'Observe both branches running, then interrupt');
    await waitForRunningSteps(agencyApi, id, ['Branch A', 'Branch B']);
    await agencyApi.cancelTask(id);
    await expect
      .poll(
        async () => {
          const task = await agencyApi.queryTask(id);
          return task.status === 'cancelled' && !(task.stepExecutions ?? []).some((step) => step.status === 'running');
        },
        { timeout: 5000 },
      )
      .toBe(true);
    const stopped = await agencyApi.queryTask(id);
    expect(stopped.stepExecutions?.some((step) => step.stepName === 'Never reached')).toBe(false);
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect((await agencyApi.queryTask(id)).stepExecutions).toEqual(stopped.stepExecutions);
  });
  test('interrupts the active subagency and never resumes its parent continuation', async ({ agencyApi }) => {
    const inner = await agencyApi.seed({
      agencyName: 'Cancel child QA',
      agents: ['Slow child QA'],
      steps: [{ name: 'Child running', order: 0, agentName: 'Slow child QA' }],
    });
    const parent = await agencyApi.seed({
      agencyName: 'Cancel parent QA',
      agents: ['Never parent QA'],
      steps: [
        { name: 'Delegated child', order: 0, subAgencyId: inner.agencyId },
        { name: 'Parent continuation', order: 1, agentName: 'Never parent QA' },
      ],
    });
    await agencyApi.registerStepFixture(inner.stepIds['Child running'], slowResponse(500));
    const { id } = await agencyApi.createAndStartTask(parent.agencyId, 'Delegation is already active when interrupted');
    await waitForRunningSteps(agencyApi, id, ['Delegated child', 'Child running']);
    await agencyApi.cancelTask(id);
    await expect
      .poll(
        async () => {
          const task = await agencyApi.queryTask(id);
          return task.status === 'cancelled' && !(task.stepExecutions ?? []).some((step) => step.status === 'running');
        },
        { timeout: 5000 },
      )
      .toBe(true);
    const result = await agencyApi.queryTask(id);
    expect(result.stepExecutions?.some((step) => step.stepName === 'Parent continuation')).toBe(false);
  });
});
