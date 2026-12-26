import { randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { BadRequestException, ConflictException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { InjectPinoLogger, type PinoLogger } from 'nestjs-pino';
import { DataSource } from 'typeorm';
import { acpRawReaderBudget } from '@/server/lilka/messages/domain/services/acp-bounded-reader';
import { ClosedAgentExecutorService, type ClosedExecutionResult } from '@/server/lilka/messages/domain/services/resumable-agent-executor.service';
import { ExecutionJournalService } from '@/server/lilka/messages/journal/application/services/execution-journal.service';
import { DEFAULT_JOURNAL_PART_MAX_BYTES } from '@/server/lilka/messages/journal/application/services/journal-part-buffer';
import { MessageRole } from '@/server/shared/enums/conversations/message-role.enum';
import { replayStreamBudget, reserveStreamBytes, streamResourceSnapshot } from '@/server/shared/helpers/http/stream-resource-budget';
import { currentTransportObserver, transportOwner } from '@/server/shared/helpers/http/transport-owner';
import { ConversationRunSettlementBus, type ConversationRunSettlementStatus } from '@/server/shared/modules/runtime/conversation-run-settlement.bus';
import { RuntimeLivenessService } from '@/server/shared/modules/runtime/runtime-liveness.service';
import type { ConversationGenerationTransportChunk, GenerationInterruptionCode, MessageStreamChunk } from '@/server/shared/types/message-generation.type';
import type { UUID } from '@/server/shared/types/uuid';
import type { ConversationGenerationRunEntity } from '../entities/conversation-generation-run.entity';
import { ConversationGenerationRunRepository } from '../repositories/conversation-generation-run.repository';
import { MessagesRepository } from '../repositories/messages.repository';
import type {
  ClosedConversationExecutionSession,
  ClosedExecutionCheckpoint,
  StartConversationGenerationInput,
} from '../types/closed-conversation-execution.types';
import { GenerateConversationStreamUseCase } from '../use-cases/generate-conversation-stream.use-case';
import { AcpUserPromptCoordinator } from './acp-user-prompt-coordinator.service';
import { dispatchAgentExecution } from './agent-execution-dispatch';
import { backendProcessMemory } from './backend-process-memory';
import { ClosedConversationSessionService } from './closed-conversation-session.service';
import { closedDiagnosticMessage, closedStateBytes, compactClosedRunState, releaseClosedRunState, retainClosedRunState } from './closed-execution-budget';
import { ClosedExecutionCheckpointService } from './closed-execution-checkpoint.service';
import { type ClosedExecutionDetailInput, closedStreamPresentation, readClosedExecutionDetails } from './closed-execution-details';
import { ConversationLiveWindow } from './conversation-live-window';
import { CONVERSATION_INTERRUPTED_BY_RESTART_MESSAGE, isConversationGenerationActiveStatus } from './conversation-orphan.helper';
import { ConversationOrphanPrefixRecoveryService } from './conversation-orphan-prefix-recovery.service';
import { type GraphExecution, graphExecutionFromMetadata } from './decision-graph-execution-inspection';
import { fullPersistenceRecovery } from './full-persistence-recovery';
import { isHookConfigurationError } from './hook-configuration-error';
import { isInternalPersistenceError } from './internal-persistence-error';
import { StreamIdleTimeoutError } from './stream-idle-timeout';
import { SubagentDialogueCoordinator } from './subagent-dialogue-coordinator.service';

export type {
  ClosedConversationExecutionSession,
  StartConversationGenerationInput,
} from '../types/closed-conversation-execution.types';
export type { ConversationGenerationStatus } from '../types/conversation-generation.types';

import type { ConversationExecutorKind, ConversationGenerationStatus } from '../types/conversation-generation.types';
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
  waitingInput?: {
    requestId: string;
    version: number;
    schema: Record<string, unknown>;
    fields: string[];
  };
  activity?: Array<{ kind: 'observation' | 'effect'; ref: string }>;
  closedTrace?: ClosedExecutionResult['trace'];
  closedTraceDeferred?: boolean;
  graphExecution?: GraphExecution;
};

type ConversationGenerationRun = Omit<ConversationGenerationRunSnapshot, 'conversationId'> & {
  status: ConversationGenerationStatus;
  controller: AbortController;
  events: MessageStreamChunk[];
  latestAcpCommands?: { chunk: Extract<MessageStreamChunk, { type: 'acp-commands' }>; version: number };
  startedAt: string;
  completedAt?: string;
  error?: string;
  conversationId?: UUID;
  closedCheckpoint?: ClosedExecutionCheckpoint;
  settlement: Promise<void>;
  resolveSettlement: () => void;
  settlementNotified?: boolean;
  waiters: Array<{
    resolve: (conversationId: UUID) => void;
    reject: (error: Error) => void;
  }>;
};

type ConversationGenerationInternalEvent =
  | { kind: 'chunk'; chunk: MessageStreamChunk; index: number }
  | { kind: 'ephemeral'; chunk: MessageStreamChunk }
  | { kind: 'done' };

export type ConversationGenerationLiveRun = {
  isActive: boolean;
  events: MessageStreamChunk[];
};

function generationInterruptedChunk(
  run: ConversationGenerationRun,
  interruption: {
    code: GenerationInterruptionCode;
    backend?: string;
    timeoutMs?: number;
  },
): MessageStreamChunk {
  return {
    type: 'generation-interrupted',
    code: interruption.code,
    message: run.error ?? 'Generation interrupted',
    canResend: true,
    interruptedBackend: interruption.backend,
    ...(interruption.timeoutMs ? { timeoutMs: interruption.timeoutMs } : {}),
  };
}

type PersistedCheckpointMetadata = {
  requestId?: string;
  version?: number;
  schema?: Record<string, unknown>;
  observationReferences?: string[];
  completedEffectFingerprints?: string[];
};

function checkpointActivity(checkpoint?: PersistedCheckpointMetadata | null): ConversationGenerationRunSnapshot['activity'] {
  return [
    ...(checkpoint?.observationReferences ?? []).map((ref) => ({
      kind: 'observation' as const,
      ref,
    })),
    ...(checkpoint?.completedEffectFingerprints ?? []).map((ref) => ({
      kind: 'effect' as const,
      ref,
    })),
  ];
}

function waitingInputMetadata(
  status: ConversationGenerationStatus | undefined,
  checkpoint: PersistedCheckpointMetadata | null | undefined,
  fields: string[],
): ConversationGenerationRunSnapshot['waitingInput'] {
  if (status !== 'waiting_input' || !checkpoint?.requestId || checkpoint.version === undefined || !checkpoint.schema) return undefined;
  return {
    requestId: checkpoint.requestId,
    version: checkpoint.version,
    schema: checkpoint.schema,
    fields,
  };
}

function createInMemoryRun(
  agentId: UUID,
  conversationId: UUID | undefined,
  executorKind: ConversationExecutorKind,
  effectivePolicyHash?: string,
): ConversationGenerationRun {
  let resolveSettlement!: () => void;
  const settlement = new Promise<void>((resolve) => {
    resolveSettlement = resolve;
  });
  return {
    runId: randomUUID() as UUID,
    ...(conversationId ? { conversationId } : {}),
    agentId,
    status: 'pending',
    executorKind,
    effectivePolicyHash,
    stepCount: 0,
    effectCount: 0,
    startedAt: new Date().toISOString(),
    controller: new AbortController(),
    events: [],
    settlement,
    resolveSettlement,
    waiters: [],
  };
}

function defined<T>(value: T | null | undefined): T | undefined {
  return value == null ? undefined : value;
}

function valueOr<T>(value: T | null | undefined, fallback: T): T {
  return value == null ? fallback : value;
}

@Injectable()
export class ConversationGenerationRunService {
  private readonly runs = new Map<UUID, ConversationGenerationRun>();
  private readonly activeByConversationId = new Map<UUID, UUID>();
  private readonly emitter = new EventEmitter();
  private readonly liveWindow = new ConversationLiveWindow();
  private readonly closedSessions = new Map<UUID, ClosedConversationExecutionSession>();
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
    @Optional()
    private readonly subagentDialogueCoordinator?: SubagentDialogueCoordinator,
    @Optional()
    private readonly closedCheckpoints?: ClosedExecutionCheckpointService,
    @Optional() private readonly closedExecutor?: ClosedAgentExecutorService,
    @Optional()
    private readonly closedSessionFactory?: ClosedConversationSessionService,
    @Optional()
    private readonly messagesRepository?: MessagesRepository,
    @Optional() private readonly prefixRecovery?: ConversationOrphanPrefixRecoveryService,
    @Optional() private readonly journal?: ExecutionJournalService,
    @Optional() private readonly dataSource?: DataSource,
    @Optional() private readonly runSettlementBus?: ConversationRunSettlementBus,
  ) {
    this.emitter.setMaxListeners(100);
    this.cleanupTimer = setInterval(() => this.pruneCompletedRuns(), 60_000);
    this.cleanupTimer.unref?.();
  }

  onModuleDestroy(): void {
    if (this.cleanupTimer) clearInterval(this.cleanupTimer);
    this.liveWindow.clear();
    for (const run of this.runs.values()) {
      this.runSettlementBus?.markRunInactive(run.runId);
      run.latestAcpCommands = undefined;
      releaseClosedRunState(run);
    }
  }

  async resourceDiagnostics() {
    const observerRequest = currentTransportObserver();
    return {
      streams: { ...streamResourceSnapshot(observerRequest?.ownerId), acpRawReader: acpRawReaderBudget.snapshot() },
      observerRequest,
      backendProcessMemory: backendProcessMemory(),
      dialogueStorage: this.subagentDialogueCoordinator
        ? await this.subagentDialogueCoordinator.storageDiagnostics()
        : { status: 'unavailable' as const, reason: 'dialogue-unavailable' },
      storage: this.journal ? await this.journal.storageDiagnostics() : { status: 'unavailable' as const, reason: 'journal-unavailable' },
    };
  }

  liveBufferUsage() {
    return this.liveWindow.snapshot();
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
        run.latestAcpCommands = undefined;
        releaseClosedRunState(run);
        this.liveWindow.release(runId);
        this.runs.delete(runId);
        continue;
      }
      completed.push({ runId, completedAtMs });
    }

    const overflow = completed.length - ConversationGenerationRunService.MAX_COMPLETED_RUNS;
    if (overflow > 0) {
      completed.sort((a, b) => a.completedAtMs - b.completedAtMs);
      for (const { runId } of completed.slice(0, overflow)) {
        const run = this.runs.get(runId);
        if (run) {
          run.latestAcpCommands = undefined;
          releaseClosedRunState(run);
        }
        this.liveWindow.release(runId);
        this.runs.delete(runId);
      }
    }
  }

  async start(
    input: StartConversationGenerationInput,
    options: { closedSession?: ClosedConversationExecutionSession } = {},
  ): Promise<ConversationGenerationRunSnapshot> {
    const session = options.closedSession ?? (await this.closedSessionFactory?.create(input));
    if (session) return this.startClosed(session.startInput ?? input, session);
    const effectivePolicyHash = await this.closedSessionFactory?.effectivePolicyHash?.(input.agentId);
    this.logger.debug(`input=${JSON.stringify({ conversationId: input.conversationId, agentId: input.agentId, promptLength: input.userPrompt.length })}`);
    if (!input.agentId) throw new BadRequestException('agentId is required to start conversation generation');
    this.assertConversationAvailable(input.conversationId);
    const run = this.createGenerativeRun(input, effectivePolicyHash);

    await this.runRepo.upsert({
      id: run.runId,
      conversationId: input.conversationId ?? null,
      agentId: input.agentId,
      status: 'pending',
      startedAt: run.startedAt,
      executorKind: 'generative',
      effectivePolicyHash,
      stepCount: 0,
      effectCount: 0,
    });

    this.execute(run, input);
    const conversationId = run.conversationId ?? (await this.waitForConversationId(run));
    this.logger.debug(`completed runId="${run.runId}", conversationId="${conversationId}"`);
    return this.toResponse({ ...run, conversationId });
  }

  async continueGeneration(input: Omit<StartConversationGenerationInput, 'userPrompt'> & { conversationId: UUID }): Promise<ConversationGenerationRunSnapshot> {
    this.logger.debug(`continue input=${JSON.stringify({ conversationId: input.conversationId, agentId: input.agentId })}`);
    if (!input.agentId) throw new BadRequestException('agentId is required to continue conversation generation');
    if (!input.conversationId) throw new BadRequestException('conversationId is required to continue conversation generation');
    this.assertConversationAvailable(input.conversationId);
    await this.assertConversationResumable(input.conversationId);
    const effectivePolicyHash = await this.closedSessionFactory?.effectivePolicyHash?.(input.agentId);
    const continuationInput: StartConversationGenerationInput = {
      ...input,
      userPrompt: '',
      continueGeneration: true,
    };
    const run = this.createGenerativeRun(continuationInput, effectivePolicyHash);

    await this.runRepo.upsert({
      id: run.runId,
      conversationId: input.conversationId,
      agentId: input.agentId,
      status: 'pending',
      startedAt: run.startedAt,
      executorKind: 'generative',
      effectivePolicyHash,
      stepCount: 0,
      effectCount: 0,
    });

    this.execute(run, continuationInput);
    this.logger.debug(`completed continue runId="${run.runId}", conversationId="${input.conversationId}"`);
    return this.toResponse({ ...run, conversationId: input.conversationId });
  }

  private async assertConversationResumable(conversationId: UUID): Promise<void> {
    const latestRun = await this.queryLatestByConversationId(conversationId);
    if (latestRun?.executorKind === 'closed') {
      throw new BadRequestException('CONVERSATION_NOT_RESUMABLE');
    }
    if (this.messagesRepository?.findHistoryPageByConversationId) {
      const page = await this.messagesRepository.findHistoryPageByConversationId(conversationId, { limit: 10 });
      const visible = page.messages.filter(
        (message) =>
          !message.supersededAt &&
          message.contextExclusionReason !== 'superseded_by_continuation' &&
          message.contextExclusionReason !== 'superseded_by_revision',
      );
      const lastMessage = visible.at(-1);
      if (!lastMessage) {
        throw new BadRequestException('CONVERSATION_NOT_RESUMABLE');
      }
      if (lastMessage.role === MessageRole.ASSISTANT) {
        if (lastMessage.lifecycleStatus === 'cancelled' || lastMessage.lifecycleStatus === 'failed') return;
        throw new BadRequestException('CONVERSATION_NOT_RESUMABLE');
      }
      if (lastMessage.role === MessageRole.USER) return;
    }
    if (latestRun && (latestRun.status === 'cancelled' || latestRun.status === 'error')) return;
    throw new BadRequestException('CONVERSATION_NOT_RESUMABLE');
  }

  private assertConversationAvailable(conversationId?: UUID): void {
    if (!conversationId) return;
    const mappedRunId = this.activeByConversationId.get(conversationId);
    if (!mappedRunId) return;
    // Only a run that is still active in memory should block a new send. A
    // mapping left behind by an unclean finish (e.g. a persistence failure that
    // skipped deactivate before this was made exception-safe) must self-heal
    // instead of blocking every future send with a ConflictException.
    const mappedRun = this.runs.get(mappedRunId);
    if (mappedRun && this.isActive(mappedRun)) {
      throw new ConflictException(`Conversation ${conversationId} already has an active generation`);
    }
    this.activeByConversationId.delete(conversationId);
    if (mappedRun) this.logger.warn(`Cleared stale active mapping for conversation ${conversationId} (run ${mappedRunId} status=${mappedRun.status})`);
  }

  private createGenerativeRun(input: StartConversationGenerationInput, effectivePolicyHash?: string): ConversationGenerationRun {
    const run = createInMemoryRun(input.agentId, input.conversationId, 'generative', effectivePolicyHash);
    this.runs.set(run.runId, run);
    if (input.conversationId) {
      this.activeByConversationId.set(input.conversationId, run.runId);
      this.runSettlementBus?.markRunActive(run.runId, input.conversationId);
    }
    return run;
  }

  private async startClosed(input: StartConversationGenerationInput, session: ClosedConversationExecutionSession): Promise<ConversationGenerationRunSnapshot> {
    if (!input.agentId) throw new BadRequestException('agentId is required to start closed conversation generation');
    if (!input.conversationId) throw new BadRequestException('conversationId is required to start closed conversation generation');
    if (!this.closedExecutor || !this.closedCheckpoints) throw new ConflictException('Closed execution runtime is unavailable');
    this.assertConversationAvailable(input.conversationId);
    const runId = randomUUID() as UUID;
    const startedAt = new Date().toISOString();
    let resolveSettlement!: () => void;
    const settlement = new Promise<void>((resolve) => {
      resolveSettlement = resolve;
    });
    const run: ConversationGenerationRun = {
      runId,
      conversationId: input.conversationId,
      agentId: input.agentId,
      status: 'pending',
      executorKind: 'closed',
      effectivePolicyHash: session.execution.effectivePolicyHash,
      stepCount: 0,
      effectCount: 0,
      startedAt,
      controller: new AbortController(),
      events: [],
      settlement,
      resolveSettlement,
      waiters: [],
    };
    retainClosedRunState(run, [session.startInput, session.execution.initialState]);
    session.execution = {
      ...session.execution,
      runId,
      signal: run.controller.signal,
    };
    try {
      await this.runRepo.upsert({
        id: runId,
        conversationId: input.conversationId,
        agentId: input.agentId,
        status: 'pending',
        startedAt,
        executorKind: 'closed',
        effectivePolicyHash: session.execution.effectivePolicyHash,
        stepCount: 0,
        effectCount: 0,
        closedTrace: [],
      });
    } catch (error) {
      releaseClosedRunState(run);
      throw error;
    }
    this.runs.set(runId, run);
    this.closedSessions.set(runId, session);
    this.activeByConversationId.set(input.conversationId, runId);
    this.runSettlementBus?.markRunActive(runId, input.conversationId);
    this.executeClosed(run, session);
    return this.toResponse(run);
  }

  async resumeClosedExecution(input: { runId: UUID; expectedVersion: number; values: Record<string, unknown> }): Promise<ConversationGenerationRunSnapshot> {
    if (!this.closedCheckpoints) throw new ConflictException('Closed execution runtime is unavailable');
    const checkpoint = await this.closedCheckpoints.resumeForRun(input);
    const persisted = await (this.runRepo.findMetadataById?.bind(this.runRepo) ?? this.runRepo.findById.bind(this.runRepo))(input.runId);
    const session = await this.resolveClosedSession(input.runId, checkpoint, persisted);
    if (!session || !persisted?.conversationId) throw new ConflictException('Closed execution cannot resume after runtime restart; retry the run');
    let run = this.runs.get(input.runId);
    if (run && run.status !== 'waiting_input') throw new ConflictException('Closed execution run is not waiting for input');
    closedStateBytes([checkpoint, session.startInput]);
    const restored = !run;
    run ??= this.restoreClosedRun(persisted);
    try {
      retainClosedRunState(run, [checkpoint, session.startInput]);
      await this.closedCheckpoints.claim(checkpoint, input.expectedVersion);
    } catch (error) {
      if (restored) {
        releaseClosedRunState(run);
        this.runs.delete(input.runId);
        if (this.activeByConversationId.get(persisted.conversationId) === input.runId) this.activeByConversationId.delete(persisted.conversationId);
      } else compactClosedRunState(run, [run.closedTrace, run.closedCheckpoint, session.startInput]);
      throw error;
    }
    this.closedSessions.set(input.runId, session);
    session.execution = session.resume(input.values, checkpoint);
    session.execution = {
      ...session.execution,
      runId: input.runId,
      signal: run.controller.signal,
    };
    run.closedCheckpoint = checkpoint;
    run.checkpointVersion = checkpoint.version;
    run.waitingRequestId = undefined;
    this.executeClosed(run, session);
    return this.toResponse(run);
  }

  private async resolveClosedSession(
    runId: UUID,
    checkpoint: ClosedExecutionCheckpoint,
    persisted: ConversationGenerationRunEntity | null,
  ): Promise<ClosedConversationExecutionSession | undefined> {
    closedStateBytes(checkpoint);
    const live = this.closedSessions.get(runId);
    if (live || !checkpoint.startInput || !this.closedSessionFactory) return live;
    const restored = (await this.closedSessionFactory.create(checkpoint.startInput, checkpoint)) ?? undefined;
    if (restored && restored.execution.effectivePolicyHash !== persisted?.effectivePolicyHash)
      throw new ConflictException('Closed execution policy changed; retry the run');
    return restored;
  }

  private restoreClosedRun(persisted: ConversationGenerationRunEntity): ConversationGenerationRun {
    let resolveSettlement!: () => void;
    const settlement = new Promise<void>((resolve) => {
      resolveSettlement = resolve;
    });
    const run = {
      ...this.persistedToSnapshot(persisted),
      controller: new AbortController(),
      events: [],
      settlement,
      resolveSettlement,
      waiters: [],
    };
    this.runs.set(persisted.id, run);
    this.activeByConversationId.set(run.conversationId, persisted.id);
    this.runSettlementBus?.markRunActive(persisted.id, run.conversationId);
    return run;
  }

  async cancel(input: { runId: UUID; conversationId?: UUID }): Promise<ConversationGenerationRunSnapshot> {
    this.logger.debug(`input=runId="${input.runId}", conversationId="${input.conversationId ?? ''}"`);
    const liveRun = this.resolveLiveRun(input);
    if (liveRun) {
      const snapshot = await this.cancelLiveRun(liveRun);
      this.logger.debug(`completed runId="${liveRun.runId}", status="${snapshot.status}"`);
      return snapshot;
    }

    const persisted = await this.findRunForCancellation(input);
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

  private async findRunForCancellation(input: { runId: UUID; conversationId?: UUID }): Promise<ConversationGenerationRunEntity | null> {
    const byId = await this.runRepo.findById(input.runId);
    return byId ?? (input.conversationId ? this.runRepo.findActiveByConversationId(input.conversationId) : null);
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

    const persisted = await (this.runRepo.findActiveMetadataByConversationId?.bind(this.runRepo) ?? this.runRepo.findActiveByConversationId.bind(this.runRepo))(
      conversationId,
    );
    if (persisted) {
      const knownRun = this.runs.get(persisted.id);
      if (knownRun) {
        if (this.isActive(knownRun)) return this.toResponse(knownRun);
        // A terminal run can still have an active row until its final write settles.
        // It belongs to this process and must never be repaired as a restart orphan.
        await knownRun.settlement;
      } else {
        if (persisted.status === 'waiting_input') {
          this.logger.debug(`completed active=true, runId="${persisted.id}", status="waiting_input"`);
          return this.persistedToSnapshot(persisted);
        }
        await this.reconcilePersistedOrphanRun(persisted);
      }
    }

    this.logger.debug('completed active=false');
    return null;
  }

  queryActiveConversationIds(conversationIds: UUID[]): UUID[] {
    return conversationIds.filter((conversationId) => {
      const runId = this.activeByConversationId.get(conversationId);
      const run = runId ? this.runs.get(runId) : undefined;
      return Boolean(run && this.isActive(run));
    });
  }

  async queryClosedDetails(input: ClosedExecutionDetailInput) {
    if (!this.dataSource) throw new ConflictException('Closed execution detail storage unavailable');
    return readClosedExecutionDetails(this.dataSource, input);
  }

  async queryRunById(runId: UUID): Promise<ConversationGenerationRunSnapshot | null> {
    const live = this.runs.get(runId);
    if (live?.conversationId) {
      if (!this.isActive(live)) await live.settlement;
      return this.withGraphExecution(this.toResponse(live));
    }

    const persisted = await (this.runRepo.findMetadataById?.bind(this.runRepo) ?? this.runRepo.findById.bind(this.runRepo))(runId);
    if (!persisted?.conversationId) return null;

    return this.withGraphExecution(this.persistedToSnapshot(persisted));
  }

  async queryLatestByConversationId(conversationId: UUID): Promise<ConversationGenerationRunSnapshot | null> {
    const active = await this.queryActiveByConversationId(conversationId);
    if (active) return active;
    const persisted = await (this.runRepo.findLatestMetadataByConversationId?.bind(this.runRepo) ?? this.runRepo.findLatestByConversationId.bind(this.runRepo))(
      conversationId,
    );
    if (!persisted?.conversationId) return null;
    if (persisted.status === 'error' && persisted.errorCode === 'runtime_restart') await this.prefixRecovery?.recover(persisted.id);
    return this.withGraphExecution({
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
    });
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
    const response = {
      outcome: input.outcome,
      answers: input.answers,
      reason: input.reason,
    };
    this.acpUserPromptCoordinator.assertValidResponse(pending, response);
    this.acpUserPromptCoordinator.submitResponse(input.runId, input.requestId, response);
    return { ok: true };
  }

  async queryRecentByAgentId(input: { agentId: UUID; projectId?: UUID; limit?: number }) {
    const runs = await this.runRepo.findRecentByAgentId(input.agentId, {
      projectId: input.projectId,
      limit: input.limit,
    });
    return Promise.all(
      runs
        .filter((run) => Boolean(run.conversationId))
        .map(async (run) => ({
          ...(await this.withGraphExecution(this.persistedToSnapshot(run))),
          conversationTitle: run.conversation?.title ?? null,
          projectId: run.conversation?.projectId ?? null,
        })),
    );
  }

  private closedInputSnapshot(run: ConversationGenerationRun | undefined) {
    const checkpoint = run?.closedCheckpoint;
    return run?.status === 'waiting_input' && checkpoint
      ? { type: 'closed-input-request' as const, requestId: checkpoint.requestId, version: checkpoint.version, schema: checkpoint.schema }
      : null;
  }

  async readReplayPage(input: { conversationId: UUID; runId: UUID; executionId?: string; afterSequence?: number; afterPartIndex?: number }) {
    const persisted = await (this.runRepo.findMetadataById?.bind(this.runRepo) ?? this.runRepo.findById.bind(this.runRepo))(input.runId);
    if (!persisted || persisted.conversationId !== input.conversationId) throw new NotFoundException('Generation run does not belong to conversation');
    if (!this.journal) throw new ConflictException('Durable generation replay unavailable');
    const owner = transportOwner();
    let transferred = false;
    const release = reserveStreamBytes(replayStreamBudget, 4 * DEFAULT_JOURNAL_PART_MAX_BYTES * 2 + 2048);
    try {
      const page = await this.journal.readTaskParts({ ...input, generationRunId: input.runId });
      owner?.assertOpen();
      const run = this.runs.get(input.runId);
      const boundary = run ? this.liveWindow.boundary(run.runId, run.events) : null;
      const dto = {
        ...page,
        closedInputRequest: this.closedInputSnapshot(run),
        terminal: !isConversationGenerationActiveStatus(persisted.status) && page.events.length === 0,
        status: persisted.status,
        liveFromEventIndex: boundary?.baseEventIndex ?? 0,
        snapshotEventIndex: boundary?.nextEventIndex ?? 0,
        pendingPrompts: run ? (this.acpUserPromptCoordinator.getPending(input.runId) ? [this.acpUserPromptCoordinator.getPending(input.runId)] : []) : [],
      };
      if (owner) {
        owner.accept(dto, release);
        transferred = true;
      }
      return dto;
    } finally {
      if (!transferred) release();
    }
  }

  async *subscribe(runId: UUID, signal?: AbortSignal, options?: { fromEventIndex?: number }): AsyncIterable<ConversationGenerationTransportChunk> {
    let cursor = Math.max(0, options?.fromEventIndex ?? 0);
    let seenAcpCommandsVersion = 0;
    const run = this.requireRun(runId);
    let wake: (() => void) | undefined;
    const notify = () => {
      wake?.();
      wake = undefined;
    };
    this.emitter.on(this.eventName(runId), notify);
    signal?.addEventListener('abort', notify);
    try {
      while (!signal?.aborted) {
        if (run.latestAcpCommands && run.latestAcpCommands.version > seenAcpCommandsVersion) {
          const snapshot = run.latestAcpCommands;
          seenAcpCommandsVersion = snapshot.version;
          yield { ...snapshot.chunk, eventIndex: cursor - 1 };
          continue;
        }
        const boundary = this.liveWindow.boundary(runId, run.events);
        if (cursor < boundary.baseEventIndex || cursor > boundary.nextEventIndex) {
          cursor = boundary.baseEventIndex;
          const pending = this.acpUserPromptCoordinator.getPending(runId);
          yield {
            type: 'stream-resync-required',
            runId,
            conversationId: run.conversationId,
            ...boundary,
            eventIndex: cursor - 1,
            status: run.status,
            closedInputRequest: this.closedInputSnapshot(run),
            pendingPrompts: pending ? [pending] : [],
            presentationDeferred: true,
          };
          continue;
        }
        if (cursor < boundary.nextEventIndex) {
          const chunk = this.liveWindow.read(runId, cursor);
          if (!chunk) continue;
          // A consumer-held payload is separately charged if its ring entry is evicted.
          const release = reserveStreamBytes(replayStreamBudget, Buffer.byteLength(JSON.stringify(chunk)) * 2 + 256);
          try {
            yield { ...chunk, eventIndex: cursor };
            cursor++;
          } finally {
            release();
          }
          continue;
        }
        if (!this.isActive(run)) return;
        await new Promise<void>((resolve) => {
          wake = resolve;
        });
      }
    } finally {
      signal?.removeEventListener('abort', notify);
      this.emitter.removeListener(this.eventName(runId), notify);
      notify();
    }
  }

  private persistRunUpdate(
    runId: Parameters<ConversationGenerationRunRepository['update']>[0],
    patch: Parameters<ConversationGenerationRunRepository['update']>[1],
  ): void {
    void this.runRepo.update(runId, patch).catch((error) => this.logger.error({ error }, 'Failed to persist conversation run state'));
  }

  private execute(run: ConversationGenerationRun, input: StartConversationGenerationInput): void {
    run.status = 'running';
    this.persistRunUpdate(run.runId as UUID, { status: 'running' });
    this.runtimeLiveness.acquireGeneration();
    void this.executeGenerative(run, input);
  }

  private async executeGenerative(run: ConversationGenerationRun, input: StartConversationGenerationInput): Promise<void> {
    let primaryFailure: unknown;
    try {
      await this.consumeGeneratedChunks(run, input);
      if (run.status !== 'cancelled') run.status = 'completed';
    } catch (error) {
      primaryFailure = error;
      this.handleGenerationFailure(run, error);
    } finally {
      await this.finishGeneration(run, primaryFailure);
    }
  }

  private async consumeGeneratedChunks(run: ConversationGenerationRun, input: StartConversationGenerationInput): Promise<void> {
    for await (const chunk of this.generateConversationStreamUseCase.execute({
      ...input,
      generationRunId: run.runId,
      requestStartedAt: new Date(run.startedAt).getTime(),
      abortSignal: run.controller.signal,
    })) {
      this.captureConversationId(run, chunk);
      if (chunk.type === 'closed-input-request') {
        run.status = 'waiting_input';
        run.waitingRequestId = chunk.requestId;
        run.checkpointVersion = chunk.version;
        run.closedCheckpoint = (await this.runRepo.findById(run.runId))?.closedCheckpoint as ClosedExecutionCheckpoint | undefined;
      }
      this.publishChunk(run, chunk);
    }
  }

  private handleGenerationFailure(run: ConversationGenerationRun, error: unknown): void {
    if (run.status !== 'cancelled') {
      const interruption = this.interruption(error);
      run.status = 'error';
      run.error = this.errorMessage(error);
      run.errorCode = interruption.code;
      run.canResend = true;
      run.interruptedBackend = interruption.backend;
      run.interruptionTimeoutMs = interruption.timeoutMs;
      this.publishChunk(run, generationInterruptedChunk(run, interruption));
      this.publishChunk(run, { type: 'error', error: run.error });
    }
    this.rejectConversationWaiters(run, error);
    this.logger.error(`error=runId="${run.runId}", message="${this.errorMessage(error)}"`);
  }

  private async finishGeneration(run: ConversationGenerationRun, primaryFailure?: unknown): Promise<void> {
    run.completedAt = run.completedAt ?? new Date().toISOString();
    // Persistence can fail (e.g. a transient SQLite lock or a poisoned
    // savepoint). It must never leave the conversation permanently "active":
    // that would block every subsequent send with a ConflictException and leave
    // `settlement` unresolved, so the client's active-run poller loops forever.
    // Always deactivate, wake waiters, publish `done`, release liveness and
    // resolve settlement in a finally, regardless of the persistence outcome.
    try {
      const recovery = fullPersistenceRecovery(primaryFailure);
      if (recovery) await recovery.run(() => this.persistRunState(run));
      else await this.persistRunState(run);
    } catch (error) {
      this.logger.error(`error=runId="${run.runId}", persistRunState failed: ${this.errorMessage(error)}`);
    } finally {
      this.resolveConversationWaiters(run);
      this.deactivate(run);
      this.publishDone(run.runId);
      this.runtimeLiveness.releaseGeneration();
      run.resolveSettlement();
      this.publishRunSettlement(run);
    }
  }

  private publishRunSettlement(run: ConversationGenerationRun): void {
    if (run.settlementNotified) return;
    run.settlementNotified = true;
    if (!run.conversationId || !this.runSettlementBus || !this.isTerminalStatus(run.status)) return;
    try {
      this.runSettlementBus.publish({
        conversationId: run.conversationId,
        runId: run.runId,
        status: run.status as ConversationRunSettlementStatus,
        errorCode: run.errorCode ?? null,
        toolActivity: this.runHadToolActivity(run),
        startedAt: run.startedAt,
        completedAt: run.completedAt ?? new Date().toISOString(),
      });
    } catch (error) {
      this.logger.warn(`error=runId="${run.runId}", goal settlement publication failed: ${this.errorMessage(error)}`);
    }
  }

  private isTerminalStatus(status: ConversationGenerationStatus): boolean {
    return status === 'completed' || status === 'error' || status === 'cancelled';
  }

  private runHadToolActivity(run: ConversationGenerationRun): boolean {
    if (run.stepCount > 0 || run.effectCount > 0) return true;
    return run.events.some((event) => event.type === 'tool-call' || event.type === 'tool-result' || event.type === 'tool-error');
  }

  private executeClosed(run: ConversationGenerationRun, session: ClosedConversationExecutionSession): void {
    if (!this.closedExecutor || !this.closedCheckpoints) throw new ConflictException('Closed execution runtime is unavailable');
    const closedExecutor = this.closedExecutor;
    const closedCheckpoints = this.closedCheckpoints;
    run.status = 'running';
    run.waitingRequestId = undefined;
    void this.runRepo
      .update(run.runId, {
        status: 'running',
        waitingRequestId: null,
      })
      .catch((error) => this.logger.error({ error }, 'Failed to persist conversation run state'));
    this.runtimeLiveness.acquireGeneration();
    void this.executeClosedRun(run, session, closedExecutor, closedCheckpoints);
  }

  private async executeClosedRun(
    run: ConversationGenerationRun,
    session: ClosedConversationExecutionSession,
    closedExecutor: ClosedAgentExecutorService,
    closedCheckpoints: ClosedExecutionCheckpointService,
  ): Promise<void> {
    let waiting = false;
    try {
      const result = await this.consumeClosedExecution(run, session, closedExecutor);
      waiting = await this.applyClosedResult(run, session, result, closedCheckpoints);
    } catch (error) {
      if (run.status !== 'cancelled') {
        run.status = 'error';
        run.error = this.errorMessage(error);
      }
    } finally {
      await this.finishClosedExecution(run, waiting);
    }
  }

  private async consumeClosedExecution(
    run: ConversationGenerationRun,
    session: ClosedConversationExecutionSession,
    closedExecutor: ClosedAgentExecutorService,
  ): Promise<ClosedExecutionResult> {
    const dispatched = dispatchAgentExecution({
      controller: 'closed',
      executor: closedExecutor,
      execution: { ...session.execution, retentionOwner: run, retainedContext: session.startInput },
    });
    let next = await dispatched.next();
    while (!next.done) {
      const event = next.value;
      if (event.type === 'closed-observation')
        this.publishChunk(run, {
          type: 'closed-observation',
          ...closedStreamPresentation(event.observation, { conversationId: run.conversationId, runId: run.runId, observationIndex: event.index }),
        });
      next = await dispatched.next();
    }
    return next.value as ClosedExecutionResult;
  }

  private async applyClosedResult(
    run: ConversationGenerationRun,
    session: ClosedConversationExecutionSession,
    result: ClosedExecutionResult,
    closedCheckpoints: ClosedExecutionCheckpointService,
  ): Promise<boolean> {
    retainClosedRunState(run, [result.trace, result.observations, result.completedEffectFingerprints]);
    await session.persistResult?.(result);
    run.stepCount = result.steps;
    run.effectCount = result.effects;
    run.capabilitySetHash = result.capabilitySetHash;
    run.closedTrace = result.trace;
    // Resume input arrays have been consumed; the new canonical checkpoint replaces them.
    session.execution.initialState = undefined;
    if (result.status === 'waiting_input' && result.inputRequest) {
      const checkpoint = await closedCheckpoints.suspend({
        runId: run.runId,
        ownerId: session.ownerId,
        requestId: result.inputRequest.requestId,
        schema: result.inputRequest.schema,
        pendingProposalId: result.inputRequest.proposalId ?? 'unknown',
        observationReferences: result.observations.map(({ id }) => id),
        completedEffectFingerprints: result.completedEffectFingerprints,
        observations: result.observations,
        trace: result.trace,
        steps: result.steps,
        effects: result.effects,
        startInput: session.startInput,
      });
      run.status = 'waiting_input';
      run.checkpointVersion = checkpoint.version;
      run.waitingRequestId = checkpoint.requestId;
      run.checkpointId = checkpoint.requestId;
      retainClosedRunState(run, [result.trace, checkpoint]);
      run.closedCheckpoint = checkpoint;
      await this.runRepo.update(run.runId, {
        capabilitySetHash: result.capabilitySetHash,
        stepCount: result.steps,
        effectCount: result.effects,
        closedTrace: result.trace as Array<Record<string, unknown>>,
      });
      compactClosedRunState(run, [run.closedTrace, run.closedCheckpoint, session.startInput]);
      this.publishChunk(run, {
        type: 'closed-input-request',
        requestId: checkpoint.requestId,
        version: checkpoint.version,
        schema: checkpoint.schema,
      });
      return true;
    }
    run.status = result.status === 'failed' ? 'error' : 'completed';
    if (run.closedCheckpoint)
      run.closedCheckpoint = {
        ...run.closedCheckpoint,
        observations: result.observations,
        completedEffectFingerprints: result.completedEffectFingerprints,
        observationReferences: result.observations.map((item) => item.id),
        trace: result.trace,
        steps: result.steps,
        effects: result.effects,
      };
    await this.runRepo.update(run.runId, {
      status: run.status,
      closedTrace: result.trace as Array<Record<string, unknown>>,
      stepCount: result.steps,
      effectCount: result.effects,
      closedCheckpoint: {
        ...(run.closedCheckpoint ?? {}),
        observations: result.observations,
        completedEffectFingerprints: result.completedEffectFingerprints,
        observationReferences: result.observations.map((item) => item.id),
        trace: result.trace,
        steps: result.steps,
        effects: result.effects,
        startInput: session.startInput,
      },
    });
    if (result.status === 'failed') run.error = result.stopReason;
    this.publishChunk(run, {
      type: 'closed-execution-result',
      result: closedStreamPresentation(result, { conversationId: run.conversationId, runId: run.runId }),
    });
    return false;
  }

  private async finishClosedExecution(run: ConversationGenerationRun, waiting: boolean): Promise<void> {
    this.runtimeLiveness.releaseGeneration();
    if (waiting) return;
    run.completedAt = run.completedAt ?? new Date().toISOString();
    // As in finishGeneration: a persistence failure must never strand the run
    // as active (which blocks new sends) or leave settlement unresolved (which
    // makes the client poller loop forever). Deactivate/settle unconditionally.
    try {
      await this.persistRunState(run);
      await this.runRepo.update(run.runId, {
        capabilitySetHash: run.capabilitySetHash ?? null,
        checkpointVersion: run.checkpointVersion ?? null,
        waitingRequestId: null,
        stepCount: run.stepCount,
        effectCount: run.effectCount,
        closedTrace: (run.closedTrace ?? []) as Array<Record<string, unknown>>,
      });
    } catch (error) {
      this.logger.error(`error=runId="${run.runId}", closed finish persistence failed: ${this.errorMessage(error)}`);
    } finally {
      // Canonical closed state is persisted. Polls retain metadata; explicit details read storage.
      run.closedTrace = undefined;
      run.closedCheckpoint = undefined;
      releaseClosedRunState(run);
      this.closedSessions.delete(run.runId);
      this.deactivate(run);
      this.publishDone(run.runId);
      run.resolveSettlement();
      this.publishRunSettlement(run);
    }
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
    this.runSettlementBus?.markRunActive(run.runId, conversationId);
    void this.runRepo.update(run.runId, { conversationId }).catch((error) => this.logger.error({ error }, 'Failed to persist conversation id for run'));
    this.resolveConversationWaiters(run);
  }

  private publishAttentionNeeded(run: ConversationGenerationRun, chunk: MessageStreamChunk): void {
    if (!run.conversationId || !this.runSettlementBus) return;
    if (chunk.type === 'closed-input-request') {
      try {
        this.runSettlementBus.publishAttention({
          conversationId: run.conversationId,
          runId: run.runId,
          reason: 'approval',
          requestId: chunk.requestId,
        });
      } catch (error) {
        this.logger.warn(`error=runId="${run.runId}", attention publication failed: ${this.errorMessage(error)}`);
      }
      return;
    }
    if (chunk.type === 'acp-user-prompt') {
      try {
        const firstQuestion = chunk.questions?.[0];
        this.runSettlementBus.publishAttention({
          conversationId: run.conversationId,
          runId: run.runId,
          reason: chunk.method === 'elicitation/create' ? 'input' : 'question',
          requestId: chunk.requestId ?? null,
          title: chunk.title ?? null,
          description: firstQuestion?.prompt ?? null,
        });
      } catch (error) {
        this.logger.warn(`error=runId="${run.runId}", attention publication failed: ${this.errorMessage(error)}`);
      }
    }
  }

  private publishChunk(run: ConversationGenerationRun, chunk: MessageStreamChunk): void {
    const observed = {
      ...chunk,
      occurredAt: chunk.occurredAt ?? new Date().toISOString(),
    };
    if (observed.type === 'acp-user-prompt' || observed.type === 'closed-input-request') {
      this.publishAttentionNeeded(run, observed);
    }
    // Ephemeral slash-command catalogs can exceed 32-64 KiB; keep them out of the
    // bounded live replay ring while still pushing the latest snapshot live.
    if (observed.type === 'acp-commands') {
      run.latestAcpCommands = {
        chunk: observed,
        version: (run.latestAcpCommands?.version ?? 0) + 1,
      };
      this.emitter.emit(this.eventName(run.runId), {
        kind: 'ephemeral',
        chunk: observed,
      } satisfies ConversationGenerationInternalEvent);
      return;
    }
    const index = this.liveWindow.push(run.runId, run.events, observed);
    this.emitter.emit(this.eventName(run.runId), {
      kind: 'chunk',
      chunk: observed,
      index,
    } satisfies ConversationGenerationInternalEvent);
  }

  private publishDone(runId: UUID): void {
    this.emitter.emit(this.eventName(runId), {
      kind: 'done',
    } satisfies ConversationGenerationInternalEvent);
  }

  private waitForConversationId(run: ConversationGenerationRun): Promise<UUID> {
    if (run.conversationId) return Promise.resolve(run.conversationId);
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
    this.runSettlementBus?.markRunInactive(run.runId);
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
      const wasWaitingForClosedInput = run.executorKind === 'closed' && run.status === 'waiting_input';
      this.acpUserPromptCoordinator.cancelPending(run.runId);
      this.subagentDialogueCoordinator?.cancelAll(run.runId, 'cancelled');
      run.status = 'cancelled';
      run.completedAt = new Date().toISOString();
      run.controller.abort();
      if (wasWaitingForClosedInput && this.closedSessions.has(run.runId)) {
        this.closedSessions.delete(run.runId);
        run.resolveSettlement();
        this.publishDone(run.runId);
      } else {
        const settled = await Promise.race([
          run.settlement.then(() => true),
          new Promise<boolean>((resolve) => {
            const timer = setTimeout(() => resolve(false), 15_000);
            timer.unref?.();
          }),
        ]);
        if (!settled) this.logger.warn(`runId="${run.runId}" did not settle after abort; forcing cancellation`);
      }
      this.deactivate(run);
      await this.persistRunState(run);
    }
    return this.toResponse(run);
  }

  private async cancelPersistedRun(persisted: ConversationGenerationRunEntity): Promise<ConversationGenerationRunSnapshot> {
    if (!persisted.conversationId) throw new Error(`Conversation generation run ${persisted.id} has no conversationId`);
    if (isConversationGenerationActiveStatus(persisted.status)) {
      const completedAt = new Date().toISOString();
      await this.runRepo.update(persisted.id, {
        status: 'cancelled',
        completedAt,
      });
      return this.persistedToSnapshot({
        ...persisted,
        status: 'cancelled',
        completedAt,
      });
    }
    return this.persistedToSnapshot(persisted);
  }

  private async reconcilePersistedOrphanRun(persisted: ConversationGenerationRunEntity): Promise<void> {
    if (persisted.status === 'waiting_input') return;
    if (!isConversationGenerationActiveStatus(persisted.status)) return;
    await this.prefixRecovery?.recover(persisted.id);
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

  private async withGraphExecution(snapshot: ConversationGenerationRunSnapshot): Promise<ConversationGenerationRunSnapshot> {
    if (!this.messagesRepository || snapshot.executorKind === 'closed') return snapshot;
    const message = await this.messagesRepository.findAssistantByGenerationRunId(snapshot.runId);
    const graphExecution = graphExecutionFromMetadata(message?.providerMetadata);
    return graphExecution ? { ...snapshot, graphExecution } : snapshot;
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
      closedTrace: [],
      closedTraceDeferred: run.executorKind === 'closed',
      waitingInput:
        run.status === 'waiting_input' && run.closedCheckpoint
          ? {
              requestId: run.closedCheckpoint.requestId,
              version: run.closedCheckpoint.version,
              schema: run.closedCheckpoint.schema,
              fields: this.checkpointFields(run.closedCheckpoint.schema),
            }
          : undefined,
      activity: [
        ...(run.closedCheckpoint?.observationReferences ?? []).map((ref) => ({
          kind: 'observation' as const,
          ref,
        })),
        ...(run.closedCheckpoint?.completedEffectFingerprints ?? []).map((ref) => ({ kind: 'effect' as const, ref })),
      ],
    };
  }

  private persistedClosedMetadata(
    persisted: Partial<ConversationGenerationRunEntity>,
  ): Pick<
    ConversationGenerationRunSnapshot,
    | 'executorKind'
    | 'effectivePolicyHash'
    | 'capabilitySetHash'
    | 'policySnapshotVersion'
    | 'checkpointVersion'
    | 'waitingRequestId'
    | 'checkpointId'
    | 'stepCount'
    | 'effectCount'
    | 'closedTrace'
    | 'closedTraceDeferred'
    | 'waitingInput'
    | 'activity'
  > {
    const checkpoint = persisted.closedCheckpoint as PersistedCheckpointMetadata | null | undefined;
    const fields = checkpoint?.schema ? this.checkpointFields(checkpoint.schema) : [];
    return {
      executorKind: valueOr(persisted.executorKind, 'generative'),
      effectivePolicyHash: defined(persisted.effectivePolicyHash),
      capabilitySetHash: defined(persisted.capabilitySetHash),
      policySnapshotVersion: defined(persisted.policySnapshotVersion),
      checkpointVersion: defined(persisted.checkpointVersion),
      waitingRequestId: defined(persisted.waitingRequestId),
      checkpointId: defined(persisted.checkpointId),
      stepCount: valueOr(persisted.stepCount, 0),
      effectCount: valueOr(persisted.effectCount, 0),
      closedTrace: [],
      closedTraceDeferred: persisted.executorKind === 'closed',
      waitingInput: waitingInputMetadata(persisted.status, checkpoint, fields),
      activity: checkpointActivity(checkpoint),
    };
  }

  private checkpointFields(schema: Record<string, unknown>): string[] {
    const properties = schema.properties;
    return Array.isArray(schema.required)
      ? schema.required.filter((field): field is string => typeof field === 'string')
      : properties && typeof properties === 'object'
        ? Object.keys(properties)
        : [];
  }

  private eventName(runId: UUID): string {
    return `message.conversation-generation.${runId}`;
  }

  private errorMessage(error: unknown): string {
    return closedDiagnosticMessage(error);
  }

  private interruption(error: unknown): {
    code: GenerationInterruptionCode;
    backend?: string;
    timeoutMs?: number;
  } {
    if (error instanceof StreamIdleTimeoutError)
      return {
        code: error.code,
        backend: error.backend,
        timeoutMs: error.timeoutMs,
      };
    const message = this.errorMessage(error).toLowerCase();
    if (isInternalPersistenceError(message)) return { code: 'internal_error' };
    if (isHookConfigurationError(message)) return { code: 'hook_configuration_error' };
    if (message.includes('socket') || message.includes('connection') || message.includes('fetch failed')) return { code: 'provider_connection_lost' };
    return { code: 'fallback_exhausted' };
  }
}
