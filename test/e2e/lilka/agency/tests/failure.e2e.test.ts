import { expect, test } from '../agency-fixture';
import { errorResponse, sendTaskResponse, textResponse } from '../helpers/fixture-builders';

test.describe('Agency: Step Failure Propagation', () => {
  test('error in middle step causes task to fail', async ({ agencyApi }) => {
    const seed = await agencyApi.seed({
      agencyName: 'Failure Agency',
      agents: ['Step1Agent', 'FailAgent', 'Step3Agent'],
      steps: [
        { name: 'Step1', order: 0, agentName: 'Step1Agent' },
        { name: 'FailStep', order: 1, agentName: 'FailAgent' },
        { name: 'Step3', order: 2, agentName: 'Step3Agent' },
      ],
    });

    await agencyApi.registerStepFixture(seed.stepIds.Step1, sendTaskResponse('Step 1 output', seed.stepIds.FailStep));
    await agencyApi.registerStepFixture(seed.stepIds.FailStep, errorResponse('Provider connection timeout'));
    // Step3 should never run
    await agencyApi.registerStepFixture(seed.stepIds.Step3, textResponse('Should not reach here'));

    const { id: taskId } = await agencyApi.createAndStartTask(seed.agencyId, 'Will fail midway');
    const result = await agencyApi.waitForTask(taskId);

    expect(result.status).toBe('failed');

    // Step1 should have completed
    const step1 = (result.stepExecutions ?? []).find((s) => s.stepName === 'Step1');
    expect(step1?.status).toBe('completed');

    // FailStep should be marked as failed
    const failStep = (result.stepExecutions ?? []).find((s) => s.stepName === 'FailStep');
    expect(failStep?.status).toBe('failed');
    expect(failStep?.output).toContain('timeout');

    // Step3 should not have executed
    const step3 = (result.stepExecutions ?? []).find((s) => s.stepName === 'Step3');
    expect(step3).toBeUndefined();
  });

  test('error in first step prevents all subsequent steps', async ({ agencyApi }) => {
    const seed = await agencyApi.seed({
      agencyName: 'First Step Fail',
      agents: ['BadAgent', 'GoodAgent'],
      steps: [
        { name: 'Bad', order: 0, agentName: 'BadAgent' },
        { name: 'Good', order: 1, agentName: 'GoodAgent' },
      ],
    });

    await agencyApi.registerStepFixture(seed.stepIds.Bad, errorResponse('Immediate failure'));
    await agencyApi.registerStepFixture(seed.stepIds.Good, textResponse('Never runs'));

    const { id: taskId } = await agencyApi.createAndStartTask(seed.agencyId, 'Fail at start');
    const result = await agencyApi.waitForTask(taskId);

    expect(result.status).toBe('failed');

    const badStep = (result.stepExecutions ?? []).find((s) => s.stepName === 'Bad');
    expect(badStep?.status).toBe('failed');

    const goodStep = (result.stepExecutions ?? []).find((s) => s.stepName === 'Good');
    expect(goodStep).toBeUndefined();
  });

  test('error in parallel child fails the parent step and task', async ({ agencyApi }) => {
    const seed = await agencyApi.seed({
      agencyName: 'Parallel Fail',
      agents: ['OkAgent', 'ErrorAgent'],
      steps: [
        {
          name: 'ParallelGroup',
          order: 0,
          allowedNextStepNames: ['Finalizado'],
          parallelChildren: [
            { name: 'OkChild', order: 0, agentName: 'OkAgent' },
            { name: 'ErrorChild', order: 1, agentName: 'ErrorAgent' },
          ],
        },
      ],
    });

    await agencyApi.registerStepFixture(seed.stepIds.OkChild, textResponse('OK output'));
    await agencyApi.registerStepFixture(seed.stepIds.ErrorChild, errorResponse('Parallel child crashed'));

    const { id: taskId } = await agencyApi.createAndStartTask(seed.agencyId, 'Parallel with failure');
    const result = await agencyApi.waitForTask(taskId);

    expect(result.status).toBe('failed');

    // The error child should be marked as failed
    const errorChild = (result.stepExecutions ?? []).find((s) => s.stepName === 'ErrorChild');
    expect(errorChild?.status, JSON.stringify(result)).toBe('failed');
  });
});
