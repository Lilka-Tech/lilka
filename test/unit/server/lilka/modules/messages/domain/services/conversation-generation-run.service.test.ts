import { describe, expect, it } from 'bun:test';
import { ConflictException, UnprocessableEntityException } from '@nestjs/common';
import { ClosedExecutionCheckpointService } from '@/server/lilka/messages/domain/services/closed-execution-checkpoint.service';
import { ConversationGenerationRunService } from '@/server/lilka/messages/domain/services/conversation-generation-run.service';
import { ClosedAgentExecutorService } from '@/server/lilka/messages/domain/services/resumable-agent-executor.service';
import { StreamIdleTimeoutError } from '@/server/lilka/messages/domain/services/stream-idle-timeout';
import { ConversationGenerationRunSchema } from '@/server/lilka/messages/inbound/dtos/message.dto';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

const CONVERSATION_ID = '019b96d2-8488-7c5f-9a91-7e39bb11d951';
const AGENT_ID = '019b96d2-8488-7c5f-9a91-7e39bb11d952';

function createRunRepoMock() {
  const rows = new Map<string, Record<string, unknown>>();
  return {
    rows,
    claimClosedCheckpoint: async (id: string, version: number, checkpoint: Record<string, unknown>) => {
      const row = rows.get(id);
      if (row?.status !== 'waiting_input' || row.checkpointVersion !== version) return false;
      rows.set(id, {
        ...row,
        status: 'running',
        checkpointVersion: version + 1,
        waitingRequestId: null,
        closedCheckpoint: checkpoint,
      });
      return true;
    },
    upsert: async (data: Record<string, unknown>) => {
      rows.set(String(data.id), { ...data });
      return data;
    },
    update: async (id: string, data: Record<string, unknown>) => {
      const current = rows.get(id) ?? { id };
      const next = { ...current, ...data };
      rows.set(id, next);
      return next;
    },
    findById: async (id: string) => rows.get(id) ?? null,
    findActiveByConversationId: async (conversationId: string) =>
      [...rows.values()]
        .reverse()
        .find((row) => row.conversationId === conversationId && (row.status === 'pending' || row.status === 'running' || row.status === 'waiting_input')) ??
      null,
    findLatestByConversationId: async (conversationId: string) => [...rows.values()].reverse().find((row) => row.conversationId === conversationId) ?? null,
    findByStatuses: async () => [],
  };
}

async function waitForRepoStatus(repo: ReturnType<typeof createRunRepoMock>, runId: string, status: string): Promise<void> {
  for (let attempt = 0; attempt < 40 && repo.rows.get(runId)?.status !== status; attempt += 1) await new Promise((resolve) => setTimeout(resolve, 5));
}

function createLivenessMock() {
  return {
    acquireGeneration: () => undefined,
    releaseGeneration: () => undefined,
  };
}

function createAcpCoordinatorMock() {
  return {
    cancelPending: () => undefined,
    getPending: () => null,
    assertValidResponse: () => undefined,
    submitResponse: () => undefined,
  };
}

function createService(
  execute: (input: { abortSignal?: AbortSignal }) => AsyncGenerator<Record<string, unknown>, string, unknown>,
  runRepo = createRunRepoMock(),
): ConversationGenerationRunService {
  return new ConversationGenerationRunService(
    { execute } as any,
    runRepo as any,
    createLivenessMock() as any,
    createAcpCoordinatorMock() as any,
    createPinoLoggerMock() as any,
  );
}

