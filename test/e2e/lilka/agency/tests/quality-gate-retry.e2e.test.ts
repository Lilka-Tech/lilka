import { expect, test } from '../agency-fixture';
import { qualityGateFail, qualityGatePass, textResponse } from '../helpers/fixture-builders';

test.describe('Agency: Quality Gate with Retry', () => {
  test('reviewer rejects first attempt, executor retries, reviewer approves second time', async ({ agencyApi }) => {
    const seed = await agencyApi.seed({
      agencyName: 'QG Retry Agency',
      agents: ['Executor', 'Reviewer', 'Finalizer'],
      steps: [
        { name: 'Execute', order: 0, agentName: 'Executor' },
        {
          name: 'Review',
          order: 1,
          agentName: 'Reviewer',
          isQualityGate: true,
          returnToStepName: 'Execute',
          maxRetries: 3,
        },
        { name: 'Finalize', order: 2, agentName: 'Finalizer' },
      ],
    });

    // First attempt: executor produces draft, reviewer rejects
    await agencyApi.registerStepFixture(seed.stepIds.Execute, textResponse('First draft: incomplete'));
    await agencyApi.registerStepFixture(seed.stepIds.Review, qualityGateFail('Missing details, add more context'));

    // Second attempt after retry: executor produces improved version, reviewer approves
    await agencyApi.registerStepFixture(seed.stepIds.Execute, textResponse('Second draft: complete with details'));
    await agencyApi.registerStepFixture(seed.stepIds.Review, qualityGatePass('Good quality, approved'));

    // Finalizer runs once after QG passes
    await agencyApi.registerStepFixture(seed.stepIds.Finalize, textResponse('Final output: published'));

    const { id: taskId } = await agencyApi.createAndStartTask(seed.agencyId, 'Write an article');
    const result = await agencyApi.waitForTask(taskId);

    expect(result.status).toBe('completed');
    expect(result.output).toContain('Final output: published');

    // Verify step executions
    const steps = result.stepExecutions ?? [];

    // Execute should have run 2 times (attempt 1 and attempt 2)
    const executeAttempts = steps.filter((s) => s.stepName === 'Execute');
    expect(executeAttempts.length).toBe(2);
    expect(executeAttempts[0]?.attempt).toBe(1);
    expect(executeAttempts[1]?.attempt).toBe(2);

    // Review should have run 2 times
    const reviewAttempts = steps.filter((s) => s.stepName === 'Review');
    expect(reviewAttempts.length).toBe(2);

    // First review should have changes_requested validation
    expect(reviewAttempts[0]?.validation?.status).toBe('changes_requested');
    expect(reviewAttempts[0]?.validation?.feedback).toContain('Missing details');

    // Second review should have approved validation
    expect(reviewAttempts[1]?.validation?.status).toBe('approved');

    // Finalize should have run once
    const finalizeAttempts = steps.filter((s) => s.stepName === 'Finalize');
    expect(finalizeAttempts.length).toBe(1);
    expect(finalizeAttempts[0]?.status).toBe('completed');
  });

  test('retry input contains feedback from failed quality gate', async ({ agencyApi }) => {
    const seed = await agencyApi.seed({
      agencyName: 'QG Feedback Check',
      agents: ['Worker', 'Checker'],
      steps: [
        { name: 'Work', order: 0, agentName: 'Worker' },
        {
          name: 'Check',
          order: 1,
          agentName: 'Checker',
          isQualityGate: true,
          returnToStepName: 'Work',
          maxRetries: 3,
        },
      ],
    });

    await agencyApi.registerStepFixture(seed.stepIds.Work, textResponse('Attempt 1 output'));
    await agencyApi.registerStepFixture(seed.stepIds.Check, qualityGateFail('Needs more data'));
    await agencyApi.registerStepFixture(seed.stepIds.Work, textResponse('Attempt 2 output with more data'));
    await agencyApi.registerStepFixture(seed.stepIds.Check, qualityGatePass('Looks good'));

    const { id: taskId } = await agencyApi.createAndStartTask(seed.agencyId, 'Do work');
    const result = await agencyApi.waitForTask(taskId);

    expect(result.status).toBe('completed');

    // Second worker attempt should have received the feedback in its input
    const workAttempts = result.stepExecutions?.filter((s) => s.stepName === 'Work') ?? [];
    expect(workAttempts.length).toBe(2);
    expect(workAttempts[1]?.input).toContain('Needs more data'); // feedback from QG
  });
});
