import { describe, expect, it } from 'bun:test';
import { ConversationGenerationRunService } from '@/server/lilka/messages/domain/services/conversation-generation-run.service';
import { StreamIdleTimeoutError } from '@/server/lilka/messages/domain/services/stream-idle-timeout';
import { ConversationGenerationRunSchema } from '@/server/lilka/messages/inbound/dtos/message.dto';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

const CONVERSATION_ID = '019b96d2-8488-7c5f-9a91-7e39bb11d951';
const AGENT_ID = '019b96d2-8488-7c5f-9a91-7e39bb11d952';

function createRunRepoMock() {
  const rows = new Map<string, Record<string, unknown>>();
  return {
    rows,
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
      [...rows.values()].reverse().find((row) => row.conversationId === conversationId && (row.status === 'pending' || row.status === 'running')) ?? null,
    findLatestByConversationId: async (conversationId: string) => [...rows.values()].reverse().find((row) => row.conversationId === conversationId) ?? null,
    findByStatuses: async () => [],
  };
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
      const run = await service.start({ conversationId: CONVERSATION_ID, agentId: AGENT_ID, userPrompt: 'hello' } as any);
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

    const run = await service.start({ conversationId: CONVERSATION_ID, agentId: AGENT_ID, userPrompt: 'hello' } as any);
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
      await new Promise<void>((resolve) => input.abortSignal?.addEventListener('abort', () => resolve(), { once: true }));
      yield { type: 'text-delta', text: 'cancelled' };
      return 'cancelled';
    });

    const run = await service.start({ conversationId: CONVERSATION_ID, agentId: AGENT_ID, userPrompt: 'hello' } as any);
    await waitForActive(CONVERSATION_ID, service, true);
    const cancelled = await service.cancel({ runId: run.runId, conversationId: CONVERSATION_ID as any });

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
          await new Promise<void>((resolve) => input.abortSignal?.addEventListener('abort', () => resolve(), { once: true }));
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

    const run = await service.start({ conversationId: CONVERSATION_ID, agentId: AGENT_ID, userPrompt: 'hello' } as any);
    await waitForActive(CONVERSATION_ID, service, true);
    await service.cancel({ runId: run.runId, conversationId: CONVERSATION_ID as any });

    expect(cancelledRuns).toContain(run.runId);
  });

  it('replays only events after the requested event index', async () => {
    const service = createService(async function* () {
      yield { type: 'text-delta', text: 'first' };
      yield { type: 'text-delta', text: 'second' };
      return 'done';
    });

    const run = await service.start({ conversationId: CONVERSATION_ID, agentId: AGENT_ID, userPrompt: 'hello' } as any);
    await waitForActive(CONVERSATION_ID, service, false);

    const observer = service.subscribe(run.runId, undefined, { fromEventIndex: 1 }) as AsyncIterator<Record<string, unknown>>;

    expect(await observer.next()).toEqual({ done: false, value: { type: 'text-delta', text: 'second', occurredAt: expect.any(String) } });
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

    const run = await service.start({ conversationId: CONVERSATION_ID, agentId: AGENT_ID, userPrompt: 'hello' } as any);
    const observer = service.subscribe(run.runId) as AsyncIterator<Record<string, unknown>>;

    expect(await observer.next()).toEqual({ done: false, value: { type: 'text-delta', text: 'replayed', occurredAt: expect.any(String) } });
    release();
    expect(await observer.next()).toEqual({ done: false, value: { type: 'text-delta', text: 'live', occurredAt: expect.any(String) } });
    expect(await observer.next()).toEqual({ done: true, value: undefined });
  });

  it('rejects a second active run for the same conversation', async () => {
    const service = createService(async function* () {
      await new Promise((resolve) => setTimeout(resolve, 50));
      return 'done';
    });

    await service.start({ conversationId: CONVERSATION_ID, agentId: AGENT_ID, userPrompt: 'hello' } as any);

    await expect(service.start({ conversationId: CONVERSATION_ID, agentId: AGENT_ID, userPrompt: 'again' } as any)).rejects.toThrow(
      'already has an active generation',
    );
  });

  it('returns active generation ids for the sidebar in one query', async () => {
    let release!: () => void;
    const service = createService(async function* () {
      await new Promise<void>((resolve) => {
        release = resolve;
      });
      return 'done';
    });

    await service.start({ conversationId: CONVERSATION_ID, agentId: AGENT_ID, userPrompt: 'hello' } as any);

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

    const run = await service.start({ conversationId: CONVERSATION_ID, agentId: AGENT_ID, userPrompt: 'hello' } as any);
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

    const cancelled = await service.cancel({ runId: staleRunId as any, conversationId: CONVERSATION_ID as any });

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
        input.abortSignal?.addEventListener('abort', () => resolve(), { once: true });
      });
      return 'done';
    });

    const run = await service.start({ conversationId: CONVERSATION_ID, agentId: AGENT_ID, userPrompt: 'hello' } as any);
    const staleRunId = '76c4e079-3996-45fb-8176-092d5aeda017';
    const cancelled = await service.cancel({ runId: staleRunId as any, conversationId: CONVERSATION_ID as any });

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

    const run = await service.start({ conversationId: CONVERSATION_ID, agentId: AGENT_ID, userPrompt: 'hello' } as any);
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

    await service.cancel({ runId: run.runId, conversationId: CONVERSATION_ID as any });
    await subscriptionDone;

    expect(events).toEqual([{ type: 'text-delta', text: 'partial', occurredAt: expect.any(String) }]);
  });

  it('persists interruptionTimeoutMs when generation fails with stream idle timeout', async () => {
    const runRepo = createRunRepoMock();
    // biome-ignore lint/correctness/useYield: The stream fixture intentionally completes or fails before emitting any chunks.
    const service = createService(async function* () {
      throw new StreamIdleTimeoutError('acp-backend', 90_000, 'idle', Date.now());
    }, runRepo);

    const run = await service.start({ conversationId: CONVERSATION_ID, agentId: AGENT_ID, userPrompt: 'hello' } as any);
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
    await service.start({ conversationId: CONVERSATION_ID, agentId: AGENT_ID, userPrompt: 'test' } as any);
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
  const service = createService(async function* () { return 'unused'; }, repo);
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
  const service = createService(async function* () { return 'unused'; }, repo);
  const latest = await service.queryLatestByConversationId(CONVERSATION_ID as any);
  expect(latest).toMatchObject({ executorKind: 'closed', effectivePolicyHash: 'policy-1', capabilitySetHash: 'caps-1', policySnapshotVersion: 3,
    checkpointVersion: 2, waitingRequestId: 'request-1', checkpointId: 'checkpoint-1', stepCount: 4, effectCount: 1 });
  const cancelled = await service.cancel({ runId: runId as any, conversationId: CONVERSATION_ID as any });
  expect(cancelled.status).toBe('cancelled');
  expect((await repo.findById(runId))?.status).toBe('cancelled');
});
