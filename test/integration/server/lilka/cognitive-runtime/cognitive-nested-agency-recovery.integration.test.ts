import { afterAll, beforeAll, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ModuleRef } from '@nestjs/core';
import { CreateAgencyUseCase } from '@/server/lilka/agencies/domain/use-cases/create-agency.use-case';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { CreateAgentUseCase } from '@/server/lilka/agents/domain/use-cases/create-agent.use-case';
import { ToolSetBuilderContract } from '@/server/lilka/messages/domain/contracts/tool-set-builder.contract';
import { MessageEntity } from '@/server/lilka/messages/domain/entities/message.entity';
import { MessagesModule } from '@/server/lilka/messages/messages.module';
import { ToolSetBuilderAdapter } from '@/server/lilka/messages/outbound/adapters/tool-set-builder.adapter';
import { CreateModelUseCase } from '@/server/lilka/models/domain/use-cases/create-model.use-case';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { StepEntity } from '@/server/lilka/steps/domain/entities/step.entity';
import { CreateStepUseCase } from '@/server/lilka/steps/domain/use-cases/create-step.use-case';
import { UpdateStepUseCase } from '@/server/lilka/steps/domain/use-cases/update-step.use-case';
import { SystemBehaviorService } from '@/server/lilka/system-behaviors/application/services/system-behavior.service';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { TaskRepository } from '@/server/lilka/tasks/domain/repositories/task.repository';
import { TaskExecutionRecoveryService } from '@/server/lilka/tasks/domain/services/task-execution-recovery.service';
import { ExecuteTaskUseCase } from '@/server/lilka/tasks/domain/use-cases/execute-task.use-case';
import { TasksModule } from '@/server/lilka/tasks/tasks.module';
import { ExecutionStrategy } from '@/server/shared/enums/cognitive-runtime/execution-strategy.enum';
import { TaskStatus } from '@/server/shared/enums/workflows/task-status.enum';
import { TaskType } from '@/server/shared/enums/workflows/task-type.enum';
import { createPersistedRuntimeHarness } from '../../../../fixtures/cognitive-runtime/persisted-runtime-harness';
import { configureProjectRuntimeStrategy } from '../../../../fixtures/cognitive-runtime/project-runtime-behaviors';

// Inference is a deterministic HTTP fixture. Nest, SQLite, nested sub-agency
// traversal, lease recovery and the resumed executor are real production paths.
let harness: Awaited<ReturnType<typeof createPersistedRuntimeHarness>>;
let server: ReturnType<typeof Bun.serve>;
let workspace: string;
let failInnerReview = true;
const handoffMarker = `nested-recovery-${crypto.randomUUID()}`;
const sendTaskTargets: string[] = [];
let sendTaskOrdinal = 0;
type InferenceRequest = { model: string; messages: Array<{ role: string }>; tools?: Array<{ function: { name: string } }> };
const requests: InferenceRequest[] = [];

function fixtureResponse(body: InferenceRequest): Response {
  const wantsSendTask = body.tools?.some((tool) => tool.function.name === 'send_task') && !body.messages.some((message) => message.role === 'tool');
  const target = wantsSendTask ? sendTaskTargets[sendTaskOrdinal++] : undefined;
  const delta = target
    ? {
        tool_calls: [
          {
            index: 0,
            id: `handoff-${requests.length}`,
            type: 'function',
            function: { name: 'send_task', arguments: JSON.stringify({ instruction: handoffMarker, targetStepId: target, label: 'concluído' }) },
          },
        ],
      }
    : { content: handoffMarker };
  const chunk = (value: unknown) => `data: ${JSON.stringify(value)}\n\n`;
  return new Response(
    chunk({ id: 'recovery', model: body.model, choices: [{ index: 0, delta, finish_reason: null }] }) +
      chunk({
        id: 'recovery',
        model: body.model,
        choices: [{ index: 0, delta: {}, finish_reason: target ? 'tool_calls' : 'stop' }],
        usage: { prompt_tokens: 8, completion_tokens: 4, total_tokens: 12 },
      }) +
      'data: [DONE]\n\n',
    { headers: { 'content-type': 'text/event-stream' } },
  );
}

