import { expect, test } from '../agency-fixture';
import { finalizeAgencyTaskResponse, textResponse } from '../helpers/fixture-builders';

test.describe('Agency: Attachments', () => {
  test('handles task creation with attachments', async ({ agencyApi }) => {
    const seed = await agencyApi.seed({
      agencyName: 'Attachment Agency',
      agents: ['Worker'],
      steps: [{ name: 'Process', order: 0, agentName: 'Worker' }],
    });

    await agencyApi.registerStepFixture(
      seed.stepIds.Process,
      finalizeAgencyTaskResponse(seed.stepIds.Finalizado, 'Processed attachment'),
    );

    // Creating a task simulating an attachment in the input or as part of the context
    const { id: taskId } = await agencyApi.createAndStartTask(seed.agencyId, 'Process this file [file: document.pdf]');
    const result = await agencyApi.waitForTask(taskId);

    expect(result.status).toBe('completed');
    expect(result.output).toContain('Processed attachment');
  });
});
