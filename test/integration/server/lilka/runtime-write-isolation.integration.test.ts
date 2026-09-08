import { afterAll, beforeAll, expect, it } from 'bun:test';
import { DataSource } from 'typeorm';
import { ConversationRepository } from '@/server/lilka/conversations/domain/repositories/conversation.repository';
import { ExecutionTraceService } from '@/server/lilka/execution-traces/application/services/execution-trace.service';
import { ContextSnapshotEntity } from '@/server/lilka/execution-traces/domain/entities/context-snapshot.entity';
import { MessageEntity } from '@/server/lilka/messages/domain/entities/message.entity';
import { MessagesRepository } from '@/server/lilka/messages/domain/repositories/messages.repository';
import { CustomToolRuntimeService } from '@/server/lilka/tools/application/services/custom-tool-runtime.service';
import { CustomToolExecutionTraceEntity } from '@/server/lilka/tools/domain/entities/custom-tool-support.entities';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import { createTestApp, modules } from './setup';

let app: any;
let database: DataSource;
beforeAll(async () => {
  ({ app } = await createTestApp([modules.messages]));
  database = app.get(DataSource);
}, 30_000);
afterAll(async () => {
  await app?.close();
});

async function duringUnrelatedRollback(operation: () => Promise<unknown>) {
  let entered!: () => void;
  let release!: () => void;
  const started = new Promise<void>((resolve) => {
    entered = resolve;
  });
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const holder = runSerializedTransaction(database, async () => {
    entered();
    await gate;
    throw new Error('rollback unrelated owner');
  });
  const handled = holder.catch((error) => error);
  await started;
  let completedWhileLocked = false;
  const writing = operation().then((result) => {
    completedWhileLocked = true;
    return result;
  });
  try {
    await new Promise((resolve) => setTimeout(resolve, 100));
    const completedEarly = completedWhileLocked;
    release();
    expect((await handled).message).toBe('rollback unrelated owner');
    await writing;
    return completedEarly;
  } finally {
    release();
    await Promise.allSettled([handled, writing]);
  }
}

it('preserves a tool trace independently of another writer rollback', async () => {
  const runtime = app.get(CustomToolRuntimeService) as any;
  const ref = 'isolated-trace-' + crypto.randomUUID();
  const completedEarly = await duringUnrelatedRollback(() =>
    runtime.recordTrace(
      { projectId: crypto.randomUUID(), ref, version: '1.0.0', digest: 'sha256:owned', executor: { type: 'script' } },
      'degraded',
      'succeeded',
      Date.now(),
      null,
      { ok: true },
      { source: 'agent', actor: null },
    ),
  );
  expect(completedEarly).toBe(false);
  expect(await database.getRepository(CustomToolExecutionTraceEntity).countBy({ toolRef: ref })).toBe(1);
});

it('preserves a conversation message independently of another writer rollback', async () => {
  const conversations = app.get(ConversationRepository) as ConversationRepository;
  const messages = app.get(MessagesRepository) as MessagesRepository;
  const conversation = await conversations.createConversation({ title: 'Owned isolation', kind: 'agent' as never, surface: 'chat' as never });
  const completedEarly = await duringUnrelatedRollback(() =>
    messages.createUserConversationMessage(conversation.id, [{ type: 'text', text: 'Durable message' }]),
  );
  expect(completedEarly).toBe(false);
  expect(await database.getRepository(MessageEntity).countBy({ conversationId: conversation.id })).toBe(1);
});

it('keeps a context snapshot and its event outside an unrelated rollback', async () => {
  const traces = app.get(ExecutionTraceService) as ExecutionTraceService;
  const trace = await traces.ensureConversationTrace({ projectId: crypto.randomUUID(), conversationId: crypto.randomUUID() });
  const completedEarly = await duringUnrelatedRollback(() => traces.captureConversationContext(trace.id, { context: { marker: 'durable isolated context' } }));
  expect(completedEarly).toBe(false);
  const snapshot = await database.getRepository(ContextSnapshotEntity).findOneByOrFail({ traceId: trace.id });
  expect(snapshot.context).toEqual({ marker: 'durable isolated context' });
});
