import { expect, test } from '../agency-fixture';
import { finalizeAgencyTaskResponse, sendTaskResponse, textResponse } from '../helpers/fixture-builders';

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
        { name: 'Close', order: 1, agentName: 'Developer' },
      ],
    });

    await agencyApi.registerStepFixture(seed.stepIds.Research, textResponse('Research findings: AI trends 2026'));
    await agencyApi.registerStepFixture(seed.stepIds.Design, textResponse('Design specs: modern UI'));
    await agencyApi.registerStepFixture(seed.stepIds.Develop, textResponse('Code: implementation complete'));
    await agencyApi.registerStepFixture(
      seed.stepIds.Close,
      finalizeAgencyTaskResponse(seed.stepIds.Finalizado, 'Parallel work closed'),
    );

    const { id: taskId } = await agencyApi.createAndStartTask(seed.agencyId, 'Build a product');
    const result = await agencyApi.waitForTask(taskId);

    expect(result.status).toBe('completed');
    expect(result.output).toContain('[concluído]');
    expect(result.output).toContain('Parallel work closed');

    // Verify all parallel children completed with their own outputs
    const steps = result.stepExecutions ?? [];
    const research = steps.find((s) => s.stepName === 'Research');
    const design = steps.find((s) => s.stepName === 'Design');
    const develop = steps.find((s) => s.stepName === 'Develop');

    expect(research?.status).toBe('completed');
    expect(design?.status).toBe('completed');
    expect(develop?.status).toBe('completed');
    expect(research?.output).toContain('Research findings');
    expect(design?.output).toContain('Design specs');
    expect(develop?.output).toContain('Code: implementation');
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
    await agencyApi.registerStepFixture(
      seed.stepIds.Combine,
      finalizeAgencyTaskResponse(seed.stepIds.Finalizado, 'Combined result'),
    );

    const { id: taskId } = await agencyApi.createAndStartTask(seed.agencyId, 'Gather and combine');
    const result = await agencyApi.waitForTask(taskId);

    expect(result.status).toBe('completed');
    expect(result.output).toContain('Combined result');

    // The Combine step should receive the parallel output as input
    const combineStep = result.stepExecutions?.find((s) => s.stepName === 'Combine');
    expect(combineStep?.input).toContain('Data from A');
    expect(combineStep?.input).toContain('Data from B');
  });

  test('waits for every parallel handoff before routing the aggregate to one destination', async ({ agencyApi }) => {
    const seed = await agencyApi.seed({
      agencyName: 'Parallel Join Routing',
      agents: ['A', 'B', 'Combiner'],
      steps: [
        {
          name: 'Gather',
          order: 0,
          parallelChildren: [
            { name: 'Source A', order: 0, agentName: 'A', allowedNextStepNames: ['Combine'] },
            { name: 'Source B', order: 1, agentName: 'B', allowedNextStepNames: ['Combine'] },
          ],
        },
        { name: 'Combine', order: 1, agentName: 'Combiner' },
      ],
    });

    await agencyApi.registerStepFixture(seed.stepIds['Source A'], sendTaskResponse('A is ready', seed.stepIds.Combine));
    await agencyApi.registerStepFixture(seed.stepIds['Source B'], sendTaskResponse('B is ready', seed.stepIds.Combine));
    await agencyApi.registerStepFixture(
      seed.stepIds.Combine,
      finalizeAgencyTaskResponse(seed.stepIds.Finalizado, 'Combined after join'),
    );

    const { id: taskId } = await agencyApi.createAndStartTask(seed.agencyId, 'Gather and combine');
    const result = await agencyApi.waitForTask(taskId);

    expect(result.status).toBe('completed');
    expect(result.output).toContain('Combined after join');
    const combineStep = result.stepExecutions?.find((step) => step.stepName === 'Combine');
    expect(combineStep?.input).toContain('A is ready');
    expect(combineStep?.input).toContain('B is ready');
  });

  test('fails instead of arbitrarily choosing between divergent parallel handoffs', async ({ agencyApi }) => {
    const seed = await agencyApi.seed({
      agencyName: 'Parallel Divergent Routing',
      agents: ['A', 'B', 'Left', 'Right'],
      steps: [
        {
          name: 'Gather',
          order: 0,
          parallelChildren: [
            { name: 'Source A', order: 0, agentName: 'A', allowedNextStepNames: ['Left'] },
            { name: 'Source B', order: 1, agentName: 'B', allowedNextStepNames: ['Right'] },
          ],
        },
        { name: 'Left', order: 1, agentName: 'Left' },
        { name: 'Right', order: 2, agentName: 'Right' },
      ],
    });

    await agencyApi.registerStepFixture(seed.stepIds['Source A'], sendTaskResponse('Route left', seed.stepIds.Left));
    await agencyApi.registerStepFixture(seed.stepIds['Source B'], sendTaskResponse('Route right', seed.stepIds.Right));

    const { id: taskId } = await agencyApi.createAndStartTask(seed.agencyId, 'Gather');
    const result = await agencyApi.waitForTask(taskId);

    expect(result.status).toBe('failed');
    const gather = result.stepExecutions?.find((step) => step.stepName === 'Gather');
    expect(gather?.output).toContain('divergent routes');
  });
});
