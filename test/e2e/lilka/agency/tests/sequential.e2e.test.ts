import { expect, test } from '../agency-fixture';
import { finalizeAgencyTaskResponse, sendTaskResponse } from '../helpers/fixture-builders';

test.describe('Agency: Sequential Execution', () => {
  test('executes 3 steps in order, passing output as input to next step', async ({ agencyApi }) => {
    const seed = await agencyApi.seed({
      agencyName: 'Sequential Agency',
      agents: ['Writer', 'Editor', 'Publisher'],
      steps: [
        { name: 'Draft', order: 0, agentName: 'Writer' },
        { name: 'Edit', order: 1, agentName: 'Editor' },
        { name: 'Publish', order: 2, agentName: 'Publisher' },
      ],
    });

    // Register step-level fixtures so each step gets a specific response
    await agencyApi.registerStepFixture(seed.stepIds.Draft, sendTaskResponse('Draft output: initial content', seed.stepIds.Edit));
    await agencyApi.registerStepFixture(seed.stepIds.Edit, sendTaskResponse('Edited output: polished content', seed.stepIds.Publish));
    await agencyApi.registerStepFixture(seed.stepIds.Publish, finalizeAgencyTaskResponse(seed.stepIds.Finalizado, 'Published output: final version'));

    const { id: taskId } = await agencyApi.createAndStartTask(seed.agencyId, 'Write about AI');
    const result = await agencyApi.waitForTask(taskId);

    expect(result.status).toBe('completed');
    expect(result.output).toContain('Published output: final version');

    // Verify step executions
    const steps = result.stepExecutions ?? [];
    expect(steps.length).toBeGreaterThanOrEqual(3);

    const draft = steps.find((s) => s.stepName === 'Draft');
    const edit = steps.find((s) => s.stepName === 'Edit');
    const publish = steps.find((s) => s.stepName === 'Publish');

    expect(draft?.status).toBe('completed');
    expect(draft?.output).toContain('Draft output');

    expect(edit?.status).toBe('completed');
    expect(edit?.input).toContain('Draft output'); // receives output from previous step
    expect(edit?.output).toContain('Edited output');

    expect(publish?.status).toBe('completed');
    expect(publish?.input).toContain('Edited output'); // receives output from previous step
    expect(publish?.output).toContain('Published output');
  });

  test('first step receives user input as its input', async ({ agencyApi }) => {
    const seed = await agencyApi.seed({
      agencyName: 'Input Pass-through',
      agents: ['Worker'],
      steps: [{ name: 'Work', order: 0, agentName: 'Worker' }],
    });

    await agencyApi.registerStepFixture(seed.stepIds.Work, finalizeAgencyTaskResponse(seed.stepIds.Finalizado, 'Done'));
    const { id: taskId } = await agencyApi.createAndStartTask(seed.agencyId, 'User provided context');
    const result = await agencyApi.waitForTask(taskId);

    expect(result.status).toBe('completed');
    const step = result.stepExecutions?.find((s) => s.stepName === 'Work');
    expect(step?.input).toContain('User provided context');
  });
});
