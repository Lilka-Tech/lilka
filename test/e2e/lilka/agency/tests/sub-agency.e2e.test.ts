import { expect, test } from '../agency-fixture';
import { completeSubagencyResponse, finalizeAgencyTaskResponse, sendTaskResponse } from '../helpers/fixture-builders';

test.describe('Agency: Sub-agency as Step', () => {
  test('executes sub-agency steps and returns combined output to parent', async ({ agencyApi }) => {
    // First create the inner sub-agency
    const innerSeed = await agencyApi.seed({
      agencyName: 'Inner Pipeline',
      agents: ['Analyzer', 'Synthesizer'],
      steps: [
        { name: 'Analyze', order: 0, agentName: 'Analyzer' },
        { name: 'Synthesize', order: 1, agentName: 'Synthesizer' },
      ],
    });

    // Then create the outer agency that references it as a sub-agency step
    const outerSeed = await agencyApi.seed({
      agencyName: 'Outer Pipeline',
      agents: ['Planner', 'Formatter'],
      steps: [
        { name: 'Plan', order: 0, agentName: 'Planner' },
        { name: 'SubPipeline', order: 1, subAgencyId: innerSeed.agencyId },
        { name: 'Format', order: 2, agentName: 'Formatter' },
      ],
    });

    // Register fixtures for outer steps
    await agencyApi.registerStepFixture(outerSeed.stepIds.Plan, sendTaskResponse('Plan: analyze and synthesize data', outerSeed.stepIds.SubPipeline));

    // Register fixtures for inner sub-agency steps
    await agencyApi.registerStepFixture(innerSeed.stepIds.Analyze, sendTaskResponse('Analysis: found 5 patterns', innerSeed.stepIds.Synthesize));
    await agencyApi.registerStepFixture(innerSeed.stepIds.Synthesize, completeSubagencyResponse('Synthesis: unified model', innerSeed.stepIds.Finalizado));

    // Register fixture for final outer step
    await agencyApi.registerStepFixture(outerSeed.stepIds.Format, finalizeAgencyTaskResponse(outerSeed.stepIds.Finalizado, 'Formatted final report'));

    const { id: taskId } = await agencyApi.createAndStartTask(outerSeed.agencyId, 'Process data');
    const result = await agencyApi.waitForTask(taskId);

    expect(result.status).toBe('completed');
    expect(result.output).toContain('Formatted final report');

    // Verify the sub-agency steps executed
    const steps = result.stepExecutions ?? [];
    const planStep = steps.find((s) => s.stepName === 'Plan');
    expect(planStep?.status).toBe('completed');

    // The sub-agency step itself should be completed
    const subStep = steps.find((s) => s.stepName === 'SubPipeline');
    expect(subStep?.status).toBe('completed');
    // Its output should contain the synthesis result from the inner agency
    expect(subStep?.output).toContain('Synthesis: unified model');

    // The Format step should receive the sub-agency output
    const formatStep = steps.find((s) => s.stepName === 'Format');
    expect(formatStep?.status).toBe('completed');
    expect(formatStep?.input).toContain('Synthesis: unified model');
    const requests = await agencyApi.generationRequests();
    const childRequest = requests.find((request) => request.stepId === innerSeed.stepIds.Analyze && request.taskId === taskId);
    expect(childRequest).toBeTruthy();
    const prompt = JSON.stringify(childRequest?.parsedPrompt);
    expect(prompt).toContain('already invoked this sub-agency');
    expect(prompt).toContain('original_objective_background');
    expect(prompt).toContain('received_input');
    expect(childRequest?.taskMissionContext).toBeUndefined();
  });

  test('sub-agency receives parent step output as input', async ({ agencyApi }) => {
    const innerSeed = await agencyApi.seed({
      agencyName: 'Child Agency',
      agents: ['ChildWorker'],
      steps: [{ name: 'ChildWork', order: 0, agentName: 'ChildWorker' }],
    });

    const outerSeed = await agencyApi.seed({
      agencyName: 'Parent Agency',
      agents: ['ParentWorker'],
      steps: [
        { name: 'ParentWork', order: 0, agentName: 'ParentWorker' },
        { name: 'Delegate', order: 1, subAgencyId: innerSeed.agencyId },
        { name: 'Close', order: 2, agentName: 'ParentWorker' },
      ],
    });

    await agencyApi.registerStepFixture(outerSeed.stepIds.ParentWork, sendTaskResponse('Parent produced: context data', outerSeed.stepIds.Delegate));
    await agencyApi.registerStepFixture(innerSeed.stepIds.ChildWork, completeSubagencyResponse('Child result', innerSeed.stepIds.Finalizado));
    await agencyApi.registerStepFixture(outerSeed.stepIds.Close, finalizeAgencyTaskResponse(outerSeed.stepIds.Finalizado, 'Parent closed after delegate'));

    const { id: taskId } = await agencyApi.createAndStartTask(outerSeed.agencyId, 'Go');
    const result = await agencyApi.waitForTask(taskId);

    expect(result.status).toBe('completed');

    // Child step should have received the parent's output
    const childSteps = result.stepExecutions?.filter((s) => s.stepName === 'ChildWork') ?? [];
    expect(childSteps.length).toBe(1);
    expect(childSteps[0]?.input).toContain('Parent produced: context data');
  });

  test('can finalize a sub-agency via send_task to Finalizado and route its aggregate back through the parent', async ({ agencyApi }) => {
    const innerSeed = await agencyApi.seed({
      agencyName: 'Early Exit Child',
      agents: ['ChildWorker'],
      steps: [{ name: 'ChildWork', order: 0, agentName: 'ChildWorker' }],
    });
    const outerSeed = await agencyApi.seed({
      agencyName: 'Early Exit Parent',
      agents: ['Formatter'],
      steps: [
        { name: 'Delegate', order: 0, subAgencyId: innerSeed.agencyId, allowedNextStepNames: ['Format'] },
        { name: 'Format', order: 1, agentName: 'Formatter' },
      ],
    });

    await agencyApi.registerStepFixture(innerSeed.stepIds.ChildWork, completeSubagencyResponse('Child completed early', innerSeed.stepIds.Finalizado));
    await agencyApi.registerStepFixture(outerSeed.stepIds.Format, finalizeAgencyTaskResponse(outerSeed.stepIds.Finalizado, 'Parent formatted child result'));

    const { id: taskId } = await agencyApi.createAndStartTask(outerSeed.agencyId, 'Go');
    const result = await agencyApi.waitForTask(taskId);

    expect(result.status).toBe('completed');
    expect(result.output).toContain('Parent formatted child result');
    const formatter = result.stepExecutions?.find((step) => step.stepName === 'Format');
    expect(formatter?.input).toContain('Child completed early');
  });
});
