import { expect, test } from '../agency-fixture';
import { textResponse } from '../helpers/fixture-builders';

test.describe('Agency: Parallel Agents', () => {
  test('executes parallel children concurrently and combines outputs', async ({ agencyApi }) => {
    const seed = await agencyApi.seed({
      agencyName: 'Parallel Agency',
      agents: ['Researcher', 'Designer', 'Developer'],
      steps: [
        {
          name: 'Parallel Work',
          order: 0,
          parallelChildren: [
            { name: 'Research', order: 0, agentName: 'Researcher' },
            { name: 'Design', order: 1, agentName: 'Designer' },
            { name: 'Develop', order: 2, agentName: 'Developer' },
          ],
        },
      ],
    });

    await agencyApi.registerStepFixture(seed.stepIds.Research, textResponse('Research findings: AI trends 2026'));
    await agencyApi.registerStepFixture(seed.stepIds.Design, textResponse('Design specs: modern UI'));
    await agencyApi.registerStepFixture(seed.stepIds.Develop, textResponse('Code: implementation complete'));

    const { id: taskId } = await agencyApi.createAndStartTask(seed.agencyId, 'Build a product');
    const result = await agencyApi.waitForTask(taskId);

    expect(result.status).toBe('completed');

    // Output should combine all parallel results
    expect(result.output).toContain('Research findings');
    expect(result.output).toContain('Design specs');
    expect(result.output).toContain('Code: implementation');

    // Verify all parallel children completed
    const steps = result.stepExecutions ?? [];
    const research = steps.find((s) => s.stepName === 'Research');
    const design = steps.find((s) => s.stepName === 'Design');
    const develop = steps.find((s) => s.stepName === 'Develop');

    expect(research?.status).toBe('completed');
    expect(design?.status).toBe('completed');
    expect(develop?.status).toBe('completed');
  });

  test('parallel step followed by sequential step passes combined output', async ({ agencyApi }) => {
    const seed = await agencyApi.seed({
      agencyName: 'Parallel Then Sequential',
      agents: ['A', 'B', 'Combiner'],
      steps: [
        {
          name: 'Gather',
          order: 0,
          parallelChildren: [
            { name: 'Source A', order: 0, agentName: 'A' },
            { name: 'Source B', order: 1, agentName: 'B' },
          ],
        },
        { name: 'Combine', order: 1, agentName: 'Combiner' },
      ],
    });

    await agencyApi.registerStepFixture(seed.stepIds['Source A'], textResponse('Data from A'));
    await agencyApi.registerStepFixture(seed.stepIds['Source B'], textResponse('Data from B'));
    await agencyApi.registerStepFixture(seed.stepIds.Combine, textResponse('Combined result'));

    const { id: taskId } = await agencyApi.createAndStartTask(seed.agencyId, 'Gather and combine');
    const result = await agencyApi.waitForTask(taskId);

    expect(result.status).toBe('completed');
    expect(result.output).toContain('Combined result');

    // The Combine step should receive the parallel output as input
    const combineStep = result.stepExecutions?.find((s) => s.stepName === 'Combine');
    expect(combineStep?.input).toContain('Data from A');
    expect(combineStep?.input).toContain('Data from B');
  });
});
