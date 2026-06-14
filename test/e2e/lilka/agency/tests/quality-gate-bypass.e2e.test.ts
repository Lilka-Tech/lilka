import { expect, test } from '../agency-fixture';
import { qualityGateFail, textResponse } from '../helpers/fixture-builders';

test.describe('Agency: Quality Gate with Bypass', () => {
  test('bypasses quality gate after reaching maxRetries and continues execution', async ({ agencyApi }) => {
    const seed = await agencyApi.seed({
      agencyName: 'QG Bypass Agency',
      agents: ['Worker', 'StrictReviewer', 'Closer'],
      steps: [
        { name: 'Produce', order: 0, agentName: 'Worker' },
        {
          name: 'StrictReview',
          order: 1,
          agentName: 'StrictReviewer',
          isQualityGate: true,
          returnToStepName: 'Produce',
          maxRetries: 2,
        },
        { name: 'Close', order: 2, agentName: 'Closer' },
      ],
    });

    // Both attempts: worker produces, reviewer always rejects
    await agencyApi.registerStepFixture(seed.stepIds.Produce, textResponse('Attempt 1'));
    await agencyApi.registerStepFixture(seed.stepIds.StrictReview, qualityGateFail('Not good enough'));
    await agencyApi.registerStepFixture(seed.stepIds.Produce, textResponse('Attempt 2'));
    await agencyApi.registerStepFixture(seed.stepIds.StrictReview, qualityGateFail('Still not acceptable'));

    // After bypass, closer runs
    await agencyApi.registerStepFixture(seed.stepIds.Close, textResponse('Closed with bypass'));

    const { id: taskId } = await agencyApi.createAndStartTask(seed.agencyId, 'Produce something');
    const result = await agencyApi.waitForTask(taskId);

    // Task should COMPLETE (not fail) even though QG never passed
    expect(result.status).toBe('completed');

    // Output should contain bypass summary
    expect(result.output).toContain('bypass');

    // Verify 2 attempts were made on the review step
    const reviewAttempts = (result.stepExecutions ?? []).filter((s) => s.stepName === 'StrictReview');
    expect(reviewAttempts.length).toBe(2);
    expect(reviewAttempts[0]?.validation?.status).toBe('changes_requested');
    expect(reviewAttempts[1]?.validation?.status).toBe('changes_requested');

    // Close step should have executed
    const closeStep = (result.stepExecutions ?? []).find((s) => s.stepName === 'Close');
    expect(closeStep?.status).toBe('completed');
  });

  test('bypass input explains that quality gate was bypassed', async ({ agencyApi }) => {
    const seed = await agencyApi.seed({
      agencyName: 'QG Bypass Input Check',
      agents: ['Doer', 'Gate', 'NextStep'],
      steps: [
        { name: 'Do', order: 0, agentName: 'Doer' },
        {
          name: 'Gate',
          order: 1,
          agentName: 'Gate',
          isQualityGate: true,
          returnToStepName: 'Do',
          maxRetries: 1,
        },
        { name: 'Next', order: 2, agentName: 'NextStep' },
      ],
    });

    // Only 1 retry allowed — gate rejects immediately and triggers bypass
    await agencyApi.registerStepFixture(seed.stepIds.Do, textResponse('Work done'));
    await agencyApi.registerStepFixture(seed.stepIds.Gate, qualityGateFail('Failed permanently'));
    await agencyApi.registerStepFixture(seed.stepIds.Next, textResponse('Continued after bypass'));

    const { id: taskId } = await agencyApi.createAndStartTask(seed.agencyId, 'Start');
    const result = await agencyApi.waitForTask(taskId);

    expect(result.status).toBe('completed');

    // The Next step input should mention the bypass
    const nextStep = (result.stepExecutions ?? []).find((s) => s.stepName === 'Next');
    expect(nextStep?.input).toContain('bypass');
    expect(nextStep?.input).toContain('Failed permanently');
  });
});