async function waitForActive(conversationId: string, service: ConversationGenerationRunService, expected: boolean) {
  for (let i = 0; i < 20; i += 1) {
    const active = await service.queryActiveByConversationId(conversationId as any);
    if (expected ? active !== null : active === null) return active;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  return service.queryActiveByConversationId(conversationId as any);
}

describe('ConversationGenerationRunService', () => {
  it('timestamps actual publication once and preserves the same observed time on replay', async () => {
    const original = { type: 'text-delta', text: 'timed event' };
    const service = createService(async function* () {
      yield original;
      return 'done';
    });
    try {
      const run = await service.start({
        conversationId: CONVERSATION_ID,
        agentId: AGENT_ID,
        userPrompt: 'hello',
      } as any);
      await waitForActive(CONVERSATION_ID, service, false);
      const first: unknown[] = [];
      for await (const event of service.subscribe(run.runId)) first.push(event);
      expect(Number.isFinite(Date.parse(String((first[0] as Record<string, unknown>).occurredAt)))).toBe(true);
      const replay: unknown[] = [];
      for await (const event of service.subscribe(run.runId)) replay.push(event);
      expect(replay).toEqual(first);
      expect(original).toEqual({ type: 'text-delta', text: 'timed event' });
    } finally {
      service.onModuleDestroy();
    }
  });

  it('keeps generation running when an observer unsubscribes', async () => {
    let capturedSignal: AbortSignal | undefined;
    let release!: () => void;
    const released = new Promise<void>((resolve) => {
      release = resolve;
    });
    const service = createService(async function* (input) {
      capturedSignal = input.abortSignal;
      yield { type: 'text-delta', text: 'first' };
      await released;
      yield { type: 'text-delta', text: 'done' };
      return 'done';
    });

    const run = await service.start({
      conversationId: CONVERSATION_ID,
      agentId: AGENT_ID,
      userPrompt: 'hello',
    } as any);
    const observer = service.subscribe(run.runId) as AsyncIterator<unknown>;

    await observer.next();
    await observer.return?.(undefined);

    expect(capturedSignal?.aborted).toBe(false);
    expect((await service.queryActiveByConversationId(CONVERSATION_ID as any))?.runId).toBe(run.runId);

    release();
    await waitForActive(CONVERSATION_ID, service, false);
    expect(await service.queryActiveByConversationId(CONVERSATION_ID as any)).toBeNull();
  });

  it('aborts the run only through explicit cancellation', async () => {
    let capturedSignal: AbortSignal | undefined;
    const service = createService(async function* (input) {
      capturedSignal = input.abortSignal;
      await new Promise<void>((resolve) =>
        input.abortSignal?.addEventListener('abort', () => resolve(), {
          once: true,
        }),
      );
      yield { type: 'text-delta', text: 'cancelled' };
      return 'cancelled';
    });

    const run = await service.start({
      conversationId: CONVERSATION_ID,
      agentId: AGENT_ID,
      userPrompt: 'hello',
    } as any);
    await waitForActive(CONVERSATION_ID, service, true);
    const cancelled = await service.cancel({
      runId: run.runId,
      conversationId: CONVERSATION_ID as any,
    });

    expect(cancelled.status).toBe('cancelled');
    expect(capturedSignal?.aborted).toBe(true);
    expect(capturedSignal?.reason).toBeInstanceOf(DOMException);
    expect(capturedSignal?.reason.name).toBe('AbortError');
    expect(await service.queryActiveByConversationId(CONVERSATION_ID as any)).toBeNull();
  });

  it('cancels pending subagent questions on the dialogue coordinator when a live run is cancelled', async () => {
    const cancelledRuns: string[] = [];
    const dialogueCoordinator = {
      cancelAll: (runId: string) => cancelledRuns.push(runId),
      hasPending: () => false,
    };
    const service = new ConversationGenerationRunService(
      {
        execute: async function* (input: { abortSignal?: AbortSignal }) {
          await new Promise<void>((resolve) =>
            input.abortSignal?.addEventListener('abort', () => resolve(), {
              once: true,
            }),
          );
          yield { type: 'text-delta', text: 'cancelled' };
          return 'cancelled';
        },
      } as any,
      createRunRepoMock() as any,
      createLivenessMock() as any,
      createAcpCoordinatorMock() as any,
      createPinoLoggerMock() as any,
      dialogueCoordinator as any,
    );

    const run = await service.start({
      conversationId: CONVERSATION_ID,
      agentId: AGENT_ID,
      userPrompt: 'hello',
    } as any);
    await waitForActive(CONVERSATION_ID, service, true);
    await service.cancel({
      runId: run.runId,
      conversationId: CONVERSATION_ID as any,
    });

    expect(cancelledRuns).toContain(run.runId);
  });

  it('replays only events after the requested event index', async () => {
    const service = createService(async function* () {
      yield { type: 'text-delta', text: 'first' };
      yield { type: 'text-delta', text: 'second' };
      return 'done';
    });

    const run = await service.start({
      conversationId: CONVERSATION_ID,
      agentId: AGENT_ID,
      userPrompt: 'hello',
    } as any);
    await waitForActive(CONVERSATION_ID, service, false);

    const observer = service.subscribe(run.runId, undefined, {
      fromEventIndex: 1,
    }) as AsyncIterator<Record<string, unknown>>;

    expect(await observer.next()).toEqual({
      done: false,
      value: {
        type: 'text-delta',
        text: 'second',
        eventIndex: 1,
        occurredAt: expect.any(String),
      },
    });
    expect(await observer.next()).toEqual({ done: true, value: undefined });
  });

  it('continues from replay into live events without duplicating the replay boundary', async () => {
    let release!: () => void;
    const released = new Promise<void>((resolve) => {
      release = resolve;
    });
    const service = createService(async function* () {
      yield { type: 'text-delta', text: 'replayed' };
      await released;
      yield { type: 'text-delta', text: 'live' };
      return 'done';
    });

    const run = await service.start({
      conversationId: CONVERSATION_ID,
      agentId: AGENT_ID,
      userPrompt: 'hello',
    } as any);
    const observer = service.subscribe(run.runId) as AsyncIterator<Record<string, unknown>>;

    expect(await observer.next()).toEqual({
      done: false,
      value: {
        type: 'text-delta',
        text: 'replayed',
        eventIndex: 0,
        occurredAt: expect.any(String),
      },
    });
    release();
    expect(await observer.next()).toEqual({
      done: false,
      value: {
        type: 'text-delta',
        text: 'live',
        eventIndex: 1,
        occurredAt: expect.any(String),
      },
    });
    expect(await observer.next()).toEqual({ done: true, value: undefined });
  });

  it('rejects a second active run for the same conversation', async () => {
    const service = createService(async function* () {
      await new Promise((resolve) => setTimeout(resolve, 50));
      return 'done';
    });

    await service.start({
      conversationId: CONVERSATION_ID,
      agentId: AGENT_ID,
      userPrompt: 'hello',
    } as any);

    await expect(
      service.start({
        conversationId: CONVERSATION_ID,
        agentId: AGENT_ID,
        userPrompt: 'again',
      } as any),
    ).rejects.toThrow('already has an active generation');
  });

  it('returns active generation ids for the sidebar in one query', async () => {
    let release!: () => void;
    const service = createService(async function* () {
      await new Promise<void>((resolve) => {
        release = resolve;
      });
      return 'done';
    });

    await service.start({
      conversationId: CONVERSATION_ID,
      agentId: AGENT_ID,
      userPrompt: 'hello',
    } as any);

    expect(service.queryActiveConversationIds([CONVERSATION_ID as any, '019b96d2-8488-7c5f-9a91-7e39bb11d999' as any])).toEqual([CONVERSATION_ID]);
    release();
    await waitForActive(CONVERSATION_ID, service, false);
    expect(service.queryActiveConversationIds([CONVERSATION_ID as any])).toEqual([]);
  });

  it('persists run status transitions in the repository', async () => {
    const runRepo = createRunRepoMock();
    const service = createService(async function* () {
      yield { type: 'text-delta', text: 'ok' };
      return 'done';
    }, runRepo);

    const run = await service.start({
      conversationId: CONVERSATION_ID,
      agentId: AGENT_ID,
      userPrompt: 'hello',
    } as any);
    await waitForActive(CONVERSATION_ID, service, false);

    const persisted = runRepo.rows.get(run.runId);
    expect(persisted?.status).toBe('completed');
    expect(persisted?.conversationId).toBe(CONVERSATION_ID);
  });

  it('exposes the latest persisted interruption after a runtime restart', async () => {
    const runRepo = createRunRepoMock();
    runRepo.rows.set('interrupted-run', {
      id: 'interrupted-run',
      conversationId: CONVERSATION_ID,
      agentId: AGENT_ID,
      status: 'error',
      startedAt: '2026-09-01T14:48:28.039Z',
      completedAt: '2026-09-01T15:00:00.000Z',
      error: 'A geração foi interrompida porque o runtime reiniciou.',
      errorCode: 'runtime_restart',
      canResend: true,
    });
    const service = createService(async function* () {
      yield* [];
      return 'done';
    }, runRepo);

    expect(await service.queryLatestByConversationId(CONVERSATION_ID as any)).toMatchObject({
      runId: 'interrupted-run',
      status: 'error',
      errorCode: 'runtime_restart',
      canResend: true,
    });
  });

  it('cancels a persisted active run when memory no longer has it', async () => {
    const runRepo = createRunRepoMock();
    const staleRunId = '76c4e079-3996-45fb-8176-092d5aeda017';
    runRepo.rows.set(staleRunId, {
      id: staleRunId,
      conversationId: CONVERSATION_ID,
      agentId: AGENT_ID,
      status: 'running',
      startedAt: '2026-09-01T14:48:28.039Z',
    });
    const service = createService(async function* () {
      yield* [];
      return 'done';
    }, runRepo);

    const cancelled = await service.cancel({
      runId: staleRunId as any,
      conversationId: CONVERSATION_ID as any,
    });

    expect(cancelled.status).toBe('cancelled');
    expect(runRepo.rows.get(staleRunId)?.status).toBe('cancelled');
    expect(await service.queryActiveByConversationId(CONVERSATION_ID as any)).toBeNull();
  });

  it('reconciles persisted active runs missing from memory when querying active generation', async () => {
    const runRepo = createRunRepoMock();
    const staleRunId = '76c4e079-3996-45fb-8176-092d5aeda017';
    runRepo.rows.set(staleRunId, {
      id: staleRunId,
      conversationId: CONVERSATION_ID,
      agentId: AGENT_ID,
      status: 'running',
      startedAt: '2026-09-01T14:48:28.039Z',
    });
    const service = createService(async function* () {
      yield* [];
      return 'done';
    }, runRepo);

    expect(await service.queryActiveByConversationId(CONVERSATION_ID as any)).toBeNull();
    expect(runRepo.rows.get(staleRunId)?.status).toBe('error');
    expect(runRepo.rows.get(staleRunId)?.errorCode).toBe('runtime_restart');
  });

  it('cancels via conversationId when stale runId is unknown but an active run exists in memory', async () => {
    const service = createService(async function* (input) {
      await new Promise<void>((resolve) => {
        input.abortSignal?.addEventListener('abort', () => resolve(), {
          once: true,
        });
      });
      return 'done';
    });

    const run = await service.start({
      conversationId: CONVERSATION_ID,
      agentId: AGENT_ID,
      userPrompt: 'hello',
    } as any);
    const staleRunId = '76c4e079-3996-45fb-8176-092d5aeda017';
    const cancelled = await service.cancel({
      runId: staleRunId as any,
      conversationId: CONVERSATION_ID as any,
    });

    expect(cancelled.runId).toBe(run.runId);
    expect(cancelled.status).toBe('cancelled');
    expect(await service.queryActiveByConversationId(CONVERSATION_ID as any)).toBeNull();
  });

  it('defers subscription completion until execute finishes after cancellation', async () => {
    const service = createService(async function* (input) {
      await new Promise<void>((resolve) => {
        input.abortSignal?.addEventListener('abort', () => setTimeout(resolve, 10), { once: true });
      });
      yield { type: 'text-delta', text: 'partial' };
      throw new DOMException('Aborted', 'AbortError');
    });

    const run = await service.start({
      conversationId: CONVERSATION_ID,
      agentId: AGENT_ID,
      userPrompt: 'hello',
    } as any);
    await waitForActive(CONVERSATION_ID, service, true);

    const events: unknown[] = [];
    const subscriptionDone = new Promise<void>((resolve) => {
      void (async () => {
        for await (const chunk of service.subscribe(run.runId)) {
          events.push(chunk);
        }
        resolve();
      })();
    });

    await service.cancel({
      runId: run.runId,
      conversationId: CONVERSATION_ID as any,
    });
    await subscriptionDone;

    expect(events).toEqual([{ type: 'text-delta', text: 'partial', eventIndex: 0, occurredAt: expect.any(String) }]);
  });

  it('persists interruptionTimeoutMs when generation fails with stream idle timeout', async () => {
    const runRepo = createRunRepoMock();
    // biome-ignore lint/correctness/useYield: The stream fixture intentionally completes or fails before emitting any chunks.
    const service = createService(async function* () {
      throw new StreamIdleTimeoutError('acp-backend', 90_000, 'idle', Date.now());
    }, runRepo);

    const run = await service.start({
      conversationId: CONVERSATION_ID,
      agentId: AGENT_ID,
      userPrompt: 'hello',
    } as any);
    for (let i = 0; i < 20; i += 1) {
      const latest = await service.queryLatestByConversationId(CONVERSATION_ID as any);
      if (latest?.status === 'error') break;
      await new Promise((resolve) => setTimeout(resolve, 5));
    }

    const latest = await service.queryLatestByConversationId(CONVERSATION_ID as any);
    expect(latest?.status).toBe('error');
    expect(latest?.interruptionTimeoutMs).toBe(90_000);
    expect(runRepo.rows.get(run.runId)?.interruptionTimeoutMs).toBe(90_000);
  });
});

it('does not classify a live run as restarted while its terminal error is being persisted', async () => {
  const repo = createRunRepoMock();
  const writes: Array<Record<string, unknown>> = [];
  let release!: () => void;
  let reached!: () => void;
  const reachedWrite = new Promise<void>((resolve) => {
    reached = resolve;
  });
  const delayed = new Promise<void>((resolve) => {
    release = resolve;
  });
  const originalUpdate = repo.update;
  repo.update = async (id, data) => {
    writes.push(data);
    if (data.errorCode === 'fallback_exhausted') {
      reached();
      await delayed;
    }
    return originalUpdate(id, data);
  };
  // biome-ignore lint/correctness/useYield: The stream fixture intentionally completes or fails before emitting any chunks.
  const service = createService(async function* () {
    throw new Error('Agent has no model configured');
  }, repo);
  try {
    await service.start({
      conversationId: CONVERSATION_ID,
      agentId: AGENT_ID,
      userPrompt: 'test',
    } as any);
    await reachedWrite;
    const reading = service.queryLatestByConversationId(CONVERSATION_ID as any);
    await new Promise((resolve) => setTimeout(resolve, 5));
    release();
    await reading;
    expect(writes.some((write) => write.errorCode === 'runtime_restart')).toBe(false);
    expect((await repo.findLatestByConversationId(CONVERSATION_ID))?.error).toBe('Agent has no model configured');
  } finally {
    release();
    service.onModuleDestroy();
  }
});

it('serializes nullable persisted history fields into the public response contract', async () => {
  const { ConversationGenerationRunHistorySchema } = await import('@/server/lilka/messages/inbound/dtos/message.dto');
  const repo = {
    ...createRunRepoMock(),
    findRecentByAgentId: async () => [
      {
        id: crypto.randomUUID(),
        conversationId: CONVERSATION_ID,
        agentId: AGENT_ID,
        status: 'completed',
        startedAt: new Date().toISOString(),
        completedAt: null,
        error: null,
        errorCode: null,
        canResend: false,
        interruptedBackend: null,
        interruptionTimeoutMs: null,
        conversation: { title: 'QA completed', projectId: null },
      },
    ],
  };
  // biome-ignore lint/correctness/useYield: The stream fixture intentionally completes or fails before emitting any chunks.
  const service = createService(async function* () {
    return '';
  }, repo);
  const runs = await service.queryRecentByAgentId({ agentId: AGENT_ID });
  expect(() => ConversationGenerationRunHistorySchema.array().parse(runs)).not.toThrow();
  expect(runs[0].conversationTitle).toBe('QA completed');
});

it('serializes completed persisted runs with nullable error fields through the public contract after restart', async () => {
  const repo = createRunRepoMock();
  await repo.upsert({
    id: '019b96d2-8488-7c5f-9a91-7e39bb11d953',
    conversationId: CONVERSATION_ID,
    agentId: AGENT_ID,
    status: 'completed',
    startedAt: new Date().toISOString(),
    completedAt: new Date().toISOString(),
    error: null,
    errorCode: null,
    interruptedBackend: null,
    interruptionTimeoutMs: null,
    canResend: false,
  });
  // biome-ignore lint/correctness/useYield: The stream fixture intentionally completes or fails before emitting any chunks.
  const service = createService(async function* () {
    return 'unused';
  }, repo);
  const latest = await service.queryLatestByConversationId(CONVERSATION_ID as any);
  expect(ConversationGenerationRunSchema.safeParse(latest).success).toBe(true);
  expect(latest?.errorCode).toBeUndefined();
  expect(latest?.status).toBe('completed');
});

it('deserializes legacy runs with generative defaults for closed execution metadata', async () => {
  const repo = createRunRepoMock();
  await repo.upsert({
    id: '019b96d2-8488-7c5f-9a91-7e39bb11d953',
    conversationId: CONVERSATION_ID,
    agentId: AGENT_ID,
    status: 'completed',
    startedAt: new Date().toISOString(),
  });
  const service = createService(async function* () {
    yield* [];
    return 'unused';
  }, repo);
  const latest = await service.queryLatestByConversationId(CONVERSATION_ID as any);
  expect(latest?.executorKind).toBe('generative');
  expect(latest?.stepCount).toBe(0);
  expect(latest?.effectCount).toBe(0);
});

it('round-trips waiting closed execution metadata and cancels the persisted waiting run', async () => {
  const repo = createRunRepoMock();
  const runId = '019b96d2-8488-7c5f-9a91-7e39bb11d953';
  await repo.upsert({
    id: runId,
    conversationId: CONVERSATION_ID,
    agentId: AGENT_ID,
    status: 'waiting_input',
    startedAt: new Date().toISOString(),
    executorKind: 'closed',
    effectivePolicyHash: 'policy-1',
    capabilitySetHash: 'caps-1',
    policySnapshotVersion: 3,
    checkpointVersion: 2,
    waitingRequestId: 'request-1',
    checkpointId: 'checkpoint-1',
    stepCount: 4,
    effectCount: 1,
  });
  const service = createService(async function* () {
    yield* [];
    return 'unused';
  }, repo);
  const latest = await service.queryLatestByConversationId(CONVERSATION_ID as any);
  expect(latest).toMatchObject({
    executorKind: 'closed',
    effectivePolicyHash: 'policy-1',
    capabilitySetHash: 'caps-1',
    policySnapshotVersion: 3,
    checkpointVersion: 2,
    waitingRequestId: 'request-1',
    checkpointId: 'checkpoint-1',
    stepCount: 4,
    effectCount: 1,
  });
  const cancelled = await service.cancel({
    runId: runId as any,
    conversationId: CONVERSATION_ID as any,
  });
  expect(cancelled.status).toBe('cancelled');
  expect((await repo.findById(runId))?.status).toBe('cancelled');
});

it('persists a closed execution checkpoint, validates input, resumes the same executor, and records an ordered zero-generative trace', async () => {
  const repo = createRunRepoMock();
  const checkpoints = new ClosedExecutionCheckpointService(repo as any);
  const executor = new ClosedAgentExecutorService();
  const service = new ConversationGenerationRunService(
    {
      execute: async function* () {
        yield* [];
        throw new Error('generative path must not execute');
      },
    } as any,
    repo as any,
    createLivenessMock() as any,
    createAcpCoordinatorMock() as any,
    createPinoLoggerMock() as any,
    undefined,
    checkpoints,
    executor,
  );
  const proposal = {
    id: 'proposal:filesystem:find',
    capability: { kind: 'filesystem', id: 'filesystem:find', transport: 'fs' },
    operation: 'find',
    description: 'Find a folder',
    inputSchemaHash: 'schema-1',
    resolvedArguments: {},
    unresolvedSlots: [],
    effect: 'read',
    requiresConfirmation: false,
    provenance: {
      stateVersion: 'state-1',
      catalogKey: 'filesystem:find',
      schemaVersion: 'schema-1',
      origin: 'tool',
    },
  } as const;
  let suppliedPath: string | undefined;
  const generativeCalls = 0;
  let effects = 0;
  const execution = {
    runId: 'assigned-by-service',
    effectivePolicyHash: 'policy-closed-1',
    signal: new AbortController().signal,
    limits: { maxSteps: 5, maxEffects: 2, maxNoProgress: 1, timeoutMs: 5_000 },
    buildStep: async () => ({
      proposals: [proposal],
      capabilitySetHash: 'capabilities-1',
    }),
    decide: async ({ observations }: { observations: unknown[] }) => {
      if (observations.length > 0)
        return {
          action: 'done' as const,
          trace: {
            questionKind: 'noul' as const,
            confidence: 0.93,
            probability: 0.95,
            fallback: 'none',
          },
        };
      return {
        action: 'execute' as const,
        proposalId: proposal.id,
        trace: {
          questionKind: 'choice' as const,
          confidence: 0.91,
          probability: 0.88,
          fallback: 'none',
        },
      };
    },
    resolveArguments: async () =>
      suppliedPath
        ? {
            arguments: {
              path: {
                value: suppliedPath,
                source: 'user_input' as const,
                provenance: { sourceId: 'user_input:path' },
                validatedAgainst: 'schema-1#/properties/path',
              },
            },
          }
        : {
            arguments: {},
            missingInput: {
              requestId: 'request-path',
              schema: {
                type: 'object',
                properties: { path: { type: 'string' } },
                required: ['path'],
                additionalProperties: false,
              },
            },
          },
    guardEffect: async () => ({
      allowed: true as const,
      fingerprint: `find:${suppliedPath}`,
    }),
    executeEffect: async ({ arguments: args }: { arguments: Record<string, unknown> }) => {
      effects += 1;
      return {
        ok: true as const,
        value: { folder: args.path },
        evidence: ['filesystem:/tmp/work'],
      };
    },
  };
  const session = {
    ownerId: AGENT_ID as any,
    execution: execution as any,
    resume(values: Record<string, unknown>, checkpoint: any) {
      suppliedPath = String(values.path);
      return {
        ...execution,
        initialState: {
          observations: checkpoint.observations ?? [],
          completedEffectFingerprints: checkpoint.completedEffectFingerprints,
          steps: checkpoint.steps ?? 0,
          effects: checkpoint.effects ?? 0,
          trace: checkpoint.trace ?? [],
        },
      } as any;
    },
  };

  try {
    const started = await service.start(
      {
        conversationId: CONVERSATION_ID,
        agentId: AGENT_ID,
        userPrompt: 'find the folder',
      } as any,
      {
        closedSession: session,
      },
    );
    await waitForRepoStatus(repo, started.runId, 'waiting_input');
    const waiting = await service.queryRunById(started.runId);
    expect(waiting).toMatchObject({
      status: 'waiting_input',
      executorKind: 'closed',
      waitingInput: { requestId: 'request-path', version: 1, fields: ['path'] },
      activity: [],
    });
    expect(repo.rows.get(started.runId)?.closedCheckpoint).toMatchObject({
      pendingProposalId: proposal.id,
      steps: 1,
      effects: 0,
    });
    await expect(
      service.resumeClosedExecution({
        runId: started.runId,
        expectedVersion: 1,
        values: {},
      }),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);
    expect(repo.rows.get(started.runId)?.status).toBe('waiting_input');

    await service.resumeClosedExecution({
      runId: started.runId,
      expectedVersion: 1,
      values: { path: '/tmp/work' },
    });
    await waitForRepoStatus(repo, started.runId, 'completed');
    const completed = await service.queryRunById(started.runId);
    expect(completed).toMatchObject({
      status: 'completed',
      executorKind: 'closed',
      stepCount: 3,
      effectCount: 1,
    });
    expect(completed?.closedTraceDeferred).toBe(true);
    expect(completed?.closedTrace).toEqual([]);
    expect(service.getLiveRun(started.runId)?.run.closedTrace).toBeUndefined();
    expect(service.getLiveRun(started.runId)?.run.closedCheckpoint).toBeUndefined();
    // Full ordered trace remains canonical in storage; polling is metadata only.
    expect(
      (repo.rows.get(started.runId)?.closedTrace as any[])?.map(({ sequence, kind, questionKind, argumentProvenance, fallback, outcome }) => ({
        sequence,
        kind,
        questionKind,
        argumentProvenance,
        fallback,
        outcome,
      })),
    ).toEqual([
      {
        sequence: 1,
        kind: 'decision',
        questionKind: 'choice',
        argumentProvenance: undefined,
        fallback: 'none',
        outcome: 'execute',
      },
      {
        sequence: 2,
        kind: 'decision',
        questionKind: 'choice',
        argumentProvenance: undefined,
        fallback: 'none',
        outcome: 'execute',
      },
      {
        sequence: 3,
        kind: 'effect',
        questionKind: undefined,
        argumentProvenance: { path: 'user_input' },
        fallback: undefined,
        outcome: 'completed',
      },
      {
        sequence: 4,
        kind: 'decision',
        questionKind: 'noul',
        argumentProvenance: undefined,
        fallback: 'none',
        outcome: 'done',
      },
    ]);
    expect(completed?.closedTrace?.every(({ durationMs }) => durationMs >= 0)).toBe(true);
    expect(generativeCalls).toBe(0);
    expect(effects).toBe(1);
    const events: Array<Record<string, unknown>> = [];
    for await (const event of service.subscribe(started.runId)) events.push(event as Record<string, unknown>);
    expect(events.map(({ type }) => type)).toEqual(['closed-input-request', 'closed-observation', 'closed-execution-result']);
  } finally {
    service.onModuleDestroy();
  }
});

it('keeps a persisted waiting checkpoint recoverable after restart without falsely resuming it', async () => {
  const repo = createRunRepoMock();
  const runId = '019b96d2-8488-7c5f-9a91-7e39bb11d953';
  await repo.upsert({
    id: runId,
    conversationId: CONVERSATION_ID,
    agentId: AGENT_ID,
    status: 'waiting_input',
    startedAt: new Date().toISOString(),
    executorKind: 'closed',
    checkpointVersion: 1,
    closedCheckpoint: {
      runId,
      ownerId: AGENT_ID,
      requestId: 'request-path',
      version: 1,
      schema: {
        type: 'object',
        properties: { path: { type: 'string' } },
        required: ['path'],
      },
      pendingProposalId: 'proposal:filesystem:find',
      observationReferences: [],
      completedEffectFingerprints: [],
    },
  });
  const checkpoints = new ClosedExecutionCheckpointService(repo as any);
  const restarted = new ConversationGenerationRunService(
    {
      execute: async function* () {
        yield* [];
        return 'unused';
      },
    } as any,
    repo as any,
    createLivenessMock() as any,
    createAcpCoordinatorMock() as any,
    createPinoLoggerMock() as any,
    undefined,
    checkpoints,
    new ClosedAgentExecutorService(),
  );
  try {
    expect(await restarted.queryActiveByConversationId(CONVERSATION_ID as any)).toMatchObject({
      status: 'waiting_input',
      waitingInput: { requestId: 'request-path' },
    });
    await expect(
      restarted.resumeClosedExecution({
        runId: runId as any,
        expectedVersion: 1,
        values: { path: '/tmp/work' },
      }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(repo.rows.get(runId)?.status).toBe('waiting_input');
    expect(repo.rows.get(runId)?.checkpointVersion).toBe(1);
  } finally {
    restarted.onModuleDestroy();
  }
});

it('cancels a live closed run while it is waiting without deadlocking or allowing a later resume', async () => {
  const repo = createRunRepoMock();
  const checkpoints = new ClosedExecutionCheckpointService(repo as any);
  const service = new ConversationGenerationRunService(
    {
      execute: async function* () {
        yield* [];
        return 'unused';
      },
    } as any,
    repo as any,
    createLivenessMock() as any,
    createAcpCoordinatorMock() as any,
    createPinoLoggerMock() as any,
    undefined,
    checkpoints,
    new ClosedAgentExecutorService(),
  );
  const proposal = {
    id: 'proposal:tool:lookup',
    capability: { kind: 'tool', id: 'lookup' },
    operation: 'lookup',
    description: 'Lookup',
    inputSchemaHash: 'schema',
    resolvedArguments: {},
    unresolvedSlots: [],
    effect: 'read',
    requiresConfirmation: false,
    provenance: {
      stateVersion: 'state',
      catalogKey: 'lookup',
      schemaVersion: 'schema',
      origin: 'tool',
    },
  } as const;
  try {
    const run = await service.start(
      {
        conversationId: CONVERSATION_ID,
        agentId: AGENT_ID,
        userPrompt: 'lookup',
      } as any,
      {
        closedSession: {
          ownerId: AGENT_ID as any,
          execution: {
            runId: 'assigned',
            effectivePolicyHash: 'policy',
            signal: new AbortController().signal,
            limits: {
              maxSteps: 2,
              maxEffects: 1,
              maxNoProgress: 1,
              timeoutMs: 1_000,
            },
            buildStep: async () => ({
              proposals: [proposal],
              capabilitySetHash: 'caps',
            }),
            decide: async () => ({
              action: 'execute',
              proposalId: proposal.id,
            }),
            resolveArguments: async () => ({
              arguments: {},
              missingInput: {
                requestId: 'request-lookup',
                schema: {
                  type: 'object',
                  properties: { query: { type: 'string' } },
                  required: ['query'],
                },
              },
            }),
            guardEffect: async () => ({ allowed: true, fingerprint: 'lookup' }),
            executeEffect: async () => ({ ok: true, value: null }),
          } as any,
          resume: () => {
            throw new Error('cancelled session must never resume');
          },
        },
      },
    );
    for (let attempt = 0; attempt < 40 && repo.rows.get(run.runId)?.status !== 'waiting_input'; attempt += 1)
      await new Promise((resolve) => setTimeout(resolve, 5));
    const cancelled = await service.cancel({
      runId: run.runId,
      conversationId: CONVERSATION_ID as any,
    });
    expect(cancelled.status).toBe('cancelled');
    expect(repo.rows.get(run.runId)?.status).toBe('cancelled');
    await expect(
      service.resumeClosedExecution({
        runId: run.runId,
        expectedVersion: 1,
        values: { query: 'x' },
      }),
    ).rejects.toBeInstanceOf(ConflictException);
  } finally {
    service.onModuleDestroy();
  }
});

it('self-heals when terminal persistence fails so a new send is not permanently blocked', async () => {
  // Simulate the poisoned-savepoint failure: the terminal status write throws.
  // The run must still deactivate/settle so the conversation frees up and the
  // active-run query resolves (no infinite poll loop, no ConflictException wall).
  const repo = createRunRepoMock();
  let failTerminalUpdate = true;
  const baseUpdate = repo.update;
  repo.update = async (id: string, data: Record<string, unknown>) => {
    if (failTerminalUpdate && data.status === 'completed') {
      throw new Error('SQLITE_ERROR: no such savepoint: typeorm_1');
    }
    return baseUpdate(id, data);
  };

  const service = createService(async function* () {
    yield { type: 'text-delta', text: 'hi' };
    return 'done';
  }, repo);

  try {
    const first = await service.start({
      conversationId: CONVERSATION_ID,
      agentId: AGENT_ID,
      userPrompt: 'first',
    } as any);
    // Even though persisting the terminal state threw, the conversation must
    // free up (settlement resolved, active mapping cleared).
    expect(await waitForActive(CONVERSATION_ID, service, false)).toBeNull();

    // A subsequent send must NOT throw ConflictException — the stale mapping
    // self-heals and the second generation starts cleanly.
    failTerminalUpdate = false;
    const second = await service.start({
      conversationId: CONVERSATION_ID,
      agentId: AGENT_ID,
      userPrompt: 'second',
    } as any);
    expect(second.runId).not.toBe(first.runId);
    await waitForActive(CONVERSATION_ID, service, false);
    expect(repo.rows.get(second.runId)?.status).toBe('completed');
  } finally {
    service.onModuleDestroy();
  }
});

it('rolls back restored live ownership and closed-state credit when a checkpoint claim loses its race', async () => {
  const { desktopStreamBudget } = await import('@/server/shared/helpers/http/stream-resource-budget');
  const repo = createRunRepoMock();
  const runId = '019b96d2-8488-7c5f-9a91-7e39bb11d953';
  const checkpoint = {
    runId,
    ownerId: AGENT_ID,
    requestId: 'claim-race',
    version: 2,
    schema: {},
    observations: [],
    completedEffectFingerprints: [],
    trace: [],
    steps: 0,
    effects: 0,
    startInput: { conversationId: CONVERSATION_ID, agentId: AGENT_ID, userPrompt: 'resume fixture' },
  };
  await repo.upsert({
    id: runId,
    conversationId: CONVERSATION_ID,
    agentId: AGENT_ID,
    status: 'waiting_input',
    startedAt: new Date().toISOString(),
    executorKind: 'closed',
    effectivePolicyHash: 'policy',
    checkpointVersion: 1,
    closedCheckpoint: checkpoint,
  });
  const checkpoints = {
    resumeForRun: async () => checkpoint,
    claim: async () => {
      throw new ConflictException('STALE_CLAIM_FIXTURE');
    },
  };
  const session = {
    execution: { effectivePolicyHash: 'policy' },
    startInput: checkpoint.startInput,
    resume: () => {
      throw new Error('must not dispatch');
    },
  };
  const service = new ConversationGenerationRunService(
    {} as any,
    repo as any,
    createLivenessMock() as any,
    createAcpCoordinatorMock() as any,
    createPinoLoggerMock() as any,
    undefined,
    checkpoints as any,
    {} as any,
    { create: async () => session } as any,
  );
  try {
    const before = desktopStreamBudget.snapshot().usedBytes;
    await expect(service.resumeClosedExecution({ runId: runId as any, expectedVersion: 1, values: {} })).rejects.toThrow('STALE_CLAIM_FIXTURE');
    expect(service.getLiveRun(runId as any)).toBeNull();
    expect(desktopStreamBudget.snapshot().usedBytes).toBe(before);
    expect(repo.rows.get(runId)?.status).toBe('waiting_input');
  } finally {
    service.onModuleDestroy();
  }
});

it('delivers large acp-commands live to subscribers without pushing them into ConversationLiveWindow or throwing capacity errors', async () => {
  const commands = Array.from({ length: 700 }, (_, index) => ({
    name: `skill-${index}`,
    description: `Large ACP command catalog entry ${'x'.repeat(200)} #${index}`,
    inputHint: '<args>',
  }));
  // Larger than half of the 256 KiB ConversationLiveWindow ceiling, so pushing into the live window would throw StreamCapacityError.
  expect(Buffer.byteLength(JSON.stringify(commands))).toBeGreaterThan(150 * 1024);

  const service = createService(async function* () {
    yield { type: 'acp-commands', commands };
    yield { type: 'text-delta', text: 'hello' };
    yield { type: 'text-delta', text: ' world' };
    return 'hello world';
  });

  try {
    const run = await service.start({
      conversationId: CONVERSATION_ID,
      agentId: AGENT_ID,
      userPrompt: 'hello',
    } as any);
    await waitForActive(CONVERSATION_ID, service, false);

    const liveRun = service.getLiveRun(run.runId);
    expect(liveRun?.events.some((event) => event.type === 'acp-commands')).toBe(false);
    expect(liveRun?.events.map((event) => event.type)).toEqual(['text-delta', 'text-delta']);

    const received: Array<Record<string, unknown>> = [];
    for await (const event of service.subscribe(run.runId)) {
      received.push(event as Record<string, unknown>);
    }

    expect(received.map((event) => event.type)).toEqual(['acp-commands', 'text-delta', 'text-delta']);
    expect((received[0]?.commands as unknown[]).length).toBe(700);
    expect(received[0]?.eventIndex).toBe(-1);
    expect(received[1]).toMatchObject({ type: 'text-delta', text: 'hello', eventIndex: 0 });
    expect(received[2]).toMatchObject({ type: 'text-delta', text: ' world', eventIndex: 1 });
  } finally {
    service.onModuleDestroy();
  }
});