beforeAll(async () => {
  workspace = await mkdtemp(join(tmpdir(), 'lilka-cognitive-nested-recovery-'));
  server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    async fetch(request) {
      const body = (await request.json()) as InferenceRequest;
      requests.push(body);
      const wantsSendTask = body.tools?.some((tool) => tool.function.name === 'send_task') && !body.messages.some((message) => message.role === 'tool');
      if (failInnerReview && wantsSendTask && sendTaskOrdinal === 2) {
        return Response.json({ error: { message: 'fixture transport interruption' } }, { status: 500 });
      }
      return fixtureResponse(body);
    },
  });
  harness = await createPersistedRuntimeHarness({
    model: { name: 'nested-root-author', baseUrl: `${server.url.origin}/v1` },
    extraModules: [TasksModule],
    withProject: true,
  });
  const project = await harness.db.getRepository(ProjectEntity).findOneByOrFail({});
  await configureProjectRuntimeStrategy(harness.app.get(SystemBehaviorService), project.id, ExecutionStrategy.SYSTEM_2_ONLY, {
    modelId: harness.model.id,
    decisionId: harness.decision.id,
  });
  const production = await harness.app.select(MessagesModule).get(ModuleRef, { strict: true }).create(ToolSetBuilderAdapter);
  harness.app.get(ToolSetBuilderContract).buildToolSet = production.buildToolSet.bind(production);
}, 30000);

afterAll(async () => {
  await harness?.close();
  await server?.stop(true);
  if (workspace) await rm(workspace, { recursive: true, force: true });
});

async function createAgent(name: string) {
  const project = await harness.db.getRepository(ProjectEntity).findOneByOrFail({});
  return harness.app.get(CreateAgentUseCase).execute({
    name,
    scopeType: 'project' as never,
    scopeProjectId: project.id,
    modelId: harness.model.id,
    systemPrompt: 'Complete this Agency step using send_task.',
  });
}

async function awaitRecovery(taskId: string) {
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    const task = await harness.app.get(TaskRepository).findById(taskId);
    if (task?.status === TaskStatus.COMPLETED || task?.status === TaskStatus.FAILED) return task;
    await Bun.sleep(10);
  }
  throw new Error('Production recovery did not finish within 15 seconds');
}

