import { afterEach, expect, test } from 'bun:test';
import { EntitySchema, getMetadataArgsStorage } from 'typeorm';
import { MessageEntity } from '@/server/lilka/messages/domain/entities/message.entity';
import { ContextSourceOwner } from '@/server/lilka/messages/domain/services/context-source-owner';
import { materializeJournalMessage } from '@/server/lilka/messages/domain/services/journal-history-materializer';
import { ConversationExportController } from '@/server/lilka/messages/inbound/routers/conversation-export.controller';
import { MessagesRepositoryAdapter } from '@/server/lilka/messages/outbound/adapters/messages.repository.adapter';
import { streamResourceSnapshot } from '@/server/shared/helpers/http/stream-resource-budget';
import { createJournalReferenceFixture } from '../../fixtures/datasets/journal-reference';

const owners: ContextSourceOwner[] = [];
const owner = () => {
  const result = new ContextSourceOwner();
  owners.push(result);
  return result;
};
afterEach(() => {
  for (const value of owners.splice(0)) value.close();
});
const usage = () => streamResourceSnapshot().contextSource.usedBytes;
const silent = { info() {}, debug() {}, warn() {} } as any;
const schema = () =>
  new EntitySchema<MessageEntity>({
    name: 'MessageEntity',
    target: MessageEntity,
    tableName: 'message_entity',
    columns: Object.fromEntries(
      getMetadataArgsStorage()
        .columns.filter((column) => column.target === MessageEntity)
        .map((column) => [column.propertyName, { ...column.options, ...(column.mode === 'createDate' ? { createDate: true } : {}) }]),
    ) as any,
  });

async function fixture(parts?: Array<Record<string, any>>, task = false) {
  const f = await createJournalReferenceFixture({ parts, task, messageSchema: schema() });
  const repo = f.db.getRepository(MessageEntity);
  const adapter = new MessagesRepositoryAdapter(repo, silent);
  return { ...f, repo, adapter, message: await repo.findOneByOrFail({ id: f.messageId }) };
}

test('reference context expands every ordered Unicode result and keeps ownership through actual consumer', async () => {
  const f = await fixture();
  try {
    const lifetime = owner();
    const history = await f.adapter.findContextHistoryByConversationId(f.conversationId!, lifetime);
    expect(history).toHaveLength(1);
    expect(history[0]!.streamParts).toEqual(f.parts);
    expect(f.message.streamParts).toEqual([f.source]);
    expect(usage()).toBeGreaterThan(0);
    expect(streamResourceSnapshot().replay.usedBytes).toBe(0);
    lifetime.close();
    expect(usage()).toBe(0);
    await f.repo.update(f.messageId, { content: 'L'.repeat(100000), output: 'L'.repeat(100000) });
    const projected = await f.adapter.findHistoryPageByConversationId(f.conversationId!, { limit: 200 });
    expect(projected.messages[0]!.presentation?.detailAvailable).toBe(true);
    expect(projected.messages[0]!.streamParts).toEqual([f.source]);
  } finally {
    await f.close();
  }
});

test('reference export preserves full streamParts and releases source on download abandonment', async () => {
  const f = await fixture();
  try {
    const iterator = f.adapter.iterateDurableHistory(f.conversationId!);
    const first = await iterator.next();
    expect(first.value?.streamParts).toEqual([f.source]);
    await iterator.return(undefined);
    let release!: () => void, entered!: () => void;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const started = new Promise<void>((resolve) => {
      entered = resolve;
    });
    const cancellation = new AbortController();
    const consuming = f.adapter.visitDurableMessageJournalParts(
      f.conversationId!,
      f.messageId,
      async () => {
        entered();
        await held;
      },
      cancellation.signal,
    );
    await started;
    cancellation.abort(new Error('EXPORT_ABANDONED'));
    expect(streamResourceSnapshot().replay.usedBytes).toBeGreaterThan(0);
    release();
    await expect(consuming).rejects.toThrow('EXPORT_ABANDONED');
    expect(streamResourceSnapshot().replay.usedBytes).toBe(0);
    expect(usage()).toBe(0);
    const controller = new ConversationExportController(
      { findConversationMetadataById: async () => ({ id: f.conversationId, title: 'Journal export', kind: 'agent' }) } as any,
      f.adapter,
    );
    const response = await controller.export(f.conversationId!, 'json');
    let output = '';
    for await (const chunk of response.getStream()) output += String(chunk);
    expect(JSON.parse(output).messages[0].streamParts).toEqual(f.parts);
    expect(output).not.toContain('journal-transcript-reference');
    expect(usage()).toBe(0);
  } finally {
    await f.close();
  }
});

