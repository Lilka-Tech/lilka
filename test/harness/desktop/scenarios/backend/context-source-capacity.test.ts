import { expect, test } from 'bun:test';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { DataSource, EntitySchema, getMetadataArgsStorage } from 'typeorm';
import { MessageEntity } from '@/server/lilka/messages/domain/entities/message.entity';
import { ContextSourceOwner } from '@/server/lilka/messages/domain/services/context-source-owner';
import { ConversationExportController } from '@/server/lilka/messages/inbound/routers/conversation-export.controller';
import { ContextCheckpointService } from '@/server/lilka/messages/journal/application/services/context-checkpoint.service';
import { ContextCheckpointEntity } from '@/server/lilka/messages/journal/domain/entities/context-checkpoint.entity';
import { ContextCheckpointPointerEntity } from '@/server/lilka/messages/journal/domain/entities/context-checkpoint-pointer.entity';
import { MessagesRepositoryAdapter } from '@/server/lilka/messages/outbound/adapters/messages.repository.adapter';

const silent = { info() {}, debug() {}, warn() {} } as any;
async function fixture() {
  if (!process.env.LILKA_HARNESS_RUN_ID || !process.env.LILKA_DATA_DIR) throw new Error('PRIVATE_HARNESS_REQUIRED');
  const root = path.join(process.env.LILKA_DATA_DIR, `history-${crypto.randomUUID()}`);
  await mkdir(root, { recursive: true });
  const columns = Object.fromEntries(
    getMetadataArgsStorage()
      .columns.filter((column) => column.target === MessageEntity)
      .map((column) => [column.propertyName, { ...column.options, ...(column.mode === 'createDate' ? { createDate: true } : {}) }]),
  );
  const schema = new EntitySchema<MessageEntity>({
    name: 'MessageEntity',
    target: MessageEntity,
    tableName: 'message_entity',
    columns: columns as any,
    indices: [
      { name: 'IDX_message_conversation_created_id', columns: ['conversationId', 'createdAt', 'id'] },
      { name: 'IDX_message_task_created_id', columns: ['taskId', 'createdAt', 'id'] },
      { name: 'IDX_message_conversation_context_created', columns: ['conversationId', 'contextExcluded', 'createdAt', 'id'] },
    ],
  } as any);
  const db = await new DataSource({
    type: 'sqlite',
    database: path.join(root, 'history.db'),
    entities: [schema, ContextCheckpointEntity, ContextCheckpointPointerEntity],
    synchronize: true,
  }).initialize();
  const repo = db.getRepository(MessageEntity);
  const adapter = new MessagesRepositoryAdapter(repo, silent);
  const conversationId = '10000000-0000-4000-8000-000000000001';
  const rows = Array.from({ length: 1000 }, (_, i) => ({
    id: `20000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
    conversationId,
    role: i % 2 ? 'assistant' : 'user',
    content: JSON.stringify(`body ${i}`),
    createdAt: '2026-10-21 10:00:00.000',
    contextExcluded: i < 990 ? 1 : 0,
  }));
  await db.transaction(async (manager) => {
    for (const row of rows)
      await manager.query('INSERT INTO message_entity(id,conversationId,role,content,createdAt,contextExcluded) VALUES (?,?,?,?,?,?)', Object.values(row));
  });
  return { db, repo, adapter, rows, conversationId };
}
test('context capacity rejects before entity hydration and keeps canonical source unchanged', async () => {
  const f = await fixture();
  const owner = new ContextSourceOwner();
  try {
    // JSON.parse would throw if TypeORM hydrated this body before SQL admission.
    await f.db.query('UPDATE message_entity SET content=?,output=? WHERE id=?', ['not-json-' + '界'.repeat(1500000), 'x'.repeat(5000000), f.rows[999].id]);
    for (const read of [
      () => f.adapter.findContextHistoryByConversationId(f.conversationId, owner),
      () => f.adapter.findCanonicalHistoryByConversationId(f.conversationId, owner),
      () => f.adapter.findHistoryByConversationId(f.conversationId, owner),
    ])
      await expect(read()).rejects.toThrow('CONTEXT_SOURCE_CAPACITY');
    const [row] = await f.db.query('SELECT length(output) bytes,contextExcluded FROM message_entity WHERE id=?', [f.rows[999].id]);
    expect(row).toEqual({ bytes: 5000000, contextExcluded: 0 });
  } finally {
    owner.close();
    await f.db.destroy();
  }
});
test('bounded source preserves active/canonical/all semantics and tied-date order', async () => {
  const f = await fixture();
  const owner = new ContextSourceOwner();
  try {
    await f.repo.update(f.rows[995].id, { supersededAt: new Date(), contextExclusionReason: 'superseded_by_revision' });
    const active = await f.adapter.findContextHistoryByConversationId(f.conversationId, owner);
    const canonical = await f.adapter.findCanonicalHistoryByConversationId(f.conversationId, owner);
    const all = await f.adapter.findHistoryByConversationId(f.conversationId, owner);
    expect(active.map((row) => row.id)).toEqual(f.rows.slice(990).map((row) => row.id));
    expect(canonical.map((row) => row.id)).toEqual(f.rows.filter((_, index) => index !== 995).map((row) => row.id));
    expect(all.map((row) => row.id)).toEqual(f.rows.map((row) => row.id));
  } finally {
    owner.close();
    await f.db.destroy();
  }
});

test('checkpoint summary and sourceReferences are admitted in SQL before JSON decode', async () => {
  const f = await fixture(),
    owner = new ContextSourceOwner();
  try {
    const checkpoint = await f.db.getRepository(ContextCheckpointEntity).save({
      ownerType: 'conversation',
      ownerId: f.conversationId,
      version: 1,
      idempotencyKey: 'fixture',
      reason: 'fixture',
      status: 'completed',
      sourceReferences: [],
      retainedSourceReferences: [],
      summary: 'unchanged',
    });
    await f.db.getRepository(ContextCheckpointPointerEntity).save({
      ownerKey: `conversation:${f.conversationId}`,
      ownerType: 'conversation',
      ownerId: f.conversationId,
      activeCheckpointId: checkpoint.id,
      activeVersion: 1,
    });
    await f.db.query('UPDATE context_checkpoint_entity SET sourceReferences=? WHERE id=?', ['invalid-json' + 'x'.repeat(9 * 1024 * 1024), checkpoint.id]);
    const service = new ContextCheckpointService(
      silent,
      f.db,
      f.db.getRepository(ContextCheckpointEntity),
      f.db.getRepository(ContextCheckpointPointerEntity),
      {} as never,
    );
    await expect(service.findActiveBounded('conversation', f.conversationId, owner)).rejects.toThrow('CONTEXT_SOURCE_CAPACITY');
    expect((await f.db.query('SELECT summary FROM context_checkpoint_entity WHERE id=?', [checkpoint.id]))[0].summary).toBe('unchanged');
  } finally {
    owner.close();
    await f.db.destroy();
  }
});

test('oversized legacy diagnostic VARCHAR is charged before entity hydration too', async () => {
  const f = await fixture(),
    owner = new ContextSourceOwner();
  try {
    await f.db.query('UPDATE message_entity SET executionId=? WHERE id=?', ['x'.repeat(9 * 1024 * 1024), f.rows[999].id]);
    await expect(f.adapter.findContextHistoryByConversationId(f.conversationId, owner)).rejects.toThrow('CONTEXT_SOURCE_CAPACITY');
  } finally {
    owner.close();
    await f.db.destroy();
  }
});
