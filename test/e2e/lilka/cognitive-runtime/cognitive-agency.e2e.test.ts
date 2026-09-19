import { afterAll, beforeAll, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ModuleRef } from '@nestjs/core';
import { CreateAgencyUseCase } from '@/server/lilka/agencies/domain/use-cases/create-agency.use-case';
import { CreateAgentUseCase } from '@/server/lilka/agents/domain/use-cases/create-agent.use-case';
import { createCognitivePreset } from '@/server/lilka/cognitive-runtime/domain/services/cognitive-policy';
import { TraceEventEntity } from '@/server/lilka/execution-traces/domain/entities/trace-event.entity';
import { ToolSetBuilderContract } from '@/server/lilka/messages/domain/contracts/tool-set-builder.contract';
import { MessageEntity } from '@/server/lilka/messages/domain/entities/message.entity';
import { MessagesModule } from '@/server/lilka/messages/messages.module';
import { ToolSetBuilderAdapter } from '@/server/lilka/messages/outbound/adapters/tool-set-builder.adapter';
import { CreateModelUseCase } from '@/server/lilka/models/domain/use-cases/create-model.use-case';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { StepEntity } from '@/server/lilka/steps/domain/entities/step.entity';
import { CreateStepUseCase } from '@/server/lilka/steps/domain/use-cases/create-step.use-case';
import { UpdateStepUseCase } from '@/server/lilka/steps/domain/use-cases/update-step.use-case';
import { TaskRepository } from '@/server/lilka/tasks/domain/repositories/task.repository';
import { ExecuteTaskUseCase } from '@/server/lilka/tasks/domain/use-cases/execute-task.use-case';
import { TasksModule } from '@/server/lilka/tasks/tasks.module';
import { ExecutionStrategy } from '@/server/shared/enums/cognitive-runtime/execution-strategy.enum';
import { TaskType } from '@/server/shared/enums/workflows/task-type.enum';
import { createPersistedRuntimeHarness } from '../../../fixtures/cognitive-runtime/persisted-runtime-harness';

// Deterministic inference transport, not a claim about a live model. The whole
// Agent runtime, SDK, send_task executor, transition validator and SQLite are real.
let harness: Awaited<ReturnType<typeof createPersistedRuntimeHarness>>;
let server: ReturnType<typeof Bun.serve>;
let workspace: string;
const targets = new Map<string, string[]>();
const calls: Array<{ model: string; target: string }> = [];
beforeAll(async () => {
  workspace = await mkdtemp(join(tmpdir(), 'lilka-cognitive-agency-'));
  server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    async fetch(request) {
      const body = (await request.json()) as { model: string; messages: Array<{ role: string }>; tools?: Array<{ function: { name: string } }> };
      const tool = body.tools?.some((item) => item.function.name === 'send_task');
      const target = tool && !body.messages.some((message) => message.role === 'tool') ? targets.get(body.model)?.shift() : undefined;
      if (target) calls.push({ model: body.model, target });
      const delta = target
        ? {
            tool_calls: [
              {
                index: 0,
                id: `handoff-${calls.length}`,
                type: 'function',
                function: {
                  name: 'send_task',
                  arguments: JSON.stringify({ instruction: `Validated ${body.model} handoff ${calls.length}`, targetStepId: target, label: 'concluído' }),
                },
              },
            ],
          }
        : { content: 'Agency step finished.' };
      const chunk = (value: unknown) => `data: ${JSON.stringify(value)}\n\n`;
      return new Response(
        chunk({ id: 'agency', model: body.model, choices: [{ index: 0, delta, finish_reason: null }] }) +
          chunk({
            id: 'agency',
            model: body.model,
            choices: [{ index: 0, delta: {}, finish_reason: target ? 'tool_calls' : 'stop' }],
            usage: { prompt_tokens: 8, completion_tokens: 4, total_tokens: 12 },
          }) +
          'data: [DONE]\n\n',
        { headers: { 'content-type': 'text/event-stream' } },
      );
    },
  });
  harness = await createPersistedRuntimeHarness({
    model: { name: 'agency-author', baseUrl: `${server.url.origin}/v1` },
    extraModules: [TasksModule],
    withProject: true,
  });
  // Restore the production builder for Agency capabilities; only inference is a fixture.
  const production = await harness.app.select(MessagesModule).get(ModuleRef, { strict: true }).create(ToolSetBuilderAdapter);
  harness.app.get(ToolSetBuilderContract).buildToolSet = production.buildToolSet.bind(production);
}, 30000);
afterAll(async () => {
  await harness?.close();
  await server?.stop(true);
  if (workspace) await rm(workspace, { recursive: true, force: true });
});

