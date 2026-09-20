import { afterAll, beforeAll, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ModuleRef } from '@nestjs/core';
import { CreateAgencyUseCase } from '@/server/lilka/agencies/domain/use-cases/create-agency.use-case';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { CreateAgentUseCase } from '@/server/lilka/agents/domain/use-cases/create-agent.use-case';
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

// Only inference is a deterministic HTTP fixture. Nest, SQLite, SDK, Agency
// traversal, send_task effects, lease recovery and the resumed executor are real.
let harness: Awaited<ReturnType<typeof createPersistedRuntimeHarness>>;
let server: ReturnType<typeof Bun.serve>;
let workspace: string;
let failReviewer = true;
const reviewerModelName = 'recovery-reviewer';
const handoffMarker = `recovery-evidence-${crypto.randomUUID()}`;
const targets = new Map<string, string>();
type InferenceRequest = { model: string; messages: Array<{ role: string }>; tools?: Array<{ function: { name: string } }> };
const requests: InferenceRequest[] = [];

function fixtureResponse(body: InferenceRequest, attempt: number): Response {
  const targetKey = attempt === 0 ? harness.model.name : reviewerModelName;
  const target =
    body.tools?.some((tool) => tool.function.name === 'send_task') && !body.messages.some((message) => message.role === 'tool')
      ? targets.get(targetKey)
      : undefined;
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
  workspace = await mkdtemp(join(tmpdir(), 'lilka-cognitive-recovery-'));
  server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    async fetch(request) {
      const body = (await request.json()) as InferenceRequest;
      const attempt = requests.length;
      requests.push(body);
      if (failReviewer && JSON.stringify(body.messages).includes(handoffMarker)) {
        return Response.json({ error: { message: 'fixture transport interruption' } }, { status: 500 });
      }
      return fixtureResponse(body, attempt);
    },
  });
  harness = await createPersistedRuntimeHarness({
    model: { name: 'recovery-author', baseUrl: `${server.url.origin}/v1` },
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

async function createAgencyTask() {
  const reviewerModel = await harness.app
    .get(CreateModelUseCase)
    .execute({ name: reviewerModelName, providerId: harness.model.provider.id, supportsStreaming: true, supportsTools: true });
  const author = await createAgent('Recovery author');
  const reviewer = await createAgent('Recovery reviewer');
  const agency = await harness.app
    .get(CreateAgencyUseCase)
    .execute({ name: 'Persisted cognitive recovery', description: 'Own policy survives stale lease recovery' });
  const authorStep = await harness.app.get(CreateStepUseCase).execute({ agencyId: agency.id, name: 'Author', order: 0, agentId: author.id });
  const reviewStep = await harness.app.get(CreateStepUseCase).execute({ agencyId: agency.id, name: 'Review', order: 1, agentId: reviewer.id });
  const terminal = await harness.db.getRepository(StepEntity).findOneByOrFail({ agencyId: agency.id, stepKind: 'final' as never });
  await harness.app.get(UpdateStepUseCase).execute({ id: authorStep.id, allowedNextStepIds: [reviewStep.id] });
  await harness.app.get(UpdateStepUseCase).execute({ id: reviewStep.id, allowedNextStepIds: [terminal.id] });
  targets.set(harness.model.name, reviewStep.id);
  targets.set(reviewerModelName, terminal.id);
  const project = await harness.db.getRepository(ProjectEntity).findOneByOrFail({});
  const task = await harness.app.get(TaskRepository).create({
    type: TaskType.AGENCY,
    projectId: project.id,
    agencyId: agency.id,
    input: 'Author and review the recovery evidence.',
    workspaceSelection: {
      version: 1,
      members: [{ repositoryPath: workspace, repositoryRelativePath: '.', worktreePath: workspace, branch: 'main', detached: false, managed: false }],
    },
  });
  if (!task) throw new Error('Agency task was not persisted');
  return { task, authorStep, reviewStep, reviewer, reviewerModel };
}

type Scenario = Awaited<ReturnType<typeof createAgencyTask>>;

async function executeUntilInterruption({ task, authorStep, reviewStep }: Scenario) {
  const tasks = harness.app.get(TaskRepository);
  await harness.app.get(ExecuteTaskUseCase).execute(task.id);
  const failed = await tasks.findById(task.id);
  expect(failed?.status).toBe(TaskStatus.FAILED);
  const completedAuthor = failed?.stepExecutions?.find((record) => record.stepId === authorStep.id);
  const interruptedReviewer = failed?.stepExecutions?.find((record) => record.stepId === reviewStep.id);
  expect(completedAuthor?.status).toBe('completed');
  expect(interruptedReviewer?.status).toBe('failed');
  expect(interruptedReviewer?.input).toContain(handoffMarker);
  const messagesBefore = await harness.db.getRepository(MessageEntity).find({ where: { taskId: task.id } });
  const authorMessage = messagesBefore.find((message) => message.role === 'assistant' && message.lifecycleStatus === 'completed');
  expect(authorMessage?.streamParts?.filter((part) => part.type === 'tool-result' && part.toolName === 'send_task')).toHaveLength(1);
  if (!completedAuthor || !interruptedReviewer || !authorMessage) throw new Error('Initial real execution did not reach the interruption boundary');

  return { completedAuthor, interruptedReviewer, authorMessage };
}

type Interruption = Awaited<ReturnType<typeof executeUntilInterruption>>;

async function restoreStaleCheckpoint({ task, authorStep, reviewStep }: Scenario, { completedAuthor, interruptedReviewer }: Interruption) {
  const tasks = harness.app.get(TaskRepository);
  // Simulate a process loss at the second step using durable state produced above.
  // The actual completed first record and tool result remain untouched; only the
  // failed second visit becomes an uncommitted running visit with an expired lease.
  await harness.db.getRepository(TaskEntity).update(task.id, {
    status: TaskStatus.RUNNING,
    stepId: reviewStep.id,
    terminalOutcome: null,
    executionRunnerId: 'expired-fixture-process',
    executionHeartbeatAt: new Date(0),
    stepExecutions: [completedAuthor, { ...interruptedReviewer, status: 'running', completedAt: undefined, output: undefined }],
  });
  await tasks.prepareForResume(task.id);
  const prepared = await tasks.findById(task.id);
  expect(prepared?.status).toBe(TaskStatus.PENDING);
  expect(prepared?.executionRunnerId).toBeNull();
  expect(prepared?.executionHeartbeatAt).toBeNull();
  expect(prepared?.stepExecutions?.find((record) => record.stepId === reviewStep.id)?.input).toBe(interruptedReviewer.input);
  expect(prepared?.stepExecutions?.find((record) => record.stepId === authorStep.id)).toEqual(completedAuthor);
  // Restore the expired lease so the public recovery service performs its own
  // atomic requeue and preparation before invoking the real executor.
  await harness.db
    .getRepository(TaskEntity)
    .update(task.id, { status: TaskStatus.RUNNING, executionRunnerId: 'expired-fixture-process', executionHeartbeatAt: new Date(0) });
  const stale = await tasks.findById(task.id);
  if (!stale) throw new Error('Stale checkpoint was not persisted');

  return stale;
}

function assertRecoveredExecution(
  { authorStep, reviewStep }: Scenario,
  { completedAuthor, interruptedReviewer }: Interruption,
  recovered: TaskEntity,
  recoveryRequestOffset: number,
) {
  expect(recovered.status).toBe(TaskStatus.COMPLETED);
  expect(recovered.stepExecutions?.filter((record) => record.stepId === authorStep.id)).toEqual([completedAuthor]);
  const resumedReview = recovered.stepExecutions?.find((record) => record.stepId === reviewStep.id);
  expect(resumedReview?.status).toBe('completed');
  expect(resumedReview?.attempt).toBe(interruptedReviewer.attempt);
  expect(recovered.stepExecutions?.some((record) => record.status === 'running')).toBe(false);
  expect(recovered.completedStepIds?.filter((id) => id === authorStep.id)).toEqual([authorStep.id]);
  expect(resumedReview?.input).toBe(interruptedReviewer.input);
  const resumedRequests = requests.slice(recoveryRequestOffset);
  expect(resumedRequests.length).toBeGreaterThan(0);
  expect(new Set(resumedRequests.map((request) => request.model))).toEqual(new Set([harness.model.name]));
  expect(JSON.stringify(resumedRequests[0].messages)).toContain(handoffMarker);
}

async function assertRecoveredPolicy({ reviewer }: Scenario) {
  const savedReviewer = await harness.db.getRepository(AgentEntity).findOneOrFail({ where: { id: reviewer.id }, relations: ['model'] });
  expect(savedReviewer.model?.id).toBe(harness.model.id);
  expect(savedReviewer.cognitivePolicy).toBeNull();
}

async function assertRecoveryAudit({ task, reviewer }: Scenario, { authorMessage }: Interruption, recovered: TaskEntity) {
  const messages = await harness.db.getRepository(MessageEntity).find({ where: { taskId: task.id } });
  expect(messages.find((message) => message.id === authorMessage.id)?.streamParts).toEqual(authorMessage.streamParts);
  expect(messages.filter((message) => message.role === 'assistant' && message.lifecycleStatus === 'completed')).toHaveLength(2);
  const resumedMessage = messages.find((message) => message.role === 'assistant' && message.lifecycleStatus === 'completed' && message.id !== authorMessage.id);
  expect(resumedMessage?.streamParts?.some((part) => part.type === 'tool-result' && part.toolName === 'send_task')).toBe(true);
  const cognitive = resumedMessage?.streamParts?.filter((part) => part.type === 'cognitive-operation') ?? [];
  expect(cognitive.length).toBeGreaterThan(0);
  expect(cognitive.every((part) => part.payload.agentId === reviewer.id && part.payload.source === 'explicit')).toBe(true);
  const loopEvents = cognitive.filter((part) => part.payload.operation === 'loop');
  expect(loopEvents.map((part) => part.payload.outcome)).toEqual(['requested', 'completed']);
  expect(loopEvents.every((part) => part.payload.engine?.id === harness.model.id && part.payload.engineName === harness.model.name)).toBe(true);
  const journal = await harness.db.getRepository(TraceEventEntity).find({ where: { traceId: recovered.debugTraceId! } });
  const journalIds = new Set(journal.filter((event) => event.type === 'cognitive.operation').map((event) => event.payload?.eventId));
  expect(cognitive.every((part) => journalIds.has(part.eventId))).toBe(true);
}

test('CRU-22/24/26 stale recovery executes the incomplete Agency step with its own policy and never replays completed effects', async () => {
  const scenario = await createAgencyTask();
  const interruption = await executeUntilInterruption(scenario);
  const stale = await restoreStaleCheckpoint(scenario, interruption);
  const recoveryRequestOffset = requests.length;
  failReviewer = false;
  expect(await harness.app.get(TaskExecutionRecoveryService).recoverTask(stale)).toBe(true);
  const recovered = await awaitRecovery(scenario.task.id);
  assertRecoveredExecution(scenario, interruption, recovered, recoveryRequestOffset);
  await assertRecoveredPolicy(scenario);
  await assertRecoveryAudit(scenario, interruption, recovered);
  expect(harness.stub.modelRequests).toHaveLength(0);
  expect(harness.stub.requests).toHaveLength(0);
}, 30000);
