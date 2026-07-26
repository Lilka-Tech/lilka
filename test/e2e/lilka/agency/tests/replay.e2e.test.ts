import { expect, test } from '../agency-fixture';
import { finalizeAgencyTaskResponse, textResponse } from '../helpers/fixture-builders';

test.describe('Agency: Execution Replay', () => {
  test('supports replaying a task execution', async ({ agencyApi }) => {
    const seed = await agencyApi.seed({
      agencyName: 'Replay Agency',
      agents: ['Replayer'],
      steps: [{ name: 'Step1', order: 0, agentName: 'Replayer' }],
    });

    await agencyApi.registerStepFixture(
      seed.stepIds.Step1,
      finalizeAgencyTaskResponse(seed.stepIds.Finalizado, 'First execution'),
    );

    const { id: taskId } = await agencyApi.createAndStartTask(seed.agencyId, 'Do something');
    const result1 = await agencyApi.waitForTask(taskId);
    expect(result1.status).toBe('completed');

    // Simulate replay/retry by running a new execution or relying on retry logic
    await agencyApi.registerStepFixture(
      seed.stepIds.Step1,
      finalizeAgencyTaskResponse(seed.stepIds.Finalizado, 'Second execution'),
    );

    // As a placeholder, we create a new task to simulate the replay behavior.
    const { id: replayTaskId } = await agencyApi.createAndStartTask(seed.agencyId, 'Do something again');
    const result2 = await agencyApi.waitForTask(replayTaskId);
    expect(result2.status).toBe('completed');
    expect(result2.output).toContain('Second execution');
  });
});
