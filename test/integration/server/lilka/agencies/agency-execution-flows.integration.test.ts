import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'bun:test';
import {
  type AgencyExecutionHarness,
  completeSubagencyResponse,
  createAgencyExecutionHarness,
  finalizeAgencyTaskResponse,
  sendTaskResponse,
  textResponse,
} from './agency-execution.harness';

describe('Agency execution flows (sequential, parallel, sub-agency, repetition, attachments, replay)', () => {
  let agencyApi: AgencyExecutionHarness;

  beforeAll(async () => {
    agencyApi = await createAgencyExecutionHarness('lilka-agency-flows-');
  }, 60_000);

  beforeEach(() => {
    agencyApi.clearFixtures();
  });

  afterAll(async () => {
    await agencyApi?.close();
  });

  describe('Sequential execution', () => {
    it('executes 3 steps in order, passing output as input to next step', async () => {
      const seed = await agencyApi.seed({
        agencyName: 'Sequential Agency',
        agents: ['Writer', 'Editor', 'Publisher'],
        steps: [
          { name: 'Draft', order: 0, agentName: 'Writer' },
          { name: 'Edit', order: 1, agentName: 'Editor' },
          { name: 'Publish', order: 2, agentName: 'Publisher' },
        ],
      });

      agencyApi.registerStepFixture(seed.stepIds.Draft, sendTaskResponse('Draft output: initial content', seed.stepIds.Edit));
      agencyApi.registerStepFixture(seed.stepIds.Edit, sendTaskResponse('Edited output: polished content', seed.stepIds.Publish));
      agencyApi.registerStepFixture(seed.stepIds.Publish, finalizeAgencyTaskResponse(seed.stepIds.Finalizado, 'Published output: final version'));

      const { id: taskId } = await agencyApi.createAndStartTask(seed.agencyId, 'Write about AI');
      const result = await agencyApi.waitForTask(taskId);

      expect(result.status).toBe('completed');
      expect(result.output).toContain('Published output: final version');

      const steps = result.stepExecutions ?? [];
      expect(steps.length).toBeGreaterThanOrEqual(3);

      const draft = steps.find((s) => s.stepName === 'Draft');
      const edit = steps.find((s) => s.stepName === 'Edit');
      const publish = steps.find((s) => s.stepName === 'Publish');

      expect(draft?.status).toBe('completed');
      expect(draft?.output).toContain('Draft output');

      expect(edit?.status).toBe('completed');
      expect(edit?.input).toContain('Draft output');
      expect(edit?.output).toContain('Edited output');

      expect(publish?.status).toBe('completed');
      expect(publish?.input).toContain('Edited output');
      expect(publish?.output).toContain('Published output');
    });

    it('first step receives user input as its input', async () => {
      const seed = await agencyApi.seed({
        agencyName: 'Input Pass-through',
        agents: ['Worker'],
        steps: [{ name: 'Work', order: 0, agentName: 'Worker' }],
      });

      agencyApi.registerStepFixture(seed.stepIds.Work, finalizeAgencyTaskResponse(seed.stepIds.Finalizado, 'Done'));
      const { id: taskId } = await agencyApi.createAndStartTask(seed.agencyId, 'User provided context');
      const result = await agencyApi.waitForTask(taskId);

      expect(result.status).toBe('completed');
      const step = result.stepExecutions?.find((s) => s.stepName === 'Work');
      expect(step?.input).toContain('User provided context');
    });
  });

  describe('Parallel agents', () => {
    it('executes parallel children concurrently and combines outputs', async () => {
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

      agencyApi.registerStepFixture(seed.stepIds.Research, textResponse('Research findings: AI trends 2026'));
      agencyApi.registerStepFixture(seed.stepIds.Design, textResponse('Design specs: modern UI'));
      agencyApi.registerStepFixture(seed.stepIds.Develop, textResponse('Code: implementation complete'));
      agencyApi.registerStepFixture(seed.stepIds.Close, finalizeAgencyTaskResponse(seed.stepIds.Finalizado, 'Parallel work closed'));

      const { id: taskId } = await agencyApi.createAndStartTask(seed.agencyId, 'Build a product');
      const result = await agencyApi.waitForTask(taskId);

      expect(result.status).toBe('completed');
      expect(result.output).toContain('Parallel work closed');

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

      const close = steps.find((s) => s.stepName === 'Close');
      expect(close?.input).toContain('[Research]');
      expect(close?.input).toContain('[Design]');
      expect(close?.input).toContain('[Develop]');
    });

    it('parallel step followed by sequential step passes combined output', async () => {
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

      agencyApi.registerStepFixture(seed.stepIds['Source A'], textResponse('Data from A'));
      agencyApi.registerStepFixture(seed.stepIds['Source B'], textResponse('Data from B'));
      agencyApi.registerStepFixture(seed.stepIds.Combine, finalizeAgencyTaskResponse(seed.stepIds.Finalizado, 'Combined result'));

      const { id: taskId } = await agencyApi.createAndStartTask(seed.agencyId, 'Gather and combine');
      const result = await agencyApi.waitForTask(taskId);

      expect(result.status).toBe('completed');
      expect(result.output).toContain('Combined result');

      const combineStep = result.stepExecutions?.find((s) => s.stepName === 'Combine');
      expect(combineStep?.input).toContain('Data from A');
      expect(combineStep?.input).toContain('Data from B');
    });

    it('waits for every parallel handoff before routing the aggregate to one destination', async () => {
      const seed = await agencyApi.seed({
        agencyName: 'Parallel Join Routing',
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

      agencyApi.registerStepFixture(seed.stepIds['Source A'], textResponse('A is ready'));
      agencyApi.registerStepFixture(seed.stepIds['Source B'], textResponse('B is ready'));
      agencyApi.registerStepFixture(seed.stepIds.Combine, finalizeAgencyTaskResponse(seed.stepIds.Finalizado, 'Combined after join'));

      const { id: taskId } = await agencyApi.createAndStartTask(seed.agencyId, 'Gather and combine');
      const result = await agencyApi.waitForTask(taskId);

      expect(result.status).toBe('completed');
      expect(result.output).toContain('Combined after join');
      const combineStep = result.stepExecutions?.find((step) => step.stepName === 'Combine');
      expect(combineStep?.input).toContain('A is ready');
      expect(combineStep?.input).toContain('B is ready');
    });

    it('rejects routes owned by parallel branches', async () => {
      await expect(
        agencyApi.seed({
          agencyName: 'Parallel Child Routing Is Invalid',
          agents: ['A', 'Combiner'],
          steps: [
            {
              name: 'Gather',
              order: 0,
              parallelChildren: [{ name: 'Source A', order: 0, agentName: 'A', allowedNextStepNames: ['Combine'] }],
            },
            { name: 'Combine', order: 1, agentName: 'Combiner' },
          ],
        }),
      ).rejects.toThrow(/parallel branch/i);
    });
  });

  describe('Sub-agency as step', () => {
    it('executes sub-agency steps and returns combined output to parent', async () => {
      const innerSeed = await agencyApi.seed({
        agencyName: 'Inner Pipeline',
        agents: ['Analyzer', 'Synthesizer'],
        steps: [
          { name: 'Analyze', order: 0, agentName: 'Analyzer' },
          { name: 'Synthesize', order: 1, agentName: 'Synthesizer' },
        ],
      });

      const outerSeed = await agencyApi.seed({
        agencyName: 'Outer Pipeline',
        agents: ['Planner', 'Formatter'],
        steps: [
          { name: 'Plan', order: 0, agentName: 'Planner' },
          { name: 'SubPipeline', order: 1, subAgencyId: innerSeed.agencyId },
          { name: 'Format', order: 2, agentName: 'Formatter' },
        ],
      });

      agencyApi.registerStepFixture(outerSeed.stepIds.Plan, sendTaskResponse('Plan: analyze and synthesize data', outerSeed.stepIds.SubPipeline));
      agencyApi.registerStepFixture(innerSeed.stepIds.Analyze, sendTaskResponse('Analysis: found 5 patterns', innerSeed.stepIds.Synthesize));
      agencyApi.registerStepFixture(innerSeed.stepIds.Synthesize, completeSubagencyResponse('Synthesis: unified model', innerSeed.stepIds.Finalizado));
      agencyApi.registerStepFixture(outerSeed.stepIds.Format, finalizeAgencyTaskResponse(outerSeed.stepIds.Finalizado, 'Formatted final report'));

      const { id: taskId } = await agencyApi.createAndStartTask(outerSeed.agencyId, 'Process data');
      const result = await agencyApi.waitForTask(taskId);

      expect(result.status).toBe('completed');
      expect(result.output).toContain('Formatted final report');

      const steps = result.stepExecutions ?? [];
      expect(steps.find((s) => s.stepName === 'Plan')?.status).toBe('completed');
      const subStep = steps.find((s) => s.stepName === 'SubPipeline');
      expect(subStep?.status).toBe('completed');
      expect(subStep?.output).toContain('Synthesis: unified model');

      const formatStep = steps.find((s) => s.stepName === 'Format');
      expect(formatStep?.status).toBe('completed');
      expect(formatStep?.input).toContain('Synthesis: unified model');

      const requests = agencyApi.generationRequests();
      const childRequest = requests.find((request) => request.stepId === innerSeed.stepIds.Analyze && request.taskId === taskId);
      expect(childRequest).toBeTruthy();
      const prompt = JSON.stringify(childRequest?.parsedPrompt);
      expect(prompt).toContain('already invoked this sub-line');
      expect(prompt).toContain('original_objective_background');
      expect(prompt).toContain('received_input');
      expect(childRequest?.taskMissionContext).toBeUndefined();
    });

    it('sub-agency receives parent step output as input', async () => {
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

      agencyApi.registerStepFixture(outerSeed.stepIds.ParentWork, sendTaskResponse('Parent produced: context data', outerSeed.stepIds.Delegate));
      agencyApi.registerStepFixture(innerSeed.stepIds.ChildWork, completeSubagencyResponse('Child result', innerSeed.stepIds.Finalizado));
      agencyApi.registerStepFixture(outerSeed.stepIds.Close, finalizeAgencyTaskResponse(outerSeed.stepIds.Finalizado, 'Parent closed after delegate'));

      const { id: taskId } = await agencyApi.createAndStartTask(outerSeed.agencyId, 'Go');
      const result = await agencyApi.waitForTask(taskId);

      expect(result.status).toBe('completed');
      const childSteps = result.stepExecutions?.filter((s) => s.stepName === 'ChildWork') ?? [];
      expect(childSteps.length).toBe(1);
      expect(childSteps[0]?.input).toContain('Parent produced: context data');
    });

    it('can finalize a sub-agency via send_task to Finalizado and route its aggregate back through the parent', async () => {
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

      agencyApi.registerStepFixture(innerSeed.stepIds.ChildWork, completeSubagencyResponse('Child completed early', innerSeed.stepIds.Finalizado));
      agencyApi.registerStepFixture(outerSeed.stepIds.Format, finalizeAgencyTaskResponse(outerSeed.stepIds.Finalizado, 'Parent formatted child result'));

      const { id: taskId } = await agencyApi.createAndStartTask(outerSeed.agencyId, 'Go');
      const result = await agencyApi.waitForTask(taskId);

      expect(result.status).toBe('completed');
      expect(result.output).toContain('Parent formatted child result');
      const formatter = result.stepExecutions?.find((step) => step.stepName === 'Format');
      expect(formatter?.input).toContain('Child completed early');
    });
  });

  describe('Step repetition, attachments, and replay', () => {
    it('executes a step N times when numberOfReexecutions is set', async () => {
      const seed = await agencyApi.seed({
        agencyName: 'Repetition Agency',
        agents: ['Iterator'],
        steps: [{ name: 'Iterate', order: 0, agentName: 'Iterator', numberOfReexecutions: 3 }],
      });

      agencyApi.registerStepFixture(seed.stepIds.Iterate, textResponse('Iteration 1: initial'));
      agencyApi.registerStepFixture(seed.stepIds.Iterate, textResponse('Iteration 2: improved'));
      agencyApi.registerStepFixture(seed.stepIds.Iterate, finalizeAgencyTaskResponse(seed.stepIds.Finalizado, 'Iteration 3: final'));

      const { id: taskId } = await agencyApi.createAndStartTask(seed.agencyId, 'Iterate on this');
      const result = await agencyApi.waitForTask(taskId);

      expect(result.status).toBe('completed');
      expect(result.output).toContain('Iteration 3: final');

      const iterations = (result.stepExecutions ?? []).filter((s) => s.stepName === 'Iterate');
      expect(iterations.length).toBe(3);
      expect(iterations[0]?.attempt).toBe(1);
      expect(iterations[1]?.attempt).toBe(2);
      expect(iterations[2]?.attempt).toBe(3);
      expect(iterations[1]?.input).toContain('Iteration 1: initial');
      expect(iterations[2]?.input).toContain('Iteration 2: improved');
    });

    it('repetition followed by next step receives last iteration output', async () => {
      const seed = await agencyApi.seed({
        agencyName: 'Repeat Then Next',
        agents: ['Refiner', 'Summarizer'],
        steps: [
          { name: 'Refine', order: 0, agentName: 'Refiner', numberOfReexecutions: 2 },
          { name: 'Summarize', order: 1, agentName: 'Summarizer' },
        ],
      });

      agencyApi.registerStepFixture(seed.stepIds.Refine, textResponse('Refinement pass 1'));
      agencyApi.registerStepFixture(seed.stepIds.Refine, sendTaskResponse('Refinement pass 2', seed.stepIds.Summarize));
      agencyApi.registerStepFixture(seed.stepIds.Summarize, finalizeAgencyTaskResponse(seed.stepIds.Finalizado, 'Summary done'));

      const { id: taskId } = await agencyApi.createAndStartTask(seed.agencyId, 'Refine and summarize');
      const result = await agencyApi.waitForTask(taskId);

      expect(result.status).toBe('completed');
      expect(result.output).toContain('Summary done');

      const summarize = (result.stepExecutions ?? []).find((s) => s.stepName === 'Summarize');
      expect(summarize?.input).toContain('Refinement pass 2');
    });

    it('handles task creation with attachment references in input', async () => {
      const seed = await agencyApi.seed({
        agencyName: 'Attachment Agency',
        agents: ['Worker'],
        steps: [{ name: 'Process', order: 0, agentName: 'Worker' }],
      });

      agencyApi.registerStepFixture(seed.stepIds.Process, finalizeAgencyTaskResponse(seed.stepIds.Finalizado, 'Processed attachment'));

      const { id: taskId } = await agencyApi.createAndStartTask(seed.agencyId, 'Process this file [file: document.pdf]');
      const result = await agencyApi.waitForTask(taskId);

      expect(result.status).toBe('completed');
      expect(result.output).toContain('Processed attachment');
    });

    it('supports replaying a task execution sequentially on the same agency', async () => {
      const seed = await agencyApi.seed({
        agencyName: 'Replay Agency',
        agents: ['Replayer'],
        steps: [{ name: 'Step1', order: 0, agentName: 'Replayer' }],
      });

      agencyApi.registerStepFixture(seed.stepIds.Step1, finalizeAgencyTaskResponse(seed.stepIds.Finalizado, 'First execution'));
      const { id: taskId } = await agencyApi.createAndStartTask(seed.agencyId, 'Do something');
      const result1 = await agencyApi.waitForTask(taskId);
      expect(result1.status).toBe('completed');

      agencyApi.registerStepFixture(seed.stepIds.Step1, finalizeAgencyTaskResponse(seed.stepIds.Finalizado, 'Second execution'));
      const { id: replayTaskId } = await agencyApi.createAndStartTask(seed.agencyId, 'Do something again');
      const result2 = await agencyApi.waitForTask(replayTaskId);
      expect(result2.status).toBe('completed');
      expect(result2.output).toContain('Second execution');
    });
  });
});
