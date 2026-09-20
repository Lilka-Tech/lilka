import { expect, test } from '../agency-fixture';
import { finalizeAgencyTaskResponse, sendTaskResponse, textResponse } from '../helpers/fixture-builders';

function allStepExecutions(tasks: Array<{ stepExecutions?: Array<{ stepName: string; status: string }> | null }>) {
  return tasks.flatMap((task) => task.stepExecutions ?? []);
}

test.describe('Agency: Dynamic routing skip paths', () => {
  test('send_task jumps over intermediate step to a later destination', async ({ agencyApi }) => {
    const seed = await agencyApi.seed({
      agencyName: 'Dynamic Skip Agency',
      agents: ['Planner', 'Router', 'Middle', 'Finisher'],
      steps: [
        { name: 'Plan', order: 0, agentName: 'Planner' },
        {
          name: 'Route',
          order: 1,
          agentName: 'Router',
          allowedNextStepNames: ['Finish', 'Plan', 'Middle'],
        },
        { name: 'Middle', order: 2, agentName: 'Middle' },
        { name: 'Finish', order: 3, agentName: 'Finisher' },
      ],
    });

    await agencyApi.registerStepFixture(seed.stepIds.Plan, sendTaskResponse('Plan ready', seed.stepIds.Route));
    await agencyApi.registerStepFixture(seed.stepIds.Route, sendTaskResponse('Skip middle and finish', seed.stepIds.Finish));
    await agencyApi.registerStepFixture(seed.stepIds.Middle, textResponse('Should not run'));
    await agencyApi.registerStepFixture(seed.stepIds.Finish, finalizeAgencyTaskResponse(seed.stepIds.Finalizado, 'Finished via dynamic route'));

    await agencyApi.createAndStartTask(seed.agencyId, 'Run skip flow');
    const tasks = await agencyApi.waitForAgencyWorkflow(seed.agencyId);
    const steps = allStepExecutions(tasks);

    expect(
      tasks.every((task) => task.status === 'completed'),
      JSON.stringify(tasks.map(({ status, output }) => ({ status, output }))),
    ).toBe(true);
    expect(tasks).toHaveLength(1);
    expect(steps.some((step) => step.stepName === 'Finish' && step.status === 'completed')).toBe(true);
    expect(steps.some((step) => step.stepName === 'Middle')).toBe(false);
  });
});
