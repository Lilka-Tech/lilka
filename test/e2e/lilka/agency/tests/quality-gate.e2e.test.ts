import { expect, test } from '../agency-fixture';
import { finalizeAgencyTaskResponse, qualityGateFail, qualityGatePass, textResponse } from '../helpers/fixture-builders';

test.describe('Agency: Quality gate execution', () => {
  test('quality gate requests changes, retries the allowed previous step, then completes after approval', async ({ agencyApi }) => {
    const seed = await agencyApi.seed({
      agencyName: 'Quality Gate Retry Agency',
      agents: ['Worker', 'QA', 'Finalizer'],
      steps: [
        { name: 'Work', order: 0, agentName: 'Worker' },
        {
          name: 'QA',
          order: 1,
          agentName: 'QA',
          stepKind: 'quality_gate',
          allowedNextStepNames: ['Work'],
          maxRetries: 2,
        },
        { name: 'Finalize', order: 2, agentName: 'Finalizer' },
      ],
    });

    await agencyApi.registerStepFixture(seed.stepIds.Work, textResponse('Attempt 1 output'));
    await agencyApi.registerStepFixture(seed.stepIds.QA, qualityGateFail('Missing acceptance criteria'));
    await agencyApi.registerStepFixture(seed.stepIds.Work, textResponse('Attempt 2 output with acceptance criteria'));
    await agencyApi.registerStepFixture(seed.stepIds.QA, qualityGatePass('Approved after retry'));
    await agencyApi.registerStepFixture(
      seed.stepIds.Finalize,
      finalizeAgencyTaskResponse(seed.stepIds.Finalizado, 'Final output after approval'),
    );

    const { id: taskId } = await agencyApi.createAndStartTask(seed.agencyId, 'Build feature');
    const result = await agencyApi.waitForTask(taskId);
    const steps = result.stepExecutions ?? [];

    expect(result.status).toBe('completed');
    expect(result.output).toContain('Final output after approval');

    const workAttempts = steps.filter((step) => step.stepName === 'Work');
    expect(workAttempts).toHaveLength(2);
    expect(workAttempts[1]?.input).toContain('Missing acceptance criteria');

    const qaAttempts = steps.filter((step) => step.stepName === 'QA');
    expect(qaAttempts).toHaveLength(2);
    expect(qaAttempts[0]?.validation).toMatchObject({ status: 'changes_requested', feedback: 'Missing acceptance criteria' });
    expect(qaAttempts[1]?.validation).toMatchObject({ status: 'approved', feedback: 'Approved after retry' });

    const finalize = steps.find((step) => step.stepName === 'Finalize');
    expect(finalize?.status).toBe('completed');
    expect(finalize?.input).toContain('Approved after retry');
  });
});
