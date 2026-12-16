import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'bun:test';
import {
  type AgencyExecutionHarness,
  createAgencyExecutionHarness,
  errorResponse,
  pollUntil,
  sendTaskResponse,
  slowResponse,
  textResponse,
} from './agency-execution.harness';

async function waitForRunningSteps(api: AgencyExecutionHarness, taskId: string, names: string[]) {
  await pollUntil(async () => {
    const task = await api.queryTask(taskId);
    return task.status === 'running' && names.every((name) => task.stepExecutions?.some((step) => step.stepName === name && step.status === 'running'));
  }, 10_000);
}

describe('Agency failure propagation and task cancellation', () => {
  let agencyApi: AgencyExecutionHarness;

  beforeAll(async () => {
    agencyApi = await createAgencyExecutionHarness('lilka-agency-fail-cancel-');
  }, 60_000);

  beforeEach(() => {
    agencyApi.clearFixtures();
  });

  afterAll(async () => {
    await agencyApi?.close();
  });

  describe('Step failure propagation', () => {
    it('error in middle step causes task to fail and prevents downstream steps', async () => {
      const seed = await agencyApi.seed({
        agencyName: 'Failure Agency',
        agents: ['Step1Agent', 'FailAgent', 'Step3Agent'],
        steps: [
          { name: 'Step1', order: 0, agentName: 'Step1Agent' },
          { name: 'FailStep', order: 1, agentName: 'FailAgent' },
          { name: 'Step3', order: 2, agentName: 'Step3Agent' },
        ],
      });

      agencyApi.registerStepFixture(seed.stepIds.Step1, sendTaskResponse('Step 1 output', seed.stepIds.FailStep));
      agencyApi.registerStepFixture(seed.stepIds.FailStep, errorResponse('Provider connection timeout'));
      agencyApi.registerStepFixture(seed.stepIds.Step3, textResponse('Should not reach here'));

      const { id: taskId } = await agencyApi.createAndStartTask(seed.agencyId, 'Will fail midway');
      const result = await agencyApi.waitForTask(taskId);

      expect(result.status).toBe('failed');
      expect((result.stepExecutions ?? []).find((s) => s.stepName === 'Step1')?.status).toBe('completed');
      const failStep = (result.stepExecutions ?? []).find((s) => s.stepName === 'FailStep');
      expect(failStep?.status).toBe('failed');
      expect(failStep?.output).toContain('timeout');
      expect((result.stepExecutions ?? []).find((s) => s.stepName === 'Step3')).toBeUndefined();
    });

    it('error in first step prevents all subsequent steps', async () => {
      const seed = await agencyApi.seed({
        agencyName: 'First Step Fail',
        agents: ['BadAgent', 'GoodAgent'],
        steps: [
          { name: 'Bad', order: 0, agentName: 'BadAgent' },
          { name: 'Good', order: 1, agentName: 'GoodAgent' },
        ],
      });

      agencyApi.registerStepFixture(seed.stepIds.Bad, errorResponse('Immediate failure'));
      agencyApi.registerStepFixture(seed.stepIds.Good, textResponse('Never runs'));

      const { id: taskId } = await agencyApi.createAndStartTask(seed.agencyId, 'Fail at start');
      const result = await agencyApi.waitForTask(taskId);

      expect(result.status).toBe('failed');
      expect((result.stepExecutions ?? []).find((s) => s.stepName === 'Bad')?.status).toBe('failed');
      expect((result.stepExecutions ?? []).find((s) => s.stepName === 'Good')).toBeUndefined();
    });

    it('error in parallel child fails the parent step and task', async () => {
      const seed = await agencyApi.seed({
        agencyName: 'Parallel Fail',
        agents: ['OkAgent', 'ErrorAgent'],
        steps: [
          {
            name: 'ParallelGroup',
            order: 0,
            allowedNextStepNames: ['Finalizado'],
            parallelChildren: [
              { name: 'OkChild', order: 0, agentName: 'OkAgent' },
              { name: 'ErrorChild', order: 1, agentName: 'ErrorAgent' },
            ],
          },
        ],
      });

      agencyApi.registerStepFixture(seed.stepIds.OkChild, textResponse('OK output'));
      agencyApi.registerStepFixture(seed.stepIds.ErrorChild, errorResponse('Parallel child crashed'));

      const { id: taskId } = await agencyApi.createAndStartTask(seed.agencyId, 'Parallel with failure');
      const result = await agencyApi.waitForTask(taskId);

      expect(result.status).toBe('failed');
      const errorChild = (result.stepExecutions ?? []).find((s) => s.stepName === 'ErrorChild');
      expect(errorChild?.status).toBe('failed');
    });
  });

  describe('Task cancellation', () => {
    it('cancelling a running task sets status to cancelled', async () => {
      const seed = await agencyApi.seed({
        agencyName: 'Cancellable Agency',
        agents: ['SlowAgent'],
        steps: [{ name: 'Slow', order: 0, agentName: 'SlowAgent' }],
      });

      agencyApi.registerStepFixture(seed.stepIds.Slow, slowResponse(500));

      const { id: taskId } = await agencyApi.createAndStartTask(seed.agencyId, 'Start then cancel');
      await waitForRunningSteps(agencyApi, taskId, ['Slow']);
      await agencyApi.cancelTask(taskId);

      await pollUntil(async () => (await agencyApi.queryTask(taskId)).status === 'cancelled', 5_000);
      const result = await agencyApi.queryTask(taskId);
      expect(result.status).toBe('cancelled');
    });

    it('cancel marks an observed running task as cancelled and stops subsequent iterations', async () => {
      const seed = await agencyApi.seed({
        agencyName: 'Cancel Event Check',
        agents: ['SlowAgent'],
        steps: [{ name: 'Slow', order: 0, agentName: 'SlowAgent', numberOfReexecutions: 5 }],
      });

      for (let i = 0; i < 5; i++) {
        agencyApi.registerStepFixture(seed.stepIds.Slow, slowResponse(200, `Iteration ${i}`));
      }

      const { id: taskId } = await agencyApi.createAndStartTask(seed.agencyId, 'Long running');
      await waitForRunningSteps(agencyApi, taskId, ['Slow']);
      await agencyApi.cancelTask(taskId);

      await pollUntil(async () => (await agencyApi.queryTask(taskId)).status === 'cancelled', 5_000);
      const result = await agencyApi.queryTask(taskId);
      expect(result.status).toBe('cancelled');
      const iterations = (result.stepExecutions ?? []).filter((s) => s.stepName === 'Slow');
      expect(iterations.length).toBeLessThan(5);
    });

    it('cancels both running parallel branches and leaves no running records or downstream work', async () => {
      const seed = await agencyApi.seed({
        agencyName: 'Parallel cancellation QA',
        agents: ['Cancel A', 'Cancel B', 'Never'],
        steps: [
          {
            name: 'Both',
            order: 0,
            parallelChildren: [
              { name: 'Branch A', order: 0, agentName: 'Cancel A' },
              { name: 'Branch B', order: 1, agentName: 'Cancel B' },
            ],
          },
          { name: 'Never reached', order: 1, agentName: 'Never' },
        ],
      });
      for (const name of ['Branch A', 'Branch B']) agencyApi.registerStepFixture(seed.stepIds[name], slowResponse(500));

      const { id } = await agencyApi.createAndStartTask(seed.agencyId, 'Observe both branches running, then interrupt');
      await waitForRunningSteps(agencyApi, id, ['Branch A', 'Branch B']);
      await agencyApi.cancelTask(id);

      await pollUntil(async () => {
        const task = await agencyApi.queryTask(id);
        return task.status === 'cancelled' && !(task.stepExecutions ?? []).some((step) => step.status === 'running');
      }, 5_000);

      const stopped = await agencyApi.queryTask(id);
      expect(stopped.stepExecutions?.some((step) => step.stepName === 'Never reached')).toBe(false);
      await new Promise((resolve) => setTimeout(resolve, 300));
      expect((await agencyApi.queryTask(id)).stepExecutions).toEqual(stopped.stepExecutions);
    });

    it('interrupts the active subagency and never resumes its parent continuation', async () => {
      const inner = await agencyApi.seed({
        agencyName: 'Cancel child QA',
        agents: ['Slow child QA'],
        steps: [{ name: 'Child running', order: 0, agentName: 'Slow child QA' }],
      });
      const parent = await agencyApi.seed({
        agencyName: 'Cancel parent QA',
        agents: ['Never parent QA'],
        steps: [
          { name: 'Delegated child', order: 0, subAgencyId: inner.agencyId },
          { name: 'Parent continuation', order: 1, agentName: 'Never parent QA' },
        ],
      });
      agencyApi.registerStepFixture(inner.stepIds['Child running'], slowResponse(500));

      const { id } = await agencyApi.createAndStartTask(parent.agencyId, 'Delegation is already active when interrupted');
      await waitForRunningSteps(agencyApi, id, ['Delegated child', 'Child running']);
      await agencyApi.cancelTask(id);

      await pollUntil(async () => {
        const task = await agencyApi.queryTask(id);
        return task.status === 'cancelled' && !(task.stepExecutions ?? []).some((step) => step.status === 'running');
      }, 5_000);

      const result = await agencyApi.queryTask(id);
      expect(result.stepExecutions?.some((step) => step.stepName === 'Parent continuation')).toBe(false);
    });
  });
});
