import type { INestApplicationContext } from '@nestjs/common';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { CreateConversationUseCase } from '@/server/lilka/conversations/domain/use-cases/create-conversation.use-case';
import { ConversationGenerationRunService } from '@/server/lilka/messages/domain/services/conversation-generation-run.service';
import type { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import type { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { TaskRepository } from '@/server/lilka/tasks/domain/repositories/task.repository';
import { TaskAbortRegistryService } from '@/server/lilka/tasks/domain/services/task-abort-registry.service';
import { TaskLiveEventService } from '@/server/lilka/tasks/domain/services/task-live-event.service';
import { CancelTaskUseCase } from '@/server/lilka/tasks/domain/use-cases/cancel-task.use-case';
import { CreateTaskUseCase } from '@/server/lilka/tasks/domain/use-cases/create-task.use-case';
import { ExecuteTaskUseCase } from '@/server/lilka/tasks/domain/use-cases/execute-task.use-case';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import { ConversationSurface } from '@/server/shared/enums/conversations/conversation-surface.enum';
import { TaskStatus } from '@/server/shared/enums/workflows/task-status.enum';
import { TaskType } from '@/server/shared/enums/workflows/task-type.enum';
import type { ConversationGenerationTransportChunk } from '@/server/shared/types/message-generation.type';
import type { UUID } from '@/server/shared/types/uuid';
import type { ResolvedCliProviderModel } from '../../services/cli-provider-bootstrap.service';
import { CLI_EXIT_CODES, type CliCommandContext, type CliExitCode, type CliRunFormatter, type CliRunOptions, type CliRunStatus } from '../../types';
import { formatRunError, resolveConversationTraceId, resolveTaskTraceId } from './trace';
import {
  attachMountedSkillsToAgent,
  attachMountedSkillsToLineAgents,
  bindModelToLineAgentsIfNeeded,
  ensureAgentHasModelConfigured,
  type MountedSkillDir,
  resolveRunTargetAgent,
  resolveRunTargetLine,
} from './workspace';

const POST_ABORT_GRACE_MS = 2_000;
const CANCEL_SETTLE_TIMEOUT_MS = 10_000;
const CHILD_LINE_SETTLE_GRACE_MS = 15_000;

export interface RunExecutionResult {
  kind: 'chat' | 'line';
  status: CliRunStatus;
  exitCode: CliExitCode;
  agentId: string | null;
  conversationId: string | null;
  taskId: string | null;
  traceId: string | null;
  finalText: string;
  runError: string | null;
}

interface CancellationFlags {
  timedOut: boolean;
  cancelled: boolean;
}

interface StatusOutcome {
  status: CliRunStatus;
  exitCode: CliExitCode;
  runError: string | null;
}

function scheduleUnrefTimer(callback: () => void, ms: number): ReturnType<typeof setTimeout> {
  const timer = setTimeout(callback, ms);
  if (typeof timer.unref === 'function') timer.unref();
  return timer;
}

function clearOptionalTimer(handle: ReturnType<typeof setTimeout> | undefined): void {
  if (handle) clearTimeout(handle);
}

function raceWithTimeout<T>(promise: Promise<T>, ms: number): Promise<void> {
  return Promise.race([
    promise.then(
      () => undefined,
      () => undefined,
    ),
    new Promise<void>((resolveTimer) => {
      scheduleUnrefTimer(resolveTimer, ms);
    }),
  ]);
}

function buildTimeoutOutcome(runError: string | null, timeoutMs?: number): StatusOutcome {
  return { status: 'timeout', exitCode: CLI_EXIT_CODES.timeout, runError: runError || `Execution timed out after ${timeoutMs}ms` };
}

function buildCancelledOutcome(runError: string | null): StatusOutcome {
  return { status: 'cancelled', exitCode: CLI_EXIT_CODES.interrupted, runError: runError || 'Execution interrupted' };
}

function resolveInterruptedOutcome(flags: CancellationFlags, runError: string | null, timeoutMs?: number): StatusOutcome | null {
  if (flags.timedOut) return buildTimeoutOutcome(runError, timeoutMs);
  if (flags.cancelled) return buildCancelledOutcome(runError);
  return null;
}

function isLineTaskCompleted(finalTask: TaskEntity | null, runError: string | null): boolean {
  if (!finalTask || runError) return false;
  return finalTask.status === TaskStatus.COMPLETED;
}

function resolveFinalLineStatus(finalTask: TaskEntity | null, flags: CancellationFlags, runError: string | null, timeoutMs?: number): StatusOutcome {
  const interrupted = resolveInterruptedOutcome(flags, runError, timeoutMs);
  if (interrupted) return interrupted;
  if (isLineTaskCompleted(finalTask, runError)) {
    return { status: 'completed', exitCode: CLI_EXIT_CODES.completed, runError: null };
  }
  return buildFailedLineOutcome(finalTask, runError);
}

function buildFailedLineOutcome(finalTask: TaskEntity | null, runError: string | null): StatusOutcome {
  const fallbackMessage = finalTask ? (finalTask.output ?? `Line execution ended with status ${finalTask.status}`) : 'Line execution ended with status unknown';
  return { status: 'failed', exitCode: CLI_EXIT_CODES.executionError, runError: runError ?? fallbackMessage };
}

async function consumeTaskEvents(liveEvents: TaskLiveEventService, taskId: string, signal: AbortSignal, formatter: CliRunFormatter): Promise<void> {
  try {
    for await (const event of liveEvents.subscribe(taskId, signal)) {
      formatter.onTaskEvent(event);
    }
  } catch {
    // Subscription aborted cleanly when execution completes or cancels.
  }
}

async function awaitTaskWithGraceTimeout(executionPromise: Promise<unknown>, timeoutMs?: number): Promise<void> {
  if (!timeoutMs) {
    await executionPromise;
    return;
  }
  await Promise.race([
    executionPromise,
    new Promise<void>((resolveTimeout) => {
      scheduleUnrefTimer(resolveTimeout, timeoutMs + POST_ABORT_GRACE_MS);
    }),
  ]);
}

interface LineCancellationState {
  flags: CancellationFlags;
  cancelPromise?: Promise<unknown>;
}

function cancelLineTask(
  abortRegistry: TaskAbortRegistryService,
  cancelTask: CancelTaskUseCase,
  taskId: string,
  state: LineCancellationState,
  reason: 'timeout' | 'cancelled',
): void {
  if (reason === 'timeout') state.flags.timedOut = true;
  else state.flags.cancelled = true;
  abortRegistry.abort(taskId);
  const summary = reason === 'timeout' ? 'CLI execution timed out' : 'CLI execution interrupted';
  state.cancelPromise ??= cancelTask.execute(taskId, { actorType: 'system', summary, reason }).catch(() => undefined);
}

async function runLineTaskExecution(
  app: INestApplicationContext,
  taskId: string,
  options: CliRunOptions,
  context: CliCommandContext,
  formatter: CliRunFormatter,
): Promise<{ flags: CancellationFlags; runError: string | null }> {
  const executeTask = app.get(ExecuteTaskUseCase, { strict: false });
  const cancelTask = app.get(CancelTaskUseCase, { strict: false });
  const liveEvents = app.get(TaskLiveEventService, { strict: false });
  const abortRegistry = app.get(TaskAbortRegistryService, { strict: false });

  const subController = new AbortController();
  const consumerPromise = consumeTaskEvents(liveEvents, taskId, subController.signal, formatter);
  const state: LineCancellationState = { flags: { timedOut: false, cancelled: false } };

  const onExternalAbort = () => cancelLineTask(abortRegistry, cancelTask, taskId, state, 'cancelled');
  context.signal.addEventListener('abort', onExternalAbort, { once: true });
  const timeoutHandle = options.timeoutMs
    ? scheduleUnrefTimer(() => cancelLineTask(abortRegistry, cancelTask, taskId, state, 'timeout'), options.timeoutMs)
    : undefined;

  let runError: string | null = null;
  try {
    await awaitTaskWithGraceTimeout(executeTask.execute(taskId), options.timeoutMs);
  } catch (error) {
    runError = formatRunError(error);
  } finally {
    clearOptionalTimer(timeoutHandle);
    context.signal.removeEventListener('abort', onExternalAbort);
    subController.abort();
    await raceWithTimeout(consumerPromise, 500);
    if (state.cancelPromise) {
      await raceWithTimeout(state.cancelPromise, CANCEL_SETTLE_TIMEOUT_MS);
    }
  }
  return { flags: state.flags, runError };
}

function shouldForceLineModelOverride(options: CliRunOptions): boolean {
  return [options.model, options.provider, options.baseUrl].some(Boolean);
}

async function createLineTaskOrThrow(
  app: INestApplicationContext,
  agencyId: UUID,
  agencyName: string,
  projectId: string,
  prompt: string,
  cwd: string,
): Promise<TaskEntity> {
  const createTask = app.get(CreateTaskUseCase, { strict: false });
  const created = await createTask.execute({
    type: TaskType.AGENCY,
    agencyId,
    projectId,
    input: prompt,
    autoStart: false,
    executionVenue: 'local',
    context: { currentPath: cwd },
  });
  if (!created.task) {
    throw new Error(`Failed to create task for line "${agencyName}"`);
  }
  return created.task;
}

async function bindLineModelIfProvided(
  app: INestApplicationContext,
  agency: Awaited<ReturnType<typeof resolveRunTargetLine>>,
  providerResult: ResolvedCliProviderModel | null,
  options: CliRunOptions,
): Promise<void> {
  if (!providerResult || !providerResult.model) return;
  await bindModelToLineAgentsIfNeeded(app, agency, providerResult.model, shouldForceLineModelOverride(options));
}

function readTaskOutputText(finalTask: TaskEntity | null): string {
  return finalTask ? (finalTask.output ?? '') : '';
}

function readTaskDebugTraceId(finalTask: TaskEntity | null): string | null {
  return finalTask ? (finalTask.debugTraceId ?? null) : null;
}

export async function executeLineRun(
  app: INestApplicationContext,
  project: ProjectEntity,
  providerResult: ResolvedCliProviderModel | null,
  mountedSkills: MountedSkillDir[],
  prompt: string,
  canonicalCwd: string,
  startedAt: string,
  options: CliRunOptions,
  context: CliCommandContext,
  formatter: CliRunFormatter,
): Promise<RunExecutionResult> {
  const agency = await resolveRunTargetLine(app, project.id, options.line as string);
  await bindLineModelIfProvided(app, agency, providerResult, options);
  if (mountedSkills.length > 0) {
    await attachMountedSkillsToLineAgents(app, agency, mountedSkills, project.id);
  }

  const task = await createLineTaskOrThrow(app, agency.id, agency.name, project.id, prompt, canonicalCwd);
  formatter.onStart({ kind: 'line', projectId: project.id, agentId: null, conversationId: null, taskId: task.id, startedAt });

  const { flags, runError } = await runLineTaskExecution(app, task.id, options, context, formatter);
  const taskRepo = app.get(TaskRepository, { strict: false });
  const finalTask = await taskRepo.findById(task.id);
  const traceId = await resolveTaskTraceId(app, task.id, readTaskDebugTraceId(finalTask));
  const outcome = resolveFinalLineStatus(finalTask, flags, runError, options.timeoutMs);

  return {
    kind: 'line',
    ...outcome,
    agentId: null,
    conversationId: null,
    taskId: task.id,
    traceId,
    finalText: readTaskOutputText(finalTask),
  };
}

function buildConversationTitle(prompt: string): string {
  return prompt.replace(/\s+/g, ' ').trim().slice(0, 120) || 'CLI Run';
}

async function createRunConversation(app: INestApplicationContext, agent: AgentEntity, project: ProjectEntity, prompt: string): Promise<UUID> {
  const createConversation = app.get(CreateConversationUseCase, { strict: false });
  const conversation = await createConversation.execute({
    title: buildConversationTitle(prompt),
    kind: ConversationKind.AGENT,
    surface: ConversationSurface.CHAT,
    targetId: agent.id,
    targetName: agent.name,
    projectId: project.id as UUID,
  });
  return conversation.id;
}

interface ChatChunkAccumulator {
  finalText: string;
  runError: string | null;
}

function extractChatChunkError(chunk: ConversationGenerationTransportChunk): string | null {
  if (chunk.type === 'error') return formatRunError(chunk.error);
  if (chunk.type === 'generation-interrupted') return chunk.message;
  return null;
}

function applyChatChunk(chunk: ConversationGenerationTransportChunk, acc: ChatChunkAccumulator, formatter: CliRunFormatter): void {
  if (chunk.type === 'text-delta' && typeof chunk.text === 'string') {
    acc.finalText += chunk.text;
  } else {
    const chunkError = extractChatChunkError(chunk);
    if (chunkError !== null) acc.runError = chunkError;
  }
  formatter.onChatChunk(chunk);
}

function isNotInterrupted(flags: CancellationFlags): boolean {
  return !flags.timedOut && !flags.cancelled;
}

async function consumeChatChunks(
  runService: ConversationGenerationRunService,
  runId: UUID,
  subSignal: AbortSignal,
  flags: CancellationFlags,
  acc: ChatChunkAccumulator,
  formatter: CliRunFormatter,
): Promise<void> {
  try {
    for await (const chunk of runService.subscribe(runId, subSignal, { fromEventIndex: 0 })) {
      applyChatChunk(chunk, acc, formatter);
    }
  } catch (error) {
    if (isNotInterrupted(flags)) {
      acc.runError = formatRunError(error);
    }
  }
}

interface ChatCancellationState {
  flags: CancellationFlags;
  graceHandle?: ReturnType<typeof setTimeout>;
  cancelPromise?: Promise<unknown>;
}

function cancelChatRun(
  runService: ConversationGenerationRunService,
  started: { runId: UUID; conversationId: UUID },
  subController: AbortController,
  state: ChatCancellationState,
  reason: 'timeout' | 'cancelled',
): void {
  if (reason === 'timeout') state.flags.timedOut = true;
  else state.flags.cancelled = true;
  state.cancelPromise ??= runService.cancel({ runId: started.runId, conversationId: started.conversationId }).catch(() => undefined);
  state.graceHandle = scheduleUnrefTimer(() => subController.abort(), POST_ABORT_GRACE_MS);
}

async function querySettledChatSnapshot(runService: ConversationGenerationRunService, runId: UUID) {
  return Promise.race([
    runService.queryRunById(runId).catch(() => null),
    new Promise<null>((resolveWait) => {
      scheduleUnrefTimer(() => resolveWait(null), POST_ABORT_GRACE_MS);
    }),
  ]);
}

function pickFirstErrorMessage(runError: string | null, snapshotError: string | null | undefined): string {
  return runError || snapshotError || 'Conversation generation failed';
}

function isChatFailure(snapshotStatus: string | undefined, runError: string | null): boolean {
  return snapshotStatus === 'error' || Boolean(runError);
}

function resolveChatSnapshotStatus(snapshotStatus: string | undefined, snapshotError: string | null | undefined, runError: string | null): StatusOutcome {
  if (isChatFailure(snapshotStatus, runError)) {
    return { status: 'failed', exitCode: CLI_EXIT_CODES.executionError, runError: pickFirstErrorMessage(runError, snapshotError) };
  }
  if (snapshotStatus === 'cancelled') {
    return { status: 'cancelled', exitCode: CLI_EXIT_CODES.interrupted, runError: 'Conversation generation cancelled' };
  }
  return { status: 'completed', exitCode: CLI_EXIT_CODES.completed, runError: null };
}

function resolveFinalChatStatus(
  settledSnapshot: { status?: string; error?: string | null } | null,
  flags: CancellationFlags,
  runError: string | null,
  timeoutMs?: number,
): StatusOutcome {
  const interrupted = resolveInterruptedOutcome(flags, runError, timeoutMs);
  if (interrupted) return interrupted;
  const snapshotStatus = settledSnapshot ? settledSnapshot.status : undefined;
  const snapshotError = settledSnapshot ? settledSnapshot.error : null;
  return resolveChatSnapshotStatus(snapshotStatus, snapshotError, runError);
}

async function streamChatRunLifecycle(
  runService: ConversationGenerationRunService,
  started: { runId: UUID; conversationId: UUID },
  options: CliRunOptions,
  context: CliCommandContext,
  formatter: CliRunFormatter,
): Promise<{ acc: ChatChunkAccumulator; flags: CancellationFlags }> {
  const subController = new AbortController();
  const state: ChatCancellationState = { flags: { timedOut: false, cancelled: false } };
  const acc: ChatChunkAccumulator = { finalText: '', runError: null };

  const onExternalAbort = () => cancelChatRun(runService, started, subController, state, 'cancelled');
  context.signal.addEventListener('abort', onExternalAbort, { once: true });
  const timeoutHandle = options.timeoutMs
    ? scheduleUnrefTimer(() => cancelChatRun(runService, started, subController, state, 'timeout'), options.timeoutMs)
    : undefined;

  try {
    await consumeChatChunks(runService, started.runId, subController.signal, state.flags, acc, formatter);
  } finally {
    clearOptionalTimer(timeoutHandle);
    clearOptionalTimer(state.graceHandle);
    context.signal.removeEventListener('abort', onExternalAbort);
    if (state.cancelPromise) {
      await raceWithTimeout(state.cancelPromise, CANCEL_SETTLE_TIMEOUT_MS);
    }
  }
  return { acc, flags: state.flags };
}

async function prepareChatAgent(
  app: INestApplicationContext,
  project: ProjectEntity,
  providerResult: ResolvedCliProviderModel | null,
  mountedSkills: MountedSkillDir[],
  requestedAgent?: string,
): Promise<AgentEntity> {
  const agent = await resolveRunTargetAgent(app, project.id, requestedAgent);
  if (providerResult && providerResult.model) {
    await ensureAgentHasModelConfigured(app, agent, providerResult.model);
  }
  if (mountedSkills.length > 0) {
    await attachMountedSkillsToAgent(app, mountedSkills, project.id, agent.id);
  }
  return agent;
}

const ACTIVE_CHILD_TASK_STATUSES = new Set<TaskStatus>([TaskStatus.PENDING, TaskStatus.RUNNING]);

function isActiveChildConversationTask(task: TaskEntity, projectId: string, conversationId: string): boolean {
  return task.projectId === projectId && ACTIVE_CHILD_TASK_STATUSES.has(task.status) && task.context?.originConversationId === conversationId;
}

async function findActiveChildConversationTasks(taskRepository: TaskRepository, projectId: string, conversationId: string): Promise<TaskEntity[]> {
  const tasks = await taskRepository.findAll().catch(() => []);
  return tasks.filter((task) => isActiveChildConversationTask(task, projectId, conversationId));
}

async function cancelChildTaskList(
  tasks: readonly TaskEntity[],
  abortRegistry: TaskAbortRegistryService | undefined,
  cancelTask: CancelTaskUseCase | undefined,
  summary: string,
  reason: string,
): Promise<void> {
  if (!cancelTask || tasks.length === 0) return;
  await Promise.all(
    tasks.map(async (task) => {
      abortRegistry?.abort(task.id);
      await raceWithTimeout(cancelTask.execute(task.id, { actorType: 'system', summary, reason }), CANCEL_SETTLE_TIMEOUT_MS);
    }),
  );
}

function isTerminalChildTaskEvent(event: { status?: TaskStatus; type?: string }): boolean {
  if (event.status && !ACTIVE_CHILD_TASK_STATUSES.has(event.status)) return true;
  return event.type === 'done' || event.type === 'error';
}

async function consumeChildTaskEventsUntilTerminal(
  iterator: AsyncIterator<import('@/server/lilka/tasks/domain/dtos/task-execution.dto').TaskExecutionEvent>,
  firstNext: Promise<IteratorResult<import('@/server/lilka/tasks/domain/dtos/task-execution.dto').TaskExecutionEvent>>,
  formatter: CliRunFormatter,
): Promise<void> {
  let nextPromise = firstNext;
  for (;;) {
    const next = await nextPromise;
    if (next.done) break;
    formatter.onTaskEvent(next.value);
    if (isTerminalChildTaskEvent(next.value)) break;
    nextPromise = iterator.next();
  }
}

async function waitForChildTaskToSettle(
  taskId: string,
  taskRepository: TaskRepository,
  liveEvents: TaskLiveEventService | undefined,
  signal: AbortSignal,
  formatter: CliRunFormatter,
): Promise<void> {
  if (!liveEvents || signal.aborted) return;
  const subController = new AbortController();
  const onAbort = () => subController.abort();
  signal.addEventListener('abort', onAbort, { once: true });
  const iterator = liveEvents.subscribe(taskId, subController.signal)[Symbol.asyncIterator]();
  const firstNext = iterator.next();
  try {
    const current = await taskRepository.findById(taskId).catch(() => null);
    if (current && ACTIVE_CHILD_TASK_STATUSES.has(current.status)) {
      await consumeChildTaskEventsUntilTerminal(iterator, firstNext, formatter);
    }
  } catch {
    // Grace window elapsed or aborted.
  } finally {
    signal.removeEventListener('abort', onAbort);
    subController.abort();
    await iterator.return?.().catch(() => undefined);
  }
}

export async function settleActiveChildConversationTasks(
  app: INestApplicationContext,
  projectId: string,
  conversationId: string,
  flags: CancellationFlags,
  options: Pick<CliRunOptions, 'quiet'>,
  context: CliCommandContext,
  formatter: CliRunFormatter,
  graceMs = CHILD_LINE_SETTLE_GRACE_MS,
): Promise<{ awaited: number; cancelled: number }> {
  const taskRepository = app.get(TaskRepository, { strict: false });
  const abortRegistry = app.get(TaskAbortRegistryService, { strict: false });
  const cancelTask = app.get(CancelTaskUseCase, { strict: false });
  const liveEvents = app.get(TaskLiveEventService, { strict: false });
  if (!taskRepository) return { awaited: 0, cancelled: 0 };

  const active = await findActiveChildConversationTasks(taskRepository, projectId, conversationId);
  if (active.length === 0) return { awaited: 0, cancelled: 0 };

  if (flags.timedOut || flags.cancelled) {
    const reason = flags.timedOut ? 'timeout' : 'cancelled';
    const summary = flags.timedOut ? 'Parent CLI run timed out' : 'Parent CLI run cancelled';
    await cancelChildTaskList(active, abortRegistry, cancelTask, summary, reason);
    return { awaited: 0, cancelled: active.length };
  }

  if (!options.quiet) {
    context.io.stderrWrite(`[lilka] Waiting up to ${graceMs}ms for ${active.length} active child Line task(s) to settle before shutdown...\n`);
  }

  const graceController = new AbortController();
  const onExternalAbort = () => graceController.abort();
  context.signal.addEventListener('abort', onExternalAbort, { once: true });
  const graceTimer = scheduleUnrefTimer(() => graceController.abort(), graceMs);
  try {
    await Promise.all(active.map((task) => waitForChildTaskToSettle(task.id, taskRepository, liveEvents, graceController.signal, formatter)));
  } finally {
    clearOptionalTimer(graceTimer);
    context.signal.removeEventListener('abort', onExternalAbort);
  }

  const remaining = await findActiveChildConversationTasks(taskRepository, projectId, conversationId);
  if (remaining.length > 0) {
    await cancelChildTaskList(remaining, abortRegistry, cancelTask, 'Parent CLI chat turn ended before child Line task finished', 'parent_completed');
    if (!options.quiet) {
      context.io.stderrWrite(
        `[lilka] Cleanly cancelled ${remaining.length} unfinished child Line task(s) (${remaining.map((task) => task.id).join(', ')}) before shutdown.\n`,
      );
    }
  }
  return { awaited: active.length - remaining.length, cancelled: remaining.length };
}

export async function executeChatRun(
  app: INestApplicationContext,
  project: ProjectEntity,
  providerResult: ResolvedCliProviderModel | null,
  mountedSkills: MountedSkillDir[],
  prompt: string,
  canonicalCwd: string,
  startedAt: string,
  options: CliRunOptions,
  context: CliCommandContext,
  formatter: CliRunFormatter,
): Promise<RunExecutionResult> {
  const agent = await prepareChatAgent(app, project, providerResult, mountedSkills, options.agent);
  const conversationId = await createRunConversation(app, agent, project, prompt);
  const runService = app.get(ConversationGenerationRunService, { strict: false });

  const modelOverrideField = providerResult && providerResult.model ? { modelOverride: providerResult.model } : {};
  const started = await runService.start({
    conversationId,
    agentId: agent.id,
    projectId: project.id as UUID,
    userPrompt: prompt,
    context: { currentPath: canonicalCwd },
    ...modelOverrideField,
  });

  formatter.onStart({ kind: 'chat', projectId: project.id, agentId: agent.id, conversationId: started.conversationId, taskId: null, startedAt });

  const { acc, flags } = await streamChatRunLifecycle(runService, started, options, context, formatter);
  await settleActiveChildConversationTasks(app, project.id, conversationId, flags, options, context, formatter);
  const settledSnapshot = await querySettledChatSnapshot(runService, started.runId);
  const traceId = await resolveConversationTraceId(app, started.runId, started.conversationId);
  const outcome = resolveFinalChatStatus(settledSnapshot, flags, acc.runError, options.timeoutMs);

  return {
    kind: 'chat',
    ...outcome,
    agentId: agent.id,
    conversationId,
    taskId: null,
    traceId,
    finalText: acc.finalText,
  };
}