test('oversize journal inventory fails before payload decoding or provider dispatch', async () => {
  const f = await fixture();
  try {
    await f.db.query('UPDATE response_part_batch_entity SET canonicalBody=CAST(zeroblob(9437184) AS TEXT) WHERE id=?', [f.batches[0]!.id]);
    const manager = f.db.manager;
    const original = manager.query.bind(manager);
    let payloadReads = 0,
      dispatches = 0;
    manager.query = ((query: string, parameters?: any[]) => {
      if (/THEN b\.canonicalBody/.test(query)) payloadReads++;
      return original(query, parameters);
    }) as typeof manager.query;
    await expect(
      materializeJournalMessage(manager, f.message, owner()).then(() => {
        dispatches++;
      }),
    ).rejects.toThrow('CONTEXT_SOURCE_CAPACITY');
    expect(payloadReads).toBe(0);
    expect(dispatches).toBe(0);
    expect(usage()).toBe(0);
  } finally {
    await f.close();
  }
});

test('corrupt body and stale source cannot become a successful empty context', async () => {
  const f = await fixture();
  try {
    await f.db.query("UPDATE response_part_batch_entity SET canonicalDigest='invalid' WHERE id=?", [f.batches[0]!.id]);
    await expect(materializeJournalMessage(f.db.manager, f.message, owner())).rejects.toThrow();
    expect(usage()).toBe(0);
    await expect(
      materializeJournalMessage(
        f.db.manager,
        { ...f.message, streamParts: [{ ...f.source, throughSequence: f.source.throughSequence + 1 }] } as MessageEntity,
        owner(),
      ),
    ).rejects.toThrow('SOURCE_CHANGED');
    expect(usage()).toBe(0);
  } finally {
    await f.close();
  }
});

test('legacy inline transcript remains unchanged without querying journal storage', async () => {
  const message = { id: 'legacy', streamParts: [{ type: 'text', text: 'Legacy' }] } as MessageEntity;
  let queries = 0;
  const result = await materializeJournalMessage(
    {
      query: async () => {
        queries++;
        throw Error('UNEXPECTED');
      },
    } as any,
    message,
    owner(),
  );
  expect(result).toBe(message);
  expect(queries).toBe(0);
});

test('journal-backed export applies the same secret redaction as legacy content', async () => {
  const secret = 'reference-fixture-secret';
  const f = await fixture([{ type: 'tool-result', toolCallId: 'redaction-fixture', output: `visible ${secret} tail` }]);
  try {
    await f.repo.update(f.messageId, { providerMetadata: { token: secret } });
    const controller = new ConversationExportController(
      { findConversationMetadataById: async () => ({ id: f.conversationId, title: 'Journal export', kind: 'agent' }) } as any,
      f.adapter,
    );
    const response = await controller.export(f.conversationId!, 'json');
    let output = '';
    for await (const chunk of response.getStream()) output += String(chunk);
    expect(output).not.toContain(secret);
    expect(JSON.parse(output).messages[0].streamParts[0].output).toBe('visible [REDACTED] tail');
    expect(usage()).toBe(0);
  } finally {
    await f.close();
  }
});

test('canonical reference and immutable call anchor commit together; a foreign anchor rolls back the message', async () => {
  const f = await fixture();
  try {
    await f.repo.delete(f.messageId);
    const result = { text: 'NARRATIVE', streamParts: [f.source], journalTranscriptAnchor: { executionId: f.executionId, modelCallId: crypto.randomUUID() } };
    const interrupted = {
      id: f.messageId,
      at: new Date(),
      lifecycleStatus: 'completed' as const,
      executionId: f.executionId,
      modelCallId: result.journalTranscriptAnchor.modelCallId,
    };
    await expect(f.adapter.createAssistantConversationMessage(f.conversationId!, result, f.principalId, f.generationRunId, interrupted)).rejects.toThrow();
    expect(await f.repo.count()).toBe(0);
    result.journalTranscriptAnchor.modelCallId = f.callId;
    interrupted.modelCallId = f.callId;
    const saved = await f.adapter.createAssistantConversationMessage(f.conversationId!, result, f.principalId, f.generationRunId, interrupted);
    expect(saved.executionId).toBe(f.executionId);
    expect(saved.modelCallId).toBe(f.callId);
    const expanded = await materializeJournalMessage(f.db.manager, saved, owner());
    expect(expanded.streamParts).toEqual(f.parts);
    expect(await f.repo.count()).toBe(1);
  } finally {
    await f.close();
  }
});

