import { expect, test } from '../agency-fixture';
import { finalizeAgencyTaskResponse, sendTaskResponse, textResponse } from '../helpers/fixture-builders';

test.describe('Agency: Step Repetition (numberOfReexecutions)', () => {
  test('step executes N times when numberOfReexecutions is set', async ({ agencyApi }) => {
    const seed = await agencyApi.seed({
      agencyName: 'Repetition Agency',
      agents: ['Iterator'],
      steps: [{ name: 'Iterate', order: 0, agentName: 'Iterator', numberOfReexecutions: 3 }],
    });

    // Register 3 sequential fixtures for the same step (one per execution)
    await agencyApi.registerStepFixture(seed.stepIds.Iterate, textResponse('Iteration 1: initial'));
    await agencyApi.registerStepFixture(seed.stepIds.Iterate, textResponse('Iteration 2: improved'));
    await agencyApi.registerStepFixture(seed.stepIds.Iterate, finalizeAgencyTaskResponse(seed.stepIds.Finalizado, 'Iteration 3: final'));

    const { id: taskId } = await agencyApi.createAndStartTask(seed.agencyId, 'Iterate on this');
    const result = await agencyApi.waitForTask(taskId);

    expect(result.status).toBe('completed');
    // Final output should be from the last iteration
    expect(result.output).toContain('Iteration 3: final');

    // Verify 3 step executions
    const iterations = (result.stepExecutions ?? []).filter((s) => s.stepName === 'Iterate');
    expect(iterations.length).toBe(3);
    expect(iterations[0]?.attempt).toBe(1);
    expect(iterations[1]?.attempt).toBe(2);
    expect(iterations[2]?.attempt).toBe(3);

    // Each iteration after the first should receive the previous output as input
    expect(iterations[1]?.input).toContain('Iteration 1: initial');
    expect(iterations[2]?.input).toContain('Iteration 2: improved');
  });

  test('repetition followed by next step receives last iteration output', async ({ agencyApi }) => {
    const seed = await agencyApi.seed({
      agencyName: 'Repeat Then Next',
      agents: ['Refiner', 'Summarizer'],
      steps: [
        { name: 'Refine', order: 0, agentName: 'Refiner', numberOfReexecutions: 2 },
        { name: 'Summarize', order: 1, agentName: 'Summarizer' },
      ],
    });

    await agencyApi.registerStepFixture(seed.stepIds.Refine, textResponse('Refinement pass 1'));
    await agencyApi.registerStepFixture(seed.stepIds.Refine, sendTaskResponse('Refinement pass 2', seed.stepIds.Summarize));
    await agencyApi.registerStepFixture(seed.stepIds.Summarize, finalizeAgencyTaskResponse(seed.stepIds.Finalizado, 'Summary done'));

    const { id: taskId } = await agencyApi.createAndStartTask(seed.agencyId, 'Refine and summarize');
    const result = await agencyApi.waitForTask(taskId);

    expect(result.status).toBe('completed');
    expect(result.output).toContain('Summary done');

    // Summarize step should receive the last refinement output
    const summarize = (result.stepExecutions ?? []).find((s) => s.stepName === 'Summarize');
    expect(summarize?.input).toContain('Refinement pass 2');
  });
});
