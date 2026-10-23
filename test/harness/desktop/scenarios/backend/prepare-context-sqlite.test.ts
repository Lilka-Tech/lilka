import { ContextSourceOwner } from '@/server/lilka/messages/domain/services/context-source-owner';
import { afterEach } from 'bun:test';
const sourceOwners: ContextSourceOwner[] = [];
function sourceOwner() { const owner = new ContextSourceOwner(); sourceOwners.push(owner); return owner; }
afterEach(() => { for (const owner of sourceOwners.splice(0)) owner.close(); });
import { expect, test } from 'bun:test';
import path from 'node:path';
import { DataSource, EntitySchema, getMetadataArgsStorage } from 'typeorm';
import { MessageEntity } from '@/server/lilka/messages/domain/entities/message.entity';
import { MessagesRepositoryAdapter } from '@/server/lilka/messages/outbound/adapters/messages.repository.adapter';
import { PrepareConversationContextUseCase } from '@/server/lilka/messages/domain/use-cases/prepare-conversation-context.use-case';
import { ConversationHistoryWindowService } from '@/server/lilka/messages/domain/services/conversation-history-window.service';
import { ContextCheckpointService } from '@/server/lilka/execution-traces/application/services/context-checkpoint.service';
import { ContextCheckpointEntity } from '@/server/lilka/execution-traces/domain/entities/context-checkpoint.entity';
import { ContextCheckpointPointerEntity } from '@/server/lilka/execution-traces/domain/entities/context-checkpoint-pointer.entity';
import { AgentContextStrategy } from '@/server/shared/enums/agents/agent-context-strategy.enum';
import { QueryMetrics } from './data-baseline';
const silent = { info() {}, warn() {}, debug() {} } as never;

test('D05 actual Prepare + SQLite lazily reads canonical history only without a valid checkpoint and includes incoming once', async () => {
  if (!process.env.LILKA_HARNESS_RUN_ID || !process.env.LILKA_DATA_DIR) throw new Error('PRIVATE_HARNESS_REQUIRED');
  const columns = Object.fromEntries(
    getMetadataArgsStorage()
      .columns.filter((column) => column.target === MessageEntity)
      .map((column) => [column.propertyName, { ...column.options, ...(column.mode === 'createDate' ? { createDate: true } : {}) }]),
  );
  columns.id = { ...columns.id, generated: 'uuid' } as never;
  const schema = new EntitySchema<MessageEntity>({ name: 'MessageEntity', target: MessageEntity, tableName: 'message_entity', columns: columns as never });
  const metrics = new QueryMetrics();
  const db = await new DataSource({
    type: 'sqlite',
    database: path.join(process.env.LILKA_DATA_DIR, 'prepare-context.sqlite'),
    entities: [schema, ContextCheckpointEntity, ContextCheckpointPointerEntity],
    synchronize: true,
    logging: ['query'],
    logger: metrics,
  }).initialize();
  try {
    const conversationId = '10000000-0000-4000-8000-000000000001';
    const repo = db.getRepository(MessageEntity),
      adapter = new MessagesRepositoryAdapter(repo, silent);
    const refs = ['20000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000003'] as const;
    for (let i = 0; i < refs.length; i++)
      await repo.save({
        id: refs[i],
        conversationId,
        role: i % 2 ? 'assistant' : 'user',
        content: `old ${i}`,
        contextExcluded: i < 2,
        createdAt: new Date(1000000 + i),
      } as never);
    const history = await adapter.findContextHistoryByConversationId(conversationId, sourceOwner());
    const incoming = await adapter.createUserConversationMessage(conversationId, [{ type: 'text', text: 'incoming exactly once' }]);
    const checkpoints = new ContextCheckpointService(
      silent,
      db,
      db.getRepository(ContextCheckpointEntity),
      db.getRepository(ContextCheckpointPointerEntity),
      {} as never,
    );
    const window = new ConversationHistoryWindowService({ lilkaAiHistoryMaxMessages: 100, lilkaAiHistoryContextReserveTokens: 100 } as never, silent);
    const manualInputs: any[] = [];
    const prepare = new PrepareConversationContextUseCase(
      window,
      adapter,
      checkpoints,
      {
        compact: async (input: unknown) => {
          manualInputs.push(input);
          return null;
        },
      } as never,
      {} as never,
      silent,
    );
    const input = {
      contextOwner: sourceOwner(),
      conversationId,
      strategy: AgentContextStrategy.COMPACTION,
      history,
      currentMessageId: incoming.id,
      currentPrompt: [{ type: 'text', text: 'incoming exactly once' }],
      backend: 'model',
      model: { id: 'model', contextWindow: 100000 },
    } as const;
    const canonicalQueries = () =>
      metrics.queries.filter((q) => q.includes('FROM "message_entity" "message"') && q.includes('"message"."supersededAt" IS NULL'));
    expect((await adapter.findCanonicalHistoryByConversationId(conversationId, sourceOwner())).some((message) => message.id === incoming.id)).toBe(true);
    metrics.reset();
    const without = await prepare.execute(input as never);
    expect(canonicalQueries()).toHaveLength(1);
    expect(without.history.map((m) => m.id)).toEqual([...refs]);
    expect(without.history.some((m) => m.id === incoming.id)).toBe(false);
    expect(
      [...without.history.flatMap((m) => JSON.stringify(m.content)), ...input.currentPrompt.map((p) => p.text)].filter((text) =>
        text.includes('incoming exactly once'),
      ),
    ).toHaveLength(1);
    const checkpoint = await db
      .getRepository(ContextCheckpointEntity)
      .save({
        ownerType: 'conversation',
        ownerId: conversationId,
        version: 1,
        idempotencyKey: 'fixture',
        reason: 'fixture',
        status: 'completed',
        sourceReferences: [`message:${refs[0]}`],
        retainedSourceReferences: [],
        summary: 'valid summary',
      });
    await db
      .getRepository(ContextCheckpointPointerEntity)
      .save({
        ownerKey: `conversation:${conversationId}`,
        ownerType: 'conversation',
        ownerId: conversationId,
        activeCheckpointId: checkpoint.id,
        activeVersion: 1,
      });
    metrics.reset();
    const valid = await prepare.execute(input as never);
    expect(canonicalQueries()).toHaveLength(0);
    expect(valid.conversationContext).toBe('valid summary');
    expect(valid.history.map((m) => m.id)).toEqual([refs[2]]);
    await repo.update(refs[0], { supersededAt: new Date(), contextExclusionReason: 'superseded_by_revision' });
    metrics.reset();
    const revoked = await prepare.execute(input as never);
    expect(canonicalQueries()).toHaveLength(1);
    expect(revoked.conversationContext).toBeUndefined();
    expect(revoked.history.map((m) => m.id)).toEqual([refs[1], refs[2]]);
    expect(revoked.history.some((m) => m.id === incoming.id)).toBe(false);
    expect(manualInputs).toHaveLength(0);
    await prepare.compactNow({ conversationId, backend: 'acp' });
    expect(manualInputs).toHaveLength(1);
    expect(manualInputs[0].existingCheckpoint).toBeNull();
    expect(manualInputs[0].messages.map((message: MessageEntity) => message.id)).toEqual([refs[1]]);
  } finally {
    await db.destroy();
  }
});
