import { expect, test } from '../agency-fixture';
import { finalizeAgencyTaskResponse, sendTaskResponse } from '../helpers/fixture-builders';

function allStepExecutions(
  tasks: Array<{
    stepExecutions?: Array<{ stepId: string; stepName: string; status: string; input?: string; output?: string | null; attempt?: number }> | null;
  }>,
) {
  return tasks.flatMap((task) => task.stepExecutions ?? []);
}

/**
 * Repete o fluxo manual validado no projeto Lilka:
 * Executor implementa -> Validador revisa -> Executor ajusta -> Validador finaliza via step Finalizado.
 *
 * Também cobre:
 * - roteamento send_task entre steps autorizados
 * - agente ACP configurado via acpProvider (sem acpCommand)
 * - conclusão obrigatória com label no step Finalizado
 */
test.describe('Agency: Executor - Validador (fluxo Lilka)', () => {
  test('executa handoffs, usa ACP no Validador e finaliza com label concluído', async ({ agencyApi }) => {
    const seed = await agencyApi.seed({
      agencyName: 'Executor - Validador E2E',
      agencyDescription: 'Execução e validação com finalização obrigatória',
      agents: ['Executor', 'Validador', 'Finalizer'],
      acpAgents: ['Validador'],
      steps: [
        {
          name: 'Executor',
          order: 1,
          agentName: 'Executor',
          allowedNextStepNames: ['Validador'],
        },
        {
          name: 'Validador',
          order: 2,
          agentName: 'Validador',
          allowedNextStepNames: ['Executor', 'Finish'],
        },
        { name: 'Finish', order: 3, agentName: 'Finalizer' },
      ],
    });

    expect(seed.stepIds.Finalizado).toBeTruthy();

    // 1) Executor implementa e encaminha ao Validador
    await agencyApi.registerStepFixture(
      seed.stepIds.Executor,
      sendTaskResponse('Implementação simbólica concluída. Encaminhando para validação.', seed.stepIds.Validador),
    );

    // 2) Validador (ACP via provider) devolve feedback ao Executor
    await agencyApi.registerFixture('Validador', sendTaskResponse('Encontrei melhorias: detalhar o fluxo esperado no artefato.', seed.stepIds.Executor));

    // 3) Executor reenvia ao Validador após ajustes
    await agencyApi.registerStepFixture(seed.stepIds.Executor, sendTaskResponse('Ajustes aplicados conforme feedback do Validador.', seed.stepIds.Validador));

    // 4) Validador aprova e finaliza a task pelo step Finalizado com label obrigatória
    await agencyApi.registerFixture('Validador', sendTaskResponse('Revisão aprovada', seed.stepIds.Finish));
    await agencyApi.registerStepFixture(
      seed.stepIds.Finish,
      finalizeAgencyTaskResponse(seed.stepIds.Finalizado, 'Validação concluída. Fluxo de agência aprovado.', 'concluído'),
    );

    const { id: taskId } = await agencyApi.createAndStartTask(seed.agencyId, 'Teste E2E do fluxo Executor -> Validador -> Finalizado');

    const tasks = await agencyApi.waitForAgencyWorkflow(seed.agencyId);
    const rootTask = tasks.find((task) => task.id === taskId);
    expect(rootTask).toBeTruthy();
    expect(rootTask?.status, rootTask?.output ?? undefined).toBe('completed');
    expect(rootTask?.output).toContain('[concluído]');

    const steps = allStepExecutions(tasks);
    expect(steps.filter((step) => step.stepName === 'Executor')).toHaveLength(2);
    expect(steps.filter((step) => step.stepName === 'Validador')).toHaveLength(2);

    const finalStep = steps.find((step) => step.stepId === seed.stepIds.Finalizado);
    expect(finalStep?.status).toBe('completed');
    expect(finalStep?.output).toContain('[concluído]');
    expect(finalStep?.output).toContain('Validação concluída');
  });

  test('rejeita conclusão durante handoff do Validador', async ({ agencyApi }) => {
    const seed = await agencyApi.seed({
      agencyName: 'Executor - Validador Missing Label',
      agents: ['Executor', 'Validador'],
      acpAgents: ['Validador'],
      steps: [
        { name: 'Executor', order: 1, agentName: 'Executor', allowedNextStepNames: ['Validador'] },
        { name: 'Validador', order: 2, agentName: 'Validador', allowedNextStepNames: ['Executor'] },
      ],
    });

    await agencyApi.registerStepFixture(seed.stepIds.Executor, sendTaskResponse('Pronto para validação', seed.stepIds.Validador));
    await agencyApi.registerFixture('Validador', sendTaskResponse('Tentando finalizar sem label', seed.stepIds.Finalizado));

    const { id: taskId } = await agencyApi.createAndStartTask(seed.agencyId, 'Deve falhar sem label');
    const result = await agencyApi.waitForTask(taskId);

    expect(result.status).toBe('failed');

    expect(result.output).toContain('SEND_TASK_TERMINAL_TARGET');
    expect(result.stepExecutions?.some((step) => step.stepId === seed.stepIds.Finalizado)).toBe(false);
  });

  test('mapeia label falha para status failed no step Finalizado', async ({ agencyApi }) => {
    const seed = await agencyApi.seed({
      agencyName: 'Executor - Validador Failure Label',
      agents: ['Executor'],
      steps: [{ name: 'Executor', order: 1, agentName: 'Executor' }],
    });

    await agencyApi.registerStepFixture(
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