async function createNestedAgencyTask() {
  const _innerWorkerModel = await harness.app
    .get(CreateModelUseCase)
    .execute({ name: 'nested-inner-worker', providerId: harness.model.provider.id, supportsStreaming: true, supportsTools: true });
  const innerReviewerModel = await harness.app
    .get(CreateModelUseCase)
    .execute({ name: 'nested-inner-reviewer', providerId: harness.model.provider.id, supportsStreaming: true, supportsTools: true });

  const innerWorker = await createAgent('Nested inner worker');
  const innerReviewer = await createAgent('Nested inner reviewer');

  const subAgency = await harness.app.get(CreateAgencyUseCase).execute({ name: 'Nested recovery sub-agency', description: 'Inner continuation' });
  const innerWorkerStep = await harness.app.get(CreateStepUseCase).execute({ agencyId: subAgency.id, name: 'Inner worker', order: 0, agentId: innerWorker.id });
  const innerReviewStep = await harness.app
    .get(CreateStepUseCase)
    .execute({ agencyId: subAgency.id, name: 'Inner review', order: 1, agentId: innerReviewer.id });
  const subTerminal = await harness.db.getRepository(StepEntity).findOneByOrFail({ agencyId: subAgency.id, stepKind: 'final' as never });
  await harness.app.get(UpdateStepUseCase).execute({ id: innerWorkerStep.id, allowedNextStepIds: [innerReviewStep.id] });
  await harness.app.get(UpdateStepUseCase).execute({ id: innerReviewStep.id, allowedNextStepIds: [subTerminal.id] });
  sendTaskTargets.length = 0;
  sendTaskOrdinal = 0;

  const rootAuthor = await createAgent('Nested root author');
  const rootAgency = await harness.app.get(CreateAgencyUseCase).execute({ name: 'Nested recovery root', description: 'Root with sub-agency' });
  const rootAuthorStep = await harness.app.get(CreateStepUseCase).execute({ agencyId: rootAgency.id, name: 'Root author', order: 0, agentId: rootAuthor.id });
  const nestedStep = await harness.app.get(CreateStepUseCase).execute({ agencyId: rootAgency.id, name: 'Nested branch', order: 1, subAgencyId: subAgency.id });
  const rootTerminal = await harness.db.getRepository(StepEntity).findOneByOrFail({ agencyId: rootAgency.id, stepKind: 'final' as never });
  await harness.app.get(UpdateStepUseCase).execute({ id: rootAuthorStep.id, allowedNextStepIds: [nestedStep.id] });
  await harness.app.get(UpdateStepUseCase).execute({ id: nestedStep.id, allowedNextStepIds: [rootTerminal.id] });
  sendTaskTargets.push(nestedStep.id, innerReviewStep.id, subTerminal.id);

  const project = await harness.db.getRepository(ProjectEntity).findOneByOrFail({});
  const task = await harness.app.get(TaskRepository).create({
    type: TaskType.AGENCY,
    projectId: project.id,
    agencyId: rootAgency.id,
    input: 'Author then continue inside the nested agency.',
    workspaceSelection: {
      version: 1,
      members: [{ repositoryPath: workspace, repositoryRelativePath: '.', worktreePath: workspace, branch: 'main', detached: false, managed: false }],
    },
  });
  if (!task) throw new Error('Nested agency task was not persisted');
  return {
    task,
    rootAuthorStep,
    nestedStep,
    innerWorkerStep,
    innerReviewStep,
    innerReviewer,
    innerReviewerModel,
  };
}

type Scenario = Awaited<ReturnType<typeof createNestedAgencyTask>>;

async function executeUntilInnerInterruption(scenario: Scenario) {
  const tasks = harness.app.get(TaskRepository);
  await harness.app.get(ExecuteTaskUseCase).execute(scenario.task.id);
  const failed = await tasks.findById(scenario.task.id);
  expect(failed?.status).toBe(TaskStatus.FAILED);

  const completedRootAuthor = failed?.stepExecutions?.find((record) => record.stepId === scenario.rootAuthorStep.id);
  const completedInnerWorker = failed?.stepExecutions?.find((record) => record.stepId === scenario.innerWorkerStep.id);
  const interruptedInnerReview = failed?.stepExecutions?.find((record) => record.stepId === scenario.innerReviewStep.id);
  expect(completedRootAuthor?.status).toBe('completed');
  expect(completedInnerWorker?.status).toBe('completed');
  expect(interruptedInnerReview?.status).toBe('failed');
  expect(interruptedInnerReview?.input).toContain(handoffMarker);
  if (!completedRootAuthor || !completedInnerWorker || !interruptedInnerReview) {
    throw new Error('Nested execution did not reach the inner review interruption boundary');
  }

  const messagesBefore = await harness.db.getRepository(MessageEntity).find({ where: { taskId: scenario.task.id } });
  const rootAuthorMessage = messagesBefore
    .filter((message) => message.role === 'assistant' && message.lifecycleStatus === 'completed')
    .sort((left, right) => String(left.createdAt).localeCompare(String(right.createdAt)))[0];
  expect(rootAuthorMessage?.streamParts?.some((part) => part.type === 'tool-result' && part.toolName === 'send_task')).toBe(true);

  return { completedRootAuthor, completedInnerWorker, interruptedInnerReview, rootAuthorMessage };
}

