import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import type { INestApplication } from '@nestjs/common';
import { getRepositoryToken } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import { CreateAgencyUseCase } from '@/server/lilka/agencies/domain/use-cases/create-agency.use-case';
import { CreateAgentUseCase } from '@/server/lilka/agents/domain/use-cases/create-agent.use-case';
import { McpEntity } from '@/server/lilka/mcps/domain/entities/mcp.entity';
import { AiContract } from '@/server/lilka/messages/domain/contracts/ai.contract';
import { MessageStreamService } from '@/server/lilka/messages/domain/services/message-stream.service';
import { GenerateTaskStepMessageUseCase } from '@/server/lilka/messages/domain/use-cases/generate-task-step-message.use-case';
import { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { ProviderEntity } from '@/server/lilka/providers/domain/entities/provider.entity';
import { CreateStepUseCase } from '@/server/lilka/steps/domain/use-cases/create-step.use-case';
import { TaskRepository } from '@/server/lilka/tasks/domain/repositories/task.repository';
import { TaskLiveEventService } from '@/server/lilka/tasks/domain/services/task-live-event.service';
import { ExecuteTaskUseCase } from '@/server/lilka/tasks/domain/use-cases/execute-task.use-case';
import { ProviderName } from '@/server/shared/enums/ai/provider-name.enum';
import { createTestApp, modules } from '../setup';

class ScenarioAiContract extends AiContract {
  readonly calls: Array<{ agentName: string; mcpNames: string[] }> = [];
  private readonly counts = new Map<string, number>();

  async *generateStream(data: any): AsyncGenerator<any, any, unknown> {
    const agentName = data.agent.name as string;
    const count = (this.counts.get(agentName) ?? 0) + 1;
    this.counts.set(agentName, count);
    this.calls.push({
      agentName,
      mcpNames: (data.agent.mcpPermissions ?? []).map((permission: any) => permission.mcp?.name).filter(Boolean),
    });

    yield { type: 'reasoning-delta', textDelta: `think:${agentName}:${count}` };
    yield { type: 'tool-call', toolName: 'execute_mcp', input: { mcpName: 'scenario-mcp', agentName } };
    yield { type: 'tool-result', toolName: 'execute_mcp', output: { ok: true, agentName } };

    const output =
      agentName === 'Validator'
        ? JSON.stringify(count === 1 ? { passed: false, feedback: 'volte para o paralelo' } : { passed: true, feedback: 'ok' })
        : `${agentName} output ${count}`;
    yield { type: 'text-delta', textDelta: output };
    return { text: output, streamParts: [] };
  }

  async generateConversationTitle() {
    return 'Scenario title';
  }
}

describe('Task execution flow integration', () => {
  let app: INestApplication;
  let executeTask: ExecuteTaskUseCase;
  let taskRepository: TaskRepository;
  let taskLiveEvents: TaskLiveEventService;
  let messageStream: MessageStreamService;
  let ai: ScenarioAiContract;

  beforeAll(async () => {
    ({ app } = await createTestApp([
      modules.providers,
      modules.models,
      modules.tools,
      modules.skills,
      modules.commands,
      modules.agents,
      modules.steps,
      modules.agencies,
      modules.mcps,
      modules['user-settings'],
      modules.filesystem,
      modules.tasks,
      modules.messages,
    ]));
    ai = new ScenarioAiContract();
    (app.get(GenerateTaskStepMessageUseCase) as unknown as { aiContract: AiContract }).aiContract = ai;
    executeTask = app.get(ExecuteTaskUseCase);
    taskRepository = app.get(TaskRepository);
    taskLiveEvents = app.get(TaskLiveEventService);
    messageStream = app.get(MessageStreamService);
  });

  afterAll(async () => {
    await app.close();
  });

  it('executes a real agency with loop, parallel agents, sub-agency, validator return, and MCP-enabled agent context', async () => {
    const provider = await app.get<Repository<ProviderEntity>>(getRepositoryToken(ProviderEntity)).save({
      name: ProviderName.OLLAMA,
      baseUrl: 'http://localhost:11434',
      apiKey: 'test-key',
    });
    const model = await app.get<Repository<ModelEntity>>(getRepositoryToken(ModelEntity)).save({
      name: 'scenario-model',
      provider,
      supportsTools: true,
      supportsStreaming: true,
    });
    await app.get<Repository<McpEntity>>(getRepositoryToken(McpEntity)).save({
      name: 'scenario-mcp',
      transport: 'stdio' as any,
      command: 'scenario-mcp',
    });

    const createAgent = app.get(CreateAgentUseCase);
    const refiner = await createAgent.execute({
      name: 'Refiner',
      description: 'Refines an idea three times',
      systemPrompt: 'Refine.',
      model,
    });
    const branchA = await createAgent.execute({ name: 'Branch A', description: 'Parallel A', systemPrompt: 'A.', model });
    const branchB = await createAgent.execute({ name: 'Branch B', description: 'Parallel B', systemPrompt: 'B.', model });
    const subAgent = await createAgent.execute({ name: 'Sub Agent', description: 'Sub agency worker', systemPrompt: 'Sub.', model });
    const validator = await createAgent.execute({
      name: 'Validator',
      description: 'Validates and can request return',
      systemPrompt: 'Validate.',
      model,
    });

    const createAgency = app.get(CreateAgencyUseCase);
    const createStep = app.get(CreateStepUseCase);
    const subAgency = await createAgency.execute({
      name: 'Scenario Sub Agency',
      description: 'Nested flow',
      outputFormat: 'md' as any,
    });
    await createStep.execute({ agencyId: subAgency.id, name: 'Sub agency worker', order: 0, agentId: subAgent.id });

    const agency = await createAgency.execute({
      name: 'Scenario Runtime Agency',
      description: 'Loop, parallel, subagency and validator',
      outputFormat: 'md' as any,
    });
    const refineStep = await createStep.execute({ agencyId: agency.id, name: 'Refine idea', order: 0, agentId: refiner.id, numberOfReexecutions: 3 });
    const parallelStep = await createStep.execute({ agencyId: agency.id, name: 'Parallel review', order: 1 });
    await createStep.execute({ agencyId: agency.id, name: 'Branch A', order: 0, parentId: parallelStep.id, agentId: branchA.id });
    await createStep.execute({ agencyId: agency.id, name: 'Branch B', order: 1, parentId: parallelStep.id, agentId: branchB.id });
    await createStep.execute({ agencyId: agency.id, name: 'Nested agency', order: 2, subAgencyId: subAgency.id });
    await createStep.execute({
      agencyId: agency.id,
      name: 'Validator',
      order: 3,
      agentId: validator.id,
      maxRetries: 2,
    });

    const task = await taskRepository.create({ type: 'agency' as any, agencyId: agency.id, input: 'ideia base' });
    const progress: any[] = [];
    const messageChunks: any[] = [];
    const collectProgress = (async () => {
      for await (const chunk of taskLiveEvents.subscribe(task!.id)) {
        progress.push(chunk);
        if (chunk.type === 'done' || chunk.type === 'error') break;
      }
    })();
    const collectMessageChunks = (async () => {
      const iterator = messageStream.subscribeTask(task!.id) as AsyncIterableIterator<any>;
      try {
        for await (const chunk of iterator) {
          messageChunks.push(chunk);
          if (
            messageChunks.some((item) => item.type === 'reasoning-delta') &&
            messageChunks.some((item) => item.type === 'tool-call') &&
            messageChunks.some((item) => item.type === 'tool-result') &&
            messageChunks.some((item) => item.type === 'text-delta')
          ) {
            break;
          }
        }
      } finally {
        await iterator.return?.(undefined);
      }
    })();

    await executeTask.execute(task!.id);
    await collectProgress;
    await collectMessageChunks;

    const saved = await taskRepository.findById(task!.id);
    const stepExecs = saved?.stepExecutions ?? [];

    // End-to-end: the multi-step agency completes through loop, parallel, sub-agency and validator.
    expect(saved?.status).toBe('completed' as any);

    // Loop / reexecution: the refine step ran at least its 3 configured reexecutions.
    expect(stepExecs.filter((record) => record.stepId === refineStep.id).length).toBeGreaterThanOrEqual(3);

    // Parallel: both branches and the parallel parent completed.
    expect(stepExecs.some((record) => record.stepName === 'Branch A' && record.status === 'completed')).toBe(true);
    expect(stepExecs.some((record) => record.stepName === 'Branch B' && record.status === 'completed')).toBe(true);
    expect(stepExecs.some((record) => record.stepId === parallelStep.id && record.status === 'completed')).toBe(true);

    // Sub-agency: the nested worker executed and the nested step completed.
    expect(stepExecs.some((record) => record.stepName === 'Sub agency worker' && record.status === 'completed')).toBe(true);
    expect(stepExecs.some((record) => record.stepName === 'Nested agency' && record.status === 'completed')).toBe(true);

    // Validator / quality gate participated in the run.
    expect(stepExecs.some((record) => record.stepName === 'Validator')).toBe(true);
    expect(progress.some((chunk) => chunk.type === 'quality-gate-result')).toBe(true);

    // Realtime board channel carries structured lifecycle events (what moves the cards)
    // but never leaks token-level generation chunks.
    expect(progress.some((chunk) => chunk.type === 'step-start')).toBe(true);
    expect(progress.some((chunk) => chunk.type === 'step-done')).toBe(true);
    expect(progress.some((chunk) => chunk.type === 'done')).toBe(true);
    expect(progress.some((chunk) => chunk.type === 'reasoning' || chunk.type === 'reasoning-delta')).toBe(false);
    expect(progress.some((chunk) => chunk.type === 'tool-call')).toBe(false);
    expect(progress.some((chunk) => chunk.type === 'tool-result')).toBe(false);

    // Realtime generation stream carries token-level chunks, including MCP tool execution.
    expect(messageChunks.some((chunk) => chunk.type === 'reasoning-delta')).toBe(true);
    expect(messageChunks.some((chunk) => chunk.type === 'tool-call' && chunk.toolName === 'execute_mcp')).toBe(true);
    expect(messageChunks.some((chunk) => chunk.type === 'tool-result' && chunk.toolName === 'execute_mcp')).toBe(true);
    expect(messageChunks.some((chunk) => chunk.type === 'text-delta')).toBe(true);
  });
});
