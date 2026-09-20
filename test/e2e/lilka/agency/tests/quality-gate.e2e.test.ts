import { expect, test } from '../agency-fixture';
import { finalizeAgencyTaskResponse, qualityGateFail, qualityGatePass, sendTaskResponse } from '../helpers/fixture-builders';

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
          allowedNextStepNames: ['Work', 'Finalize'],
          maxRetries: 2,
        },
        { name: 'Finalize', order: 2, agentName: 'Finalizer' },
      ],
    });

    await agencyApi.registerStepFixture(seed.stepIds.Work, sendTaskResponse('Attempt 1 output', seed.stepIds.QA));
    await agencyApi.registerStepFixture(seed.stepIds.QA, qualityGateFail('Missing acceptance criteria'));
    await agencyApi.registerStepFixture(seed.stepIds.Work, sendTaskResponse('Attempt 2 output with acceptance criteria', seed.stepIds.QA));
    await agencyApi.registerStepFixture(seed.stepIds.QA, qualityGatePass('Approved after retry'));
    await agencyApi.registerStepFixture(seed.stepIds.Finalize, finalizeAgencyTaskResponse(seed.stepIds.Finalizado, 'Final output after approval'));

    const { id: taskId } = await agencyApi.createAndStartTask(seed.agencyId, 'Build feature');
    const result = await agencyApi.waitForTask(taskId);
    const steps = result.stepExecutions ?? [];

    expect(result.status, result.output ?? undefined).toBe('completed');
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