type Interruption = Awaited<ReturnType<typeof executeUntilInnerInterruption>>;

async function restoreStaleNestedCheckpoint(scenario: Scenario, interruption: Interruption) {
  const tasks = harness.app.get(TaskRepository);
  const wrapperRunning = {
    stepId: scenario.nestedStep.id,
    stepName: 'Nested branch',
    input: interruption.completedRootAuthor.output ?? handoffMarker,
    status: 'running' as const,
    startedAt: new Date().toISOString(),
  };
  await harness.db.getRepository(TaskEntity).update(scenario.task.id, {
    status: TaskStatus.RUNNING,
    stepId: scenario.innerReviewStep.id,
    terminalOutcome: null,
    executionRunnerId: 'expired-nested-process',
    executionHeartbeatAt: new Date(0),
    stepExecutions: [
      interruption.completedRootAuthor,
      wrapperRunning,
      interruption.completedInnerWorker,
      { ...interruption.interruptedInnerReview, status: 'running', completedAt: undefined, output: undefined },
    ],
  });
  await tasks.prepareForResume(scenario.task.id);
  await harness.db.getRepository(TaskEntity).update(scenario.task.id, {
    status: TaskStatus.RUNNING,
    executionRunnerId: 'expired-nested-process',
    executionHeartbeatAt: new Date(0),
  });
  const stale = await tasks.findById(scenario.task.id);
  if (!stale) throw new Error('Stale nested checkpoint was not persisted');
  return stale;
}

test('CRU-24 nested Agency recovery resumes the unfinished inner step without replaying completed root work', async () => {
  const scenario = await createNestedAgencyTask();
  const interruption = await executeUntilInnerInterruption(scenario);
  const recoveryRequestOffset = requests.length;
  const stale = await restoreStaleNestedCheckpoint(scenario, interruption);
  failInnerReview = false;
  expect(await harness.app.get(TaskExecutionRecoveryService).recoverTask(stale)).toBe(true);
  const recovered = await awaitRecovery(scenario.task.id);
  if (!recovered) throw new Error('Recovered nested task missing');

  expect(recovered.status).toBe(TaskStatus.COMPLETED);
  expect(recovered.stepExecutions?.some((record) => record.status === 'running')).toBe(false);
  expect(recovered.stepExecutions?.filter((record) => record.stepId === scenario.rootAuthorStep.id)).toEqual([interruption.completedRootAuthor]);
  expect(recovered.stepExecutions?.filter((record) => record.stepId === scenario.innerWorkerStep.id)).toEqual([interruption.completedInnerWorker]);

  const resumedInnerReview = recovered.stepExecutions?.find((record) => record.stepId === scenario.innerReviewStep.id);
  expect(resumedInnerReview?.status).toBe('completed');
  expect(resumedInnerReview?.input).toBe(interruption.interruptedInnerReview.input);

  const resumedRequests = requests.slice(recoveryRequestOffset);
  expect(resumedRequests.length).toBeGreaterThan(0);
  expect(new Set(resumedRequests.map((request) => request.model))).toEqual(new Set([harness.model.name]));
  expect(JSON.stringify(resumedRequests[0].messages)).toContain(handoffMarker);

  const messages = await harness.db.getRepository(MessageEntity).find({ where: { taskId: scenario.task.id } });
  expect(messages.filter((message) => message.role === 'assistant' && message.lifecycleStatus === 'completed')).toHaveLength(3);
  expect(messages.find((message) => message.id === interruption.rootAuthorMessage?.id)?.streamParts).toEqual(interruption.rootAuthorMessage?.streamParts);

  const savedReviewer = await harness.db.getRepository(AgentEntity).findOneOrFail({ where: { id: scenario.innerReviewer.id }, relations: ['model'] });
  expect(savedReviewer.cognitivePolicy).toBeNull();
  expect(savedReviewer.model?.id).toBe(harness.model.id);
}, 30000);
