import { describe, expect, it } from 'bun:test';
import { ConversationGenerationRunService } from '@/server/lilka/messages/domain/services/conversation-generation-run.service';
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
    findActiveByConversationId: async () => null,
    findByStatuses: async () => [],
  };
}

function createService(
  execute: (input: { abortSignal?: AbortSignal }) => AsyncGenerator<Record<string, unknown>, string, unknown>,
  runRepo = createRunRepoMock(),
): ConversationGenerationRunService {
  return new ConversationGenerationRunService({ execute } as any, runRepo as any, createPinoLoggerMock() as any);
}

async function waitFor(condition: () => boolean) {
  for (let i = 0; i < 20; i += 1) {
    if (condition()) return;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

describe('ConversationGenerationRunService', () => {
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
    expect(service.queryActiveByConversationId(CONVERSATION_ID)?.runId).toBe(run.runId);

    release();
    await waitFor(() => service.queryActiveByConversationId(CONVERSATION_ID) === null);
    expect(service.queryActiveByConversationId(CONVERSATION_ID)).toBeNull();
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
    await waitFor(() => Boolean(capturedSignal));
    const cancelled = service.cancel(run.runId);

    expect(cancelled.status).toBe('cancelled');
    expect(capturedSignal?.aborted).toBe(true);
    expect(service.queryActiveByConversationId(CONVERSATION_ID)).toBeNull();
  });

  it('replays only events after the requested event index', async () => {
    const service = createService(async function* () {
      yield { type: 'text-delta', text: 'first' };
      yield { type: 'text-delta', text: 'second' };
      return 'done';
    });

    const run = await service.start({ conversationId: CONVERSATION_ID, agentId: AGENT_ID, userPrompt: 'hello' } as any);
    await waitFor(() => service.queryActiveByConversationId(CONVERSATION_ID) === null);

    const observer = service.subscribe(run.runId, undefined, { fromEventIndex: 1 }) as AsyncIterator<Record<string, unknown>>;

    expect(await observer.next()).toEqual({ done: false, value: { type: 'text-delta', text: 'second' } });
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

    expect(await observer.next()).toEqual({ done: false, value: { type: 'text-delta', text: 'replayed' } });
    release();
    expect(await observer.next()).toEqual({ done: false, value: { type: 'text-delta', text: 'live' } });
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

  it('persists run status transitions in the repository', async () => {
    const runRepo = createRunRepoMock();
    const service = createService(async function* () {
      yield { type: 'text-delta', text: 'ok' };
      return 'done';
    }, runRepo);

    const run = await service.start({ conversationId: CONVERSATION_ID, agentId: AGENT_ID, userPrompt: 'hello' } as any);
    await waitFor(() => service.queryActiveByConversationId(CONVERSATION_ID) === null);

    const persisted = runRepo.rows.get(run.runId);
    expect(persisted?.status).toBe('completed');
    expect(persisted?.conversationId).toBe(CONVERSATION_ID);
  });
});
