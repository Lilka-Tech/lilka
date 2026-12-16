import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'bun:test';
import {
  type AgencyExecutionHarness,
  createAgencyExecutionHarness,
  finalizeAgencyTaskResponse,
  qualityGateFail,
  qualityGatePass,
  sendTaskResponse,
  type TaskResult,
  textResponse,
} from './agency-execution.harness';

function allStepExecutions(tasks: TaskResult[]) {
  return tasks.flatMap((task) => task.stepExecutions ?? []);
}

describe('Agency dynamic routing, quality gates, and Executor-Validador finalization', () => {
  let agencyApi: AgencyExecutionHarness;

  beforeAll(async () => {
    agencyApi = await createAgencyExecutionHarness('lilka-agency-routing-');
  }, 60_000);

  beforeEach(() => {
    agencyApi.clearFixtures();
  });

  afterAll(async () => {
    await agencyApi?.close();
  });

  describe('Dynamic routing with send_task', () => {
    it('reviewer routes back for revision, then workflow completes in the same task', async () => {
      const seed = await agencyApi.seed({
        agencyName: 'Dynamic Retry Agency',
        agents: ['Executor', 'Reviewer', 'Finalizer'],
        steps: [
          { name: 'Execute', order: 0, agentName: 'Executor' },
          {
            name: 'Review',
            order: 1,
            agentName: 'Reviewer',
            allowedNextStepNames: ['Execute', 'Finalize'],
          },
          { name: 'Finalize', order: 2, agentName: 'Finalizer' },
        ],
      });

      agencyApi.registerStepFixture(seed.stepIds.Execute, sendTaskResponse('First draft: incomplete', seed.stepIds.Review));
      agencyApi.registerStepFixture(seed.stepIds.Review, sendTaskResponse('Missing details, add more context', seed.stepIds.Execute));
      agencyApi.registerStepFixture(seed.stepIds.Execute, sendTaskResponse('Second draft: complete with details', seed.stepIds.Review));
      agencyApi.registerStepFixture(seed.stepIds.Review, sendTaskResponse('Good quality, approved', seed.stepIds.Finalize));
      agencyApi.registerStepFixture(seed.stepIds.Finalize, finalizeAgencyTaskResponse(seed.stepIds.Finalizado, 'Final output: published'));

      const { id: taskId } = await agencyApi.createAndStartTask(seed.agencyId, 'Write an article');
      const tasks = await agencyApi.waitForAgencyWorkflow(seed.agencyId);
      const steps = allStepExecutions(tasks);

      expect(tasks.every((task) => task.status === 'completed')).toBe(true);
      expect(tasks.some((task) => task.id === taskId)).toBe(true);
      expect(tasks).toHaveLength(1);

      expect(steps.filter((step) => step.stepName === 'Execute')).toHaveLength(2);
      expect(steps.filter((step) => step.stepName === 'Review')).toHaveLength(2);
      const finalizeAttempts = steps.filter((step) => step.stepName === 'Finalize');
      expect(finalizeAttempts).toHaveLength(1);
      expect(finalizeAttempts[0]?.status).toBe('completed');

      const rootTask = tasks.find((task) => task.id === taskId);
      expect(rootTask?.output).toBeTruthy();
    });

    it('same task receives feedback routed via send_task', async () => {
      const seed = await agencyApi.seed({
        agencyName: 'Dynamic Feedback Agency',
        agents: ['Worker', 'Checker', 'Finalizer'],
        steps: [
          { name: 'Work', order: 0, agentName: 'Worker', allowedNextStepNames: ['Check', 'Finalize'] },
          { name: 'Check', order: 1, agentName: 'Checker', allowedNextStepNames: ['Work'] },
          { name: 'Finalize', order: 2, agentName: 'Finalizer' },
        ],
      });

      agencyApi.registerStepFixture(seed.stepIds.Work, sendTaskResponse('Attempt 1 output', seed.stepIds.Check));
      agencyApi.registerStepFixture(seed.stepIds.Check, sendTaskResponse('Needs more data', seed.stepIds.Work));
      agencyApi.registerStepFixture(seed.stepIds.Work, sendTaskResponse('Attempt 2 output with more data', seed.stepIds.Finalize));
      agencyApi.registerStepFixture(seed.stepIds.Finalize, finalizeAgencyTaskResponse(seed.stepIds.Finalizado, 'Feedback incorporated'));

      await agencyApi.createAndStartTask(seed.agencyId, 'Do work');
      const tasks = await agencyApi.waitForAgencyWorkflow(seed.agencyId);
      const workAttempts = allStepExecutions(tasks).filter((step) => step.stepName === 'Work');

      expect(tasks).toHaveLength(1);
      expect(tasks[0].status).toBe('completed');
      expect(workAttempts).toHaveLength(2);
      expect(workAttempts[1]?.input).toContain('Needs more data');
      const finalizeAttempts = allStepExecutions(tasks).filter((step) => step.stepName === 'Finalize');
      expect(finalizeAttempts).toHaveLength(1);
      expect(finalizeAttempts[0]?.status).toBe('completed');
      expect(finalizeAttempts[0]?.input).toContain('Attempt 2 output with more data');
    });

    it('send_task jumps over intermediate step to a later destination', async () => {
      const seed = await agencyApi.seed({
        agencyName: 'Dynamic Skip Agency',
        agents: ['Planner', 'Router', 'Middle', 'Finisher'],
        steps: [
          { name: 'Plan', order: 0, agentName: 'Planner' },
          { name: 'Route', order: 1, agentName: 'Router', allowedNextStepNames: ['Finish', 'Plan', 'Middle'] },
          { name: 'Middle', order: 2, agentName: 'Middle' },
          { name: 'Finish', order: 3, agentName: 'Finisher' },
        ],
      });

      agencyApi.registerStepFixture(seed.stepIds.Plan, sendTaskResponse('Plan ready', seed.stepIds.Route));
      agencyApi.registerStepFixture(seed.stepIds.Route, sendTaskResponse('Skip middle and finish', seed.stepIds.Finish));
      agencyApi.registerStepFixture(seed.stepIds.Middle, textResponse('Should not run'));
      agencyApi.registerStepFixture(seed.stepIds.Finish, finalizeAgencyTaskResponse(seed.stepIds.Finalizado, 'Finished via dynamic route'));

      await agencyApi.createAndStartTask(seed.agencyId, 'Run skip flow');
      const tasks = await agencyApi.waitForAgencyWorkflow(seed.agencyId);
      const steps = allStepExecutions(tasks);

      expect(tasks.every((task) => task.status === 'completed')).toBe(true);
      expect(tasks).toHaveLength(1);
      expect(steps.some((step) => step.stepName === 'Finish' && step.status === 'completed')).toBe(true);
      expect(steps.some((step) => step.stepName === 'Middle')).toBe(false);
    });
  });

  describe('Quality gate execution', () => {
    it('quality gate requests changes, retries the allowed previous step, then completes after approval', async () => {
      const seed = await agencyApi.seed({
        agencyName: 'Quality Gate Retry Agency',
        agents: ['Worker', 'QA', 'Finalizer'],
        steps: [
          { name: 'Work', order: 0, agentName: 'Worker' },
          {
            name: 'QA',
            order: 1,
            agentName: 'QA',
            stepKind: 'quality_gate',
            allowedNextStepNames: ['Work', 'Finalize'],
            maxRetries: 2,
          },
          { name: 'Finalize', order: 2, agentName: 'Finalizer' },
        ],
      });

      agencyApi.registerStepFixture(seed.stepIds.Work, sendTaskResponse('Attempt 1 output', seed.stepIds.QA));
      agencyApi.registerStepFixture(seed.stepIds.QA, qualityGateFail('Missing acceptance criteria'));
      agencyApi.registerStepFixture(seed.stepIds.Work, sendTaskResponse('Attempt 2 output with acceptance criteria', seed.stepIds.QA));
      agencyApi.registerStepFixture(seed.stepIds.QA, qualityGatePass('Approved after retry'));
      agencyApi.registerStepFixture(seed.stepIds.Finalize, finalizeAgencyTaskResponse(seed.stepIds.Finalizado, 'Final output after approval'));

      const { id: taskId } = await agencyApi.createAndStartTask(seed.agencyId, 'Build feature');
      const result = await agencyApi.waitForTask(taskId);
      const steps = result.stepExecutions ?? [];

      expect(result.status).toBe('completed');
      expect(result.output).toContain('Final output after approval');

      const workAttempts = steps.filter((step) => step.stepName === 'Work');
      expect(workAttempts).toHaveLength(2);
      expect(workAttempts[1]?.input).toContain('Missing acceptance criteria');

      const qaAttempts = steps.filter((step) => step.stepName === 'QA');
      expect(qaAttempts).toHaveLength(2);
      expect(qaAttempts[0]?.validation).toMatchObject({ status: 'changes_requested', feedback: 'Missing acceptance criteria' });
      expect(qaAttempts[1]?.validation).toMatchObject({ status: 'approved', feedback: 'Approved after retry' });

      const finalize = steps.find((step) => step.stepName === 'Finalize');
      expect(finalize?.status).toBe('completed');
      expect(finalize?.input).toContain('Approved after retry');
    });
  });

  describe('Executor - Validador finalization contract', () => {
    it('executes handoffs, uses ACP on Validador, and finalizes with concluído label', async () => {
      const seed = await agencyApi.seed({
        agencyName: 'Executor - Validador Integration',
        agencyDescription: 'Execução e validação com finalização obrigatória',
        agents: ['Executor', 'Validador', 'Finalizer'],
        acpAgents: ['Validador'],
        steps: [
          { name: 'Executor', order: 1, agentName: 'Executor', allowedNextStepNames: ['Validador'] },
          { name: 'Validador', order: 2, agentName: 'Validador', allowedNextStepNames: ['Executor', 'Finish'] },
          { name: 'Finish', order: 3, agentName: 'Finalizer' },
        ],
      });

      expect(seed.stepIds.Finalizado).toBeTruthy();

      agencyApi.registerStepFixture(
        seed.stepIds.Executor,
        sendTaskResponse('Implementação simbólica concluída. Encaminhando para validação.', seed.stepIds.Validador),
      );
      agencyApi.registerFixture('Validador', sendTaskResponse('Encontrei melhorias: detalhar o fluxo esperado no artefato.', seed.stepIds.Executor));
      agencyApi.registerStepFixture(seed.stepIds.Executor, sendTaskResponse('Ajustes aplicados conforme feedback do Validador.', seed.stepIds.Validador));
      agencyApi.registerFixture('Validador', sendTaskResponse('Revisão aprovada', seed.stepIds.Finish));
      agencyApi.registerStepFixture(
        seed.stepIds.Finish,
        finalizeAgencyTaskResponse(seed.stepIds.Finalizado, 'Validação concluída. Fluxo de agência aprovado.', 'concluído'),
      );

      const { id: taskId } = await agencyApi.createAndStartTask(seed.agencyId, 'Teste do fluxo Executor -> Validador -> Finalizado');
      const tasks = await agencyApi.waitForAgencyWorkflow(seed.agencyId);
      const rootTask = tasks.find((task) => task.id === taskId);
      expect(rootTask?.status).toBe('completed');
      expect(rootTask?.output).toContain('[concluído]');

      const steps = allStepExecutions(tasks);
      expect(steps.filter((step) => step.stepName === 'Executor')).toHaveLength(2);
      expect(steps.filter((step) => step.stepName === 'Validador')).toHaveLength(2);

      const finalStep = steps.find((step) => step.stepId === seed.stepIds.Finalizado);
      expect(finalStep?.status).toBe('completed');
      expect(finalStep?.output).toContain('[concluído]');
      expect(finalStep?.output).toContain('Validação concluída');
    });

    it('rejects terminal completion during handoff of Validador', async () => {
      const seed = await agencyApi.seed({
        agencyName: 'Executor - Validador Missing Label',
        agents: ['Executor', 'Validador'],
        acpAgents: ['Validador'],
        steps: [
          { name: 'Executor', order: 1, agentName: 'Executor', allowedNextStepNames: ['Validador'] },
          { name: 'Validador', order: 2, agentName: 'Validador', allowedNextStepNames: ['Executor'] },
        ],
      });

      agencyApi.registerStepFixture(seed.stepIds.Executor, sendTaskResponse('Pronto para validação', seed.stepIds.Validador));
      agencyApi.registerFixture('Validador', sendTaskResponse('Tentando finalizar sem label', seed.stepIds.Finalizado));

      const { id: taskId } = await agencyApi.createAndStartTask(seed.agencyId, 'Deve falhar sem label');
      const result = await agencyApi.waitForTask(taskId);

      expect(result.status).toBe('failed');
      expect(result.output).toContain('SEND_TASK_TERMINAL_TARGET');
      expect(result.stepExecutions?.some((step) => step.stepId === seed.stepIds.Finalizado)).toBe(false);
    });

    it('maps falha label to failed task status at Finalizado step', async () => {
      const seed = await agencyApi.seed({
        agencyName: 'Executor - Validador Failure Label',
        agents: ['Executor'],
        steps: [{ name: 'Executor', order: 1, agentName: 'Executor' }],
      });

      agencyApi.registerStepFixture(
        seed.stepIds.Executor,
        finalizeAgencyTaskResponse(seed.stepIds.Finalizado, 'Critérios não atendidos após revisão.', 'falha'),
      );

      const { id: taskId } = await agencyApi.createAndStartTask(seed.agencyId, 'Encerrar com falha');
      const result = await agencyApi.waitForTask(taskId);

      expect(result.status).toBe('failed');
      expect(result.output).toContain('[falha]');
      expect(result.stepExecutions?.find((step) => step.stepId === seed.stepIds.Finalizado)?.status).toBe('completed');
    });
  });
});
