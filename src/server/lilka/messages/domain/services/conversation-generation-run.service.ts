import { randomUUID } from 'node:crypto';
import { EventEmitter, on } from 'node:events';
import { BadRequestException, ConflictException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { RuntimeLivenessService } from '@/server/shared/modules/runtime/runtime-liveness.service';
import type { GenerationInterruptionCode, MessageStreamChunk } from '@/server/shared/types/message-generation.type';
import type { UUID } from '@/server/shared/types/uuid';
import type { ConversationGenerationRunEntity } from '../entities/conversation-generation-run.entity';
import { ConversationGenerationRunRepository } from '../repositories/conversation-generation-run.repository';
import { GenerateConversationStreamUseCase } from '../use-cases/generate-conversation-stream.use-case';
import { AcpUserPromptCoordinator } from './acp-user-prompt-coordinator.service';
import { CONVERSATION_INTERRUPTED_BY_RESTART_MESSAGE, isConversationGenerationActiveStatus } from './conversation-orphan.helper';
import { isInternalPersistenceError } from './internal-persistence-error';
import { StreamIdleTimeoutError } from './stream-idle-timeout';
import { SubagentDialogueCoordinator } from './subagent-dialogue-coordinator.service';

export type StartConversationGenerationInput = Parameters<GenerateConversationStreamUseCase['execute']>[0];
export type { ConversationGenerationStatus } from '../types/conversation-generation.types';

import type { ConversationGenerationStatus } from '../types/conversation-generation.types';
import type { ConversationExecutorKind } from '../types/conversation-generation.types';
export type ConversationGenerationRunSnapshot = {
  runId: UUID;
  conversationId: UUID;
  agentId: UUID;
  status: ConversationGenerationStatus;
  startedAt: string;
  completedAt?: string;
  error?: string;
  errorCode?: GenerationInterruptionCode;
  canResend?: boolean;
  interruptedBackend?: string;
  interruptionTimeoutMs?: number;
  executorKind: ConversationExecutorKind;
  effectivePolicyHash?: string;
  capabilitySetHash?: string;
  policySnapshotVersion?: number;
  checkpointVersion?: number;
  waitingRequestId?: string;
  checkpointId?: string;
  stepCount: number;
  effectCount: number;
};

type ConversationGenerationRun = Omit<ConversationGenerationRunSnapshot, 'conversationId'> & {
  status: ConversationGenerationStatus;
  controller: AbortController;
  events: MessageStreamChunk[];
  startedAt: string;
  completedAt?: string;
  error?: string;
  conversationId?: UUID;
  settlement: Promise<void>;
  resolveSettlement: () => void;
  waiters: Array<{
    resolve: (conversationId: UUID) => void;
    reject: (error: Error) => void;
  }>;
};

type ConversationGenerationInternalEvent = { kind: 'chunk'; chunk: MessageStreamChunk; index: number } | { kind: 'done' };

export type ConversationGenerationLiveRun = {
  isActive: boolean;
  events: MessageStreamChunk[];
};

@Injectable()
export class ConversationGenerationRunService {
  private readonly runs = new Map<UUID, ConversationGenerationRun>();
  private readonly activeByConversationId = new Map<UUID, UUID>();
  private readonly emitter = new EventEmitter();
  private static readonly RUN_TTL_MS = 5 * 60 * 1000;
  // Hard cap independent of TTL: bounds memory/map-scan cost under bursty load
  // (e.g. many quick conversations in a short window) without shortening the
  // normal reconnect grace period for individual completed runs.
  private static readonly MAX_COMPLETED_RUNS = 200;
  private cleanupTimer: ReturnType<typeof setInterval> | null = null;

  constructor(
    private readonly generateConversationStreamUseCase: GenerateConversationStreamUseCase,
    private readonly runRepo: ConversationGenerationRunRepository,
    private readonly runtimeLiveness: RuntimeLivenessService,
    private readonly acpUserPromptCoordinator: AcpUserPromptCoordinator,
    @InjectPinoLogger(ConversationGenerationRunService.name)
    private readonly logger: PinoLogger,
    @Optional() private readonly subagentDialogueCoordinator?: SubagentDialogueCoordinator,
  ) {
    this.emitter.setMaxListeners(100);
    this.cleanupTimer = setInterval(() => this.pruneCompletedRuns(), 60_000);
  }

  onModuleDestroy(): void {
    if (this.cleanupTimer) clearInterval(this.cleanupTimer);
  }

  getLiveRun(runId: UUID): (ConversationGenerationLiveRun & { run: ConversationGenerationRun }) | null {
    const run = this.runs.get(runId);
    if (!run) return null;
    return {
      isActive: this.isActive(run),
      events: run.events,
      run,
    };
  }

  private pruneCompletedRuns(): void {
    const now = Date.now();
    const completed: Array<{ runId: UUID; completedAtMs: number }> = [];
    for (const [runId, run] of this.runs) {
      if (this.isActive(run)) continue;
      const completedAtMs = run.completedAt ? new Date(run.completedAt).getTime() : now;
      if (now - completedAtMs > ConversationGenerationRunService.RUN_TTL_MS) {
        this.runs.delete(runId);
        continue;
      }
      completed.push({ runId, completedAtMs });
    }

    const overflow = completed.length - ConversationGenerationRunService.MAX_COMPLETED_RUNS;
    if (overflow > 0) {
      completed.sort((a, b) => a.completedAtMs - b.completedAtMs);
      for (const { runId } of completed.slice(0, overflow)) {
        this.runs.delete(runId);
      }
    }
  }

  async start(input: StartConversationGenerationInput): Promise<ConversationGenerationRunSnapshot> {
    this.logger.debug(`input=${JSON.stringify({ conversationId: input.conversationId, agentId: input.agentId, promptLength: input.userPrompt.length })}`);
    if (!input.agentId) throw new BadRequestException('agentId is required to start conversation generation');
    const agentId = input.agentId;
    if (input.conversationId && this.activeByConversationId.has(input.conversationId)) {
      throw new ConflictException(`Conversation ${input.conversationId} already has an active generation`);
    }

    const runId = randomUUID() as UUID;
    const startedAt = new Date().toISOString();
    let resolveSettlement!: () => void;
    const settlement = new Promise<void>((resolve) => {
      resolveSettlement = resolve;
    });
    const run: ConversationGenerationRun = {
      runId,
      ...(input.conversationId ? { conversationId: input.conversationId } : {}),
      agentId,
      status: 'pending',
      executorKind: 'generative',
      stepCount: 0,
      effectCount: 0,
      startedAt,
      controller: new AbortController(),
      events: [],
      settlement,
      resolveSettlement: () => resolveSettlement(),
      waiters: [],
    };
    this.runs.set(runId, run);
    if (input.conversationId) this.activeByConversationId.set(input.conversationId, runId);

    await this.runRepo.upsert({
      id: runId,
      conversationId: input.conversationId ?? null,
      agentId,
      status: 'pending',
      startedAt,
      executorKind: 'generative',
      stepCount: 0,
      effectCount: 0,
    });

    this.execute(run, input);
    const conversationId = run.conversationId ?? (await this.waitForConversationId(run));
    this.logger.debug(`completed runId="${runId}", conversationId="${conversationId}"`);
    return this.toResponse({ ...run, conversationId });
  }

  async cancel(input: { runId: UUID; conversationId?: UUID }): Promise<ConversationGenerationRunSnapshot> {
    this.logger.debug(`input=runId="${input.runId}", conversationId="${input.conversationId ?? ''}"`);
    const liveRun = this.resolveLiveRun(input);
    if (liveRun) {
      const snapshot = await this.cancelLiveRun(liveRun);
      this.logger.debug(`completed runId="${liveRun.runId}", status="${snapshot.status}"`);
      return snapshot;
    }

    const persisted =
      (await this.runRepo.findById(input.runId)) ?? (input.conversationId ? await this.runRepo.findActiveByConversationId(input.conversationId) : null);
    if (persisted?.conversationId) {
      const snapshot = await this.cancelPersistedRun(persisted);
      this.logger.debug(`completed runId="${snapshot.runId}", status="${snapshot.status}" (persisted)`);
      return snapshot;
    }

    this.logger.info(`completed runId="${input.runId}" not found — treating cancel as idempotent`);
    if (input.conversationId) {
      const latest = await this.runRepo.findLatestByConversationId(input.conversationId);
      if (latest?.conversationId) {
        return this.persistedToSnapshot(latest);
      }
    }
    throw new NotFoundException(`Conversation generation run not found: ${input.runId}`);
  }

  async queryActiveByConversationId(conversationId: UUID): Promise<ConversationGenerationRunSnapshot | null> {
    this.logger.debug(`input=conversationId="${conversationId}"`);
    const runId = this.activeByConversationId.get(conversationId);
    if (runId) {
      const run = this.runs.get(runId);
      if (run && this.isActive(run)) {
        this.logger.debug(`completed active=true, runId="${runId}"`);
        return this.toResponse(run);
      }
      this.activeByConversationId.delete(conversationId);
    }

    const persisted = await this.runRepo.findActiveByConversationId(conversationId);
    if (persisted) {
      const knownRun = this.runs.get(persisted.id);
      if (knownRun) {
        if (this.isActive(knownRun)) return this.toResponse(knownRun);
        // A terminal run can still have an active row until its final write settles.
        // It belongs to this process and must never be repaired as a restart orphan.
        await knownRun.settlement;
      } else {
        await this.reconcilePersistedOrphanRun(persisted);
      }
    }

    this.logger.info('completed active=false');
    return null;
  }

  queryActiveConversationIds(conversationIds: UUID[]): UUID[] {
    return conversationIds.filter((conversationId) => {
      const runId = this.activeByConversationId.get(conversationId);
      const run = runId ? this.runs.get(runId) : undefined;
      return Boolean(run && this.isActive(run));
    });
  }

  async queryRunById(runId: UUID): Promise<ConversationGenerationRunSnapshot | null> {
    const live = this.runs.get(runId);
    if (live?.conversationId) return this.toResponse(live);

    const persisted = await this.runRepo.findById(runId);
    if (!persisted?.conversationId) return null;

    return {
      runId: persisted.id,
      conversationId: persisted.conversationId,
      agentId: persisted.agentId,
      status: persisted.status,
      startedAt: persisted.startedAt,
      completedAt: persisted.completedAt ?? undefined,
      error: persisted.error ?? undefined,
      errorCode: (persisted.errorCode ?? undefined) as GenerationInterruptionCode | undefined,
      canResend: persisted.canResend,
      interruptedBackend: persisted.interruptedBackend ?? undefined,
      interruptionTimeoutMs: persisted.interruptionTimeoutMs ?? undefined,
      ...this.persistedClosedMetadata(persisted),
    };
  }

  async queryLatestByConversationId(conversationId: UUID): Promise<ConversationGenerationRunSnapshot | null> {
    const active = await this.queryActiveByConversationId(conversationId);
    if (active) return active;
    const persisted = await this.runRepo.findLatestByConversationId(conversationId);
    if (!persisted?.conversationId) return null;
    return {
      runId: persisted.id,
      conversationId: persisted.conversationId,
      agentId: persisted.agentId,
      status: persisted.status,
      startedAt: persisted.startedAt,
      completedAt: persisted.completedAt ?? undefined,
      error: persisted.error ?? undefined,
      errorCode: (persisted.errorCode ?? undefined) as GenerationInterruptionCode | undefined,
      canResend: persisted.canResend,
      interruptedBackend: persisted.interruptedBackend ?? undefined,
      interruptionTimeoutMs: persisted.interruptionTimeoutMs ?? undefined,
      ...this.persistedClosedMetadata(persisted),
    };
  }

  respondAcpUserPrompt(input: {
    runId: UUID;
    requestId: string;
    outcome: import('@/server/shared/types/acp-user-prompt.type').AcpUserPromptOutcome;
    answers?: import('@/server/shared/types/acp-user-prompt.type').AcpUserPromptAnswer[];
    reason?: string;
  }): { ok: true } {
    const run = this.requireRun(input.runId);
    if (!this.isActive(run)) {
      throw new BadRequestException('A geração não está mais ativa.');
    }
    const pending = this.acpUserPromptCoordinator.getPending(input.runId);
    if (!pending || pending.requestId !== input.requestId) {
      throw new NotFoundException('Não há pergunta ACP pendente para esta geração.');
    }
    const response = { outcome: input.outcome, answers: input.answers, reason: input.reason };
    this.acpUserPromptCoordinator.assertValidResponse(pending, response);
    this.acpUserPromptCoordinator.submitResponse(input.runId, input.requestId, response);
    return { ok: true };
  }

  async queryRecentByAgentId(input: { agentId: UUID; projectId?: UUID; limit?: number }) {
    const runs = await this.runRepo.findRecentByAgentId(input.agentId, { projectId: input.projectId, limit: input.limit });
    return runs
      .filter((run) => Boolean(run.conversationId))
      .map((run) => ({
        runId: run.id,
        conversationId: run.conversationId as UUID,
        agentId: run.agentId,
        status: run.status,
        startedAt: run.startedAt,
        completedAt: run.completedAt ?? undefined,
        error: run.error ?? undefined,
        errorCode: (run.errorCode ?? undefined) as GenerationInterruptionCode | undefined,
        canResend: run.canResend,
        interruptedBackend: run.interruptedBackend ?? undefined,
        interruptionTimeoutMs: run.interruptionTimeoutMs ?? undefined,
        ...this.persistedClosedMetadata(run),
        conversationTitle: run.conversation?.title ?? null,
        projectId: run.conversation?.projectId ?? null,
      }));
  }

  async *subscribe(runId: UUID, signal?: AbortSignal, options?: { fromEventIndex?: number }): AsyncIterable<MessageStreamChunk> {
    const fromEventIndex = Math.max(0, options?.fromEventIndex ?? 0);
    this.logger.debug(`input=runId="${runId}", fromEventIndex=${fromEventIndex}`);
    const run = this.requireRun(runId);
    const iterator = on(this.emitter, this.eventName(runId)) as AsyncIterableIterator<[ConversationGenerationInternalEvent]>;
    const abortCleanup = () => {
      iterator.return?.();
    };
    signal?.addEventListener('abort', abortCleanup);

    try {
      // Register the live listener before taking the replay boundary so no
      // event can fall into a replay/live gap. Indexed live events at or below
      // the boundary are then ignored, preventing the same event from being
      // delivered once by replay and again by the emitter queue.
      const replayEndIndex = run.events.length;
      for (const chunk of run.events.slice(fromEventIndex, replayEndIndex)) yield chunk;
      if (!this.isActive(run)) return;
      for await (const [event] of iterator) {
        if (event.kind === 'done') return;
        if (event.index < replayEndIndex) continue;
        yield event.chunk;
      }
    } finally {
      signal?.removeEventListener('abort', abortCleanup);
      await iterator.return?.(undefined);
    }
  }

  private execute(run: ConversationGenerationRun, input: StartConversationGenerationInput): void {
    run.status = 'running';
    void this.runRepo.update(run.runId, { status: 'running' });
    this.runtimeLiveness.acquireGeneration();
    void (async () => {
      try {
        for await (const chunk of this.generateConversationStreamUseCase.execute({
          ...input,
          generationRunId: run.runId,
          requestStartedAt: new Date(run.startedAt).getTime(),
          abortSignal: run.controller.signal,
        })) {
          this.captureConversationId(run, chunk);
          this.publishChunk(run, chunk);
        }
        if (run.status !== 'cancelled') run.status = 'completed';
      } catch (error) {
        if (run.status !== 'cancelled') {
          run.status = 'error';
          run.error = this.errorMessage(error);
          const interruption = this.interruption(error);
          run.errorCode = interruption.code;
          run.canResend = true;
          run.interruptedBackend = interruption.backend;
          run.interruptionTimeoutMs = interruption.timeoutMs;
          this.publishChunk(run, {
            type: 'generation-interrupted',
            code: interruption.code,
            message: run.error,
            canResend: true,
            interruptedBackend: interruption.backend,
            ...(interruption.timeoutMs ? { timeoutMs: interruption.timeoutMs } : {}),
          });
          this.publishChunk(run, { type: 'error', error: run.error });
        }
        this.rejectConversationWaiters(run, error);
        this.logger.error(`error=runId="${run.runId}", message="${this.errorMessage(error)}"`);
      } finally {
        run.completedAt = run.completedAt ?? new Date().toISOString();
        await this.persistRunState(run);
        this.resolveConversationWaiters(run);
        this.deactivate(run);
        this.publishDone(run.runId);
        this.runtimeLiveness.releaseGeneration();
        run.resolveSettlement();
      }
    })();
  }

  private async persistRunState(run: ConversationGenerationRun): Promise<void> {
    await this.runRepo.update(run.runId, {
      conversationId: run.conversationId ?? null,
      status: run.status,
      completedAt: run.completedAt ?? null,
      error: run.error ?? null,
      errorCode: run.errorCode ?? null,
      canResend: run.canResend ?? false,
      interruptedBackend: run.interruptedBackend ?? null,
      interruptionTimeoutMs: run.interruptionTimeoutMs ?? null,
    });
  }

  private captureConversationId(run: ConversationGenerationRun, chunk: MessageStreamChunk): void {
    if (chunk.type !== 'conversation-created') return;
    const conversationId = chunk.conversationId as UUID;
    run.conversationId = conversationId;
    this.activeByConversationId.set(conversationId, run.runId);
    void this.runRepo.update(run.runId, { conversationId });
    this.resolveConversationWaiters(run);
  }

  private publishChunk(run: ConversationGenerationRun, chunk: MessageStreamChunk): void {
    const observed = { ...chunk, occurredAt: chunk.occurredAt ?? new Date().toISOString() };
    run.events.push(observed);
    this.emitter.emit(this.eventName(run.runId), {
      kind: 'chunk',
      chunk: observed,
      index: run.events.length - 1,
    } satisfies ConversationGenerationInternalEvent);
  }

  private publishDone(runId: UUID): void {
    this.emitter.emit(this.eventName(runId), { kind: 'done' } satisfies ConversationGenerationInternalEvent);
  }

  private async waitForConversationId(run: ConversationGenerationRun): Promise<UUID> {
    if (run.conversationId) return run.conversationId;
    return new Promise<UUID>((resolve, reject) => {
      run.waiters.push({ resolve, reject });
    });
  }

  private resolveConversationWaiters(run: ConversationGenerationRun): void {
    if (!run.conversationId) return;
    const waiters = run.waiters.splice(0);
    for (const waiter of waiters) waiter.resolve(run.conversationId);
  }

  private rejectConversationWaiters(run: ConversationGenerationRun, error: unknown): void {
    const waiters = run.waiters.splice(0);
    const nextError = error instanceof Error ? error : new Error(String(error));
    for (const waiter of waiters) waiter.reject(nextError);
  }

  private deactivate(run: ConversationGenerationRun): void {
    if (run.conversationId && this.activeByConversationId.get(run.conversationId) === run.runId) {
      this.activeByConversationId.delete(run.conversationId);
    }
  }

  private resolveLiveRun(input: { runId: UUID; conversationId?: UUID }): ConversationGenerationRun | null {
    const byRunId = this.runs.get(input.runId);
    if (byRunId) return byRunId;

    if (!input.conversationId) return null;
    const mappedRunId = this.activeByConversationId.get(input.conversationId);
    if (!mappedRunId) return null;
    return this.runs.get(mappedRunId) ?? null;
  }

  private async cancelLiveRun(run: ConversationGenerationRun): Promise<ConversationGenerationRunSnapshot> {
    if (this.isActive(run)) {
      this.acpUserPromptCoordinator.cancelPending(run.runId);
      this.subagentDialogueCoordinator?.cancelAll(run.runId, 'cancelled');
      run.status = 'cancelled';
      run.completedAt = new Date().toISOString();
      run.controller.abort();
      await run.settlement;
      this.deactivate(run);
      await this.persistRunState(run);
    }
    return this.toResponse(run);
  }

  private async cancelPersistedRun(persisted: ConversationGenerationRunEntity): Promise<ConversationGenerationRunSnapshot> {
    if (!persisted.conversationId) throw new Error(`Conversation generation run ${persisted.id} has no conversationId`);
    if (isConversationGenerationActiveStatus(persisted.status)) {
      const completedAt = new Date().toISOString();
      await this.runRepo.update(persisted.id, { status: 'cancelled', completedAt });
      return this.persistedToSnapshot({ ...persisted, status: 'cancelled', completedAt });
    }
    return this.persistedToSnapshot(persisted);
  }

  private async reconcilePersistedOrphanRun(persisted: ConversationGenerationRunEntity): Promise<void> {
    if (!isConversationGenerationActiveStatus(persisted.status)) return;
    const completedAt = new Date().toISOString();
    const error = persisted.error ?? CONVERSATION_INTERRUPTED_BY_RESTART_MESSAGE;
    await this.runRepo.update(persisted.id, {
      status: 'error',
      error,
      errorCode: 'runtime_restart',
      canResend: true,
      completedAt,
    });
  }

  private persistedToSnapshot(persisted: ConversationGenerationRunEntity): ConversationGenerationRunSnapshot {
    if (!persisted.conversationId) throw new Error(`Conversation generation run ${persisted.id} has no conversationId`);
    return {
      runId: persisted.id,
      conversationId: persisted.conversationId,
      agentId: persisted.agentId,
      status: persisted.status,
      startedAt: persisted.startedAt,
      completedAt: persisted.completedAt ?? undefined,
      error: persisted.error ?? undefined,
      errorCode: (persisted.errorCode ?? undefined) as GenerationInterruptionCode | undefined,
      canResend: persisted.canResend,
      interruptedBackend: persisted.interruptedBackend ?? undefined,
      interruptionTimeoutMs: persisted.interruptionTimeoutMs ?? undefined,
      ...this.persistedClosedMetadata(persisted),
    };
  }

  private requireRun(runId: UUID): ConversationGenerationRun {
    const run = this.runs.get(runId);
    if (!run) throw new NotFoundException(`Conversation generation run not found: ${runId}`);
    return run;
  }

  private isActive(run: ConversationGenerationRun): boolean {
    return isConversationGenerationActiveStatus(run.status);
  }

  private toResponse(run: ConversationGenerationRun & { conversationId?: UUID }): ConversationGenerationRunSnapshot {
    if (!run.conversationId) throw new Error(`Conversation generation run ${run.runId} has no conversationId`);
    return {
      runId: run.runId,
      conversationId: run.conversationId,
      agentId: run.agentId,
      status: run.status,
      startedAt: run.startedAt,
      completedAt: run.completedAt,
      error: run.error,
      errorCode: run.errorCode,
      canResend: run.canResend,
      interruptedBackend: run.interruptedBackend,
      interruptionTimeoutMs: run.interruptionTimeoutMs,
      executorKind: run.executorKind,
      effectivePolicyHash: run.effectivePolicyHash,
      capabilitySetHash: run.capabilitySetHash,
      policySnapshotVersion: run.policySnapshotVersion,
      checkpointVersion: run.checkpointVersion,
      waitingRequestId: run.waitingRequestId,
      checkpointId: run.checkpointId,
      stepCount: run.stepCount,
      effectCount: run.effectCount,
    };
  }

  private persistedClosedMetadata(persisted: Partial<ConversationGenerationRunEntity>): Pick<ConversationGenerationRunSnapshot,
    'executorKind' | 'effectivePolicyHash' | 'capabilitySetHash' | 'policySnapshotVersion' | 'checkpointVersion' | 'waitingRequestId' | 'checkpointId' | 'stepCount' | 'effectCount'> {
    return {
      executorKind: persisted.executorKind ?? 'generative',
      effectivePolicyHash: persisted.effectivePolicyHash ?? undefined,
      capabilitySetHash: persisted.capabilitySetHash ?? undefined,
      policySnapshotVersion: persisted.policySnapshotVersion ?? undefined,
      checkpointVersion: persisted.checkpointVersion ?? undefined,
      waitingRequestId: persisted.waitingRequestId ?? undefined,
      checkpointId: persisted.checkpointId ?? undefined,
      stepCount: persisted.stepCount ?? 0,
      effectCount: persisted.effectCount ?? 0,
    };
  }

  private eventName(runId: UUID): string {
    return `message.conversation-generation.${runId}`;
  }

  private errorMessage(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
  }

  private interruption(error: unknown): { code: GenerationInterruptionCode; backend?: string; timeoutMs?: number } {
    if (error instanceof StreamIdleTimeoutError) return { code: error.code, backend: error.backend, timeoutMs: error.timeoutMs };
    const message = this.errorMessage(error).toLowerCase();
    if (isInternalPersistenceError(message)) return { code: 'internal_error' };
    if (message.includes('socket') || message.includes('connection') || message.includes('fetch failed')) return { code: 'provider_connection_lost' };
    return { code: 'fallback_exhausted' };
  }
}