test('CRU-24 explicit policies preserve Agency steps, legal loopback, handoff and terminal completion with real tool execution', async () => {
  const reviewerModel = await harness.app
    .get(CreateModelUseCase)
    .execute({ name: 'agency-reviewer', providerId: harness.model.provider.id, supportsStreaming: true, supportsTools: true });
  const createAgent = async (name: string, model: typeof harness.model) => {
    const policy = createCognitivePreset(ExecutionStrategy.SYSTEM_2_ONLY, { generationEngines: [{ kind: 'model', id: model.id }] });
    return harness.app.get(CreateAgentUseCase).execute({
      name,
      modelId: model.id,
      systemPrompt: 'Perform the current Agency step using send_task.',
      cognitivePolicy: {
        ...policy,
        memory: { ...policy.memory, retrieval: false, writeMode: 'disabled' },
        knowledge: { ...policy.knowledge, retrieval: false },
      },
    });
  };
  const author = await createAgent('Policy Agency author', harness.model);
  const reviewer = await createAgent('Policy Agency reviewer', reviewerModel);
  const finalizerModel = await harness.app
    .get(CreateModelUseCase)
    .execute({ name: 'agency-finalizer', providerId: harness.model.provider.id, supportsStreaming: true, supportsTools: true });
  const finalizer = await createAgent('Policy Agency finalizer', finalizerModel);
  const agency = await harness.app.get(CreateAgencyUseCase).execute({ name: 'Cognitive policy Agency', description: 'Real runtime loopback validation' });
  const authorStep = await harness.app.get(CreateStepUseCase).execute({ agencyId: agency.id, name: 'Author', order: 0, agentId: author.id });
  const reviewStep = await harness.app.get(CreateStepUseCase).execute({ agencyId: agency.id, name: 'Review', order: 1, agentId: reviewer.id });
  const finalizerStep = await harness.app.get(CreateStepUseCase).execute({ agencyId: agency.id, name: 'Finalize', order: 2, agentId: finalizer.id });
  const terminal = await harness.db.getRepository(StepEntity).findOneByOrFail({ agencyId: agency.id, stepKind: 'final' as never });
  await harness.app.get(UpdateStepUseCase).execute({ id: authorStep.id, allowedNextStepIds: [reviewStep.id] });
  await harness.app.get(UpdateStepUseCase).execute({ id: reviewStep.id, allowedNextStepIds: [authorStep.id, finalizerStep.id] });
  await harness.app.get(UpdateStepUseCase).execute({ id: finalizerStep.id, allowedNextStepIds: [terminal.id] });
  targets.set(finalizerModel.name, [terminal.id]);
  targets.set(harness.model.name, [reviewStep.id, reviewStep.id]);
  targets.set(reviewerModel.name, [authorStep.id, finalizerStep.id]);
  const tasks = harness.app.get(TaskRepository);
  const project = await harness.db.getRepository(ProjectEntity).findOneByOrFail({});
  const task = await tasks.create({
    type: TaskType.AGENCY,
    projectId: project.id,
    agencyId: agency.id,
    input: 'Prepare and revise the requested report.',
    workspaceSelection: {
      version: 1,
      members: [{ repositoryPath: workspace, repositoryRelativePath: '.', worktreePath: workspace, branch: 'main', detached: false, managed: false }],
    },
  });
  if (!task) throw new Error('Task not persisted');
  await harness.app.get(ExecuteTaskUseCase).execute(task.id);
  const saved = await tasks.findById(task.id);
  if (saved?.status !== 'completed') throw new Error(JSON.stringify({ status: saved?.status, output: saved?.output, steps: saved?.stepExecutions, calls }));
  expect(saved?.status).toBe('completed');
  expect(calls.map((call) => call.target)).toEqual([reviewStep.id, authorStep.id, reviewStep.id, finalizerStep.id, terminal.id]);
  expect(saved?.stepExecutions?.filter((step) => step.stepId === authorStep.id && step.status === 'completed')).toHaveLength(2);
  expect(saved?.stepExecutions?.filter((step) => step.stepId === reviewStep.id && step.status === 'completed')).toHaveLength(2);
  const messages = await harness.db.getRepository(MessageEntity).find({ where: { taskId: task.id } });
  expect(messages.filter((message) => message.role === 'assistant' && message.lifecycleStatus === 'completed')).toHaveLength(5);
  expect(messages.some((message) => message.streamParts?.some((part) => part.type === 'tool-result' && part.toolName === 'send_task'))).toBe(true);
  const events = await harness.db.getRepository(TraceEventEntity).find({ where: { traceId: saved!.debugTraceId! } });
  expect(events.some((event) => event.type === 'cognitive.operation')).toBe(true);
  const journalCognitiveIds = new Set(events.filter((event) => event.type === 'cognitive.operation').map((event) => event.payload?.eventId));
  for (const message of messages.filter((message) => message.role === 'assistant' && message.lifecycleStatus === 'completed')) {
    const cognitive = message.streamParts?.filter((part) => part.type === 'cognitive-operation') ?? [];
    expect(cognitive.length).toBeGreaterThan(0);
    expect(cognitive.every((part) => journalCognitiveIds.has(part.eventId))).toBe(true);
  }
  expect(harness.stub.modelRequests).toHaveLength(0);
  expect(harness.stub.requests).toHaveLength(0);
}, 30000);