test('task canonical reference and frozen input-call family commit atomically', async () => {
  const f = await fixture(undefined, true);
  try {
    await f.db.query('ALTER TABLE task_entity ADD COLUMN triggerExecution TEXT');
    await f.db.query('CREATE TABLE curation_batch_entity(id TEXT PRIMARY KEY,authority TEXT,state TEXT)');
    await f.repo.delete(f.messageId);
    const result = { text: 'NARRATIVE', streamParts: [f.source], journalTranscriptAnchor: { executionId: f.executionId, modelCallId: crypto.randomUUID() } };
    await expect(f.adapter.createAssistantTaskMessage(f.taskId!, f.stepId!, result, f.principalId)).rejects.toThrow();
    expect(await f.repo.count()).toBe(1); // Only the immutable task input remains.
    result.journalTranscriptAnchor.modelCallId = f.callId;
    const terminal = { id: crypto.randomUUID(), at: new Date(), lifecycleStatus: 'failed' as const, executionId: f.executionId, modelCallId: f.callId };
    const saved = await f.adapter.createAssistantTaskMessage(f.taskId!, f.stepId!, result, f.principalId, terminal);
    expect(saved.lifecycleStatus).toBe('failed');
    expect(saved.completedAt).toBeNull();
    expect(saved.failedAt).toBeInstanceOf(Date);
    const retried = await f.adapter.createAssistantTaskMessage(f.taskId!, f.stepId!, result, f.principalId, { ...terminal, lifecycleStatus: 'cancelled' });
    expect(retried.lifecycleStatus).toBe('failed');
    expect(saved.executionId).toBe(f.executionId);
    expect(saved.modelCallId).toBe(f.callId);
    expect(saved.taskId).toBe(f.taskId);
    expect((await materializeJournalMessage(f.db.manager, saved, owner())).streamParts).toEqual(f.parts);
    expect(await f.repo.count()).toBe(2);
  } finally {
    await f.close();
  }
});

test('full export preserves 2000 native results and refinements under the existing aggregate budget', async () => {
  const parts: Array<Record<string, any>> = [{ type: 'reasoning-delta', text: 'PRIVATE_PRESSURE_THINK_π🙂漢字' }];
  for (let index = 0; index < 2000; index++) {
    const call = {
      type: 'tool-call',
      toolCallId: `pressure-native-${String(index).padStart(4, '0')}`,
      toolName: `pressure native ${index}`,
      input: { fixture: 'pressure-native', index },
      acpKind: 'read',
      occurredAt: '2026-10-21T00:00:00.000Z',
    };
    parts.push(
      call,
      { ...call },
      {
        type: 'tool-result',
        toolCallId: call.toolCallId,
        toolName: call.toolName,
        output: (() => {
          const prefix = `NATIVE_RESULT_${index}_`;
          const remaining = 4096 - Buffer.byteLength(prefix);
          return prefix + 'π🙂漢字'.repeat(Math.floor(remaining / 12)) + 'x'.repeat(remaining % 12);
        })(),
        occurredAt: call.occurredAt,
      },
    );
  }
  const f = await fixture(parts);
  try {
    expect((await f.db.query('SELECT sum(length(CAST(canonicalBody AS BLOB))) bytes FROM response_part_batch_entity'))[0].bytes).toBeGreaterThan(
      8 * 1024 * 1024,
    );
    const controller = new ConversationExportController(
      { findConversationMetadataById: async () => ({ id: f.conversationId, title: 'Native 2000 export', kind: 'agent' }) } as any,
      f.adapter,
    );
    const response = await controller.export(f.conversationId!, 'json');
    let output = '';
    for await (const chunk of response.getStream()) output += String(chunk);
    const recovered = JSON.parse(output).messages[0].streamParts;
    expect(recovered).toEqual(parts);
    expect(recovered.filter((part: any) => part.type === 'tool-result')).toHaveLength(2000);
    expect(streamResourceSnapshot().aggregate.peakBytes).toBeLessThanOrEqual(32 * 1024 * 1024);
    expect(usage()).toBe(0);
    expect(streamResourceSnapshot().replay.usedBytes).toBe(0);
  } finally {
    await f.close();
  }
});
