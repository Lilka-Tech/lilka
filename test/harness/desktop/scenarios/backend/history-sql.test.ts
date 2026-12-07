import { afterEach } from 'bun:test';
import { ContextSourceOwner } from '@/server/lilka/messages/domain/services/context-source-owner';

const sourceOwners: ContextSourceOwner[] = [];
function sourceOwner() {
  const owner = new ContextSourceOwner();
  sourceOwners.push(owner);
  return owner;
}
afterEach(() => {
  for (const owner of sourceOwners.splice(0)) owner.close();
});

import { expect, test } from 'bun:test';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { DataSource, EntitySchema, getMetadataArgsStorage } from 'typeorm';
import { MessageEntity } from '@/server/lilka/messages/domain/entities/message.entity';
import { ConversationExportController } from '@/server/lilka/messages/inbound/routers/conversation-export.controller';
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
  const db = await new DataSource({ type: 'sqlite', database: path.join(root, 'history.db'), entities: [schema], synchronize: true }).initialize();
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
test('D05 SQL count, stable tied-date pages, excluded context and bounded durable detail', async () => {
  const f = await fixture();
  try {
    expect(await f.adapter.countUserMessages(f.conversationId)).toBe(500);
    expect(await f.adapter.countUserMessages(f.conversationId, f.rows[0].id)).toBe(499);
    expect((await f.adapter.findContextHistoryByConversationId(f.conversationId, sourceOwner())).length).toBe(10);
    const ids: string[] = [];
    let before;
    do {
      const page = await f.adapter.findHistoryPageByConversationId(f.conversationId, { before, limit: 100 });
      ids.unshift(...page.messages.map((row) => row.id));
      before = page.nextCursor ?? undefined;
    } while (before);
    expect(ids).toEqual(f.rows.map((row) => row.id));
    await expect(f.adapter.findHistoryPageByConversationId('other', { before: { id: f.rows[10].id, createdAt: '2026-10-21T10:00:00.000Z' } })).rejects.toThrow(
      'MESSAGE_HISTORY_CURSOR_MISSING',
    );
    const huge = '🔬日本語'.repeat(100000);
    await f.repo.update(f.rows[999].id, { content: huge, output: huge });
    const page = await f.adapter.findHistoryPageByConversationId(f.conversationId, { limit: 200 });
    expect(Buffer.byteLength(JSON.stringify(page))).toBeLessThan(1024 * 1024);
    expect(page.messages.at(-1)?.presentation?.detailAvailable).toBe(true);
    expect(page.messages.at(-1)?.content).toBe('Conteúdo disponível nos detalhes da mensagem.');
    await expect(f.adapter.findBoundedDetail(f.conversationId, f.rows[999].id)).rejects.toThrow('MESSAGE_DETAIL_REQUIRES_PAGING');
    let offset = 0;
    let recovered = '';
    do {
      const range = await f.adapter.getStoredFieldRange(f.conversationId, f.rows[999].id, 'output', offset, 16384);
      expect(Buffer.byteLength(range.text)).toBeLessThanOrEqual(16384);
      recovered += range.text;
      if (range.nextOffset === null) break;
      offset = range.nextOffset;
    } while (true);
    expect(recovered).toBe(huge);
    // Free-form scalar metadata must obey the same projection/detail/export budget as model output.
    await f.repo.update(f.rows[998].id, { authorName: 'name-'.repeat(100000) });
    const metadataPage = await f.adapter.findHistoryPageByConversationId(f.conversationId, { limit: 200 });
    const metadataStub = metadataPage.messages.find((message) => message.id === f.rows[998].id)!;
    expect(metadataStub.authorName).toBeNull();
    expect(metadataStub.presentation?.detailAvailable).toBe(true);
    expect(Buffer.byteLength(JSON.stringify(metadataPage))).toBeLessThan(1024 * 1024);
    await expect(f.adapter.findBoundedDetail(f.conversationId, f.rows[998].id)).rejects.toThrow('MESSAGE_DETAIL_REQUIRES_PAGING');
    await f.repo.update(f.rows[0].id, { authorName: 'N'.repeat(17 * 1024 * 1024) });
    const exportIterator = f.adapter.iterateDurableHistory(f.conversationId);
    await expect(exportIterator.next()).rejects.toThrow('MESSAGE_EXPORT_PAYLOAD_BUDGET');
    await f.repo.update(f.rows[0].id, { authorName: null });
    await f.repo.update(f.rows[1].id, { supersededAt: new Date() });
    expect(await f.adapter.hasSupersededMessages(f.conversationId, [f.rows[1].id])).toBe(true);
    expect((await f.adapter.findCanonicalHistoryByConversationId(f.conversationId, sourceOwner())).length).toBe(999);
  } finally {
    await f.db.destroy();
  }
});

test('D05 full history export streams all durable rows with redaction and releases abandoned download capacity', async () => {
  const f = await fixture();
  try {
    const secret = 'fixture-secret-value-only';
    await f.repo.update(f.rows[0].id, { content: `plain ${secret}`, providerMetadata: { token: secret } });
    const controller = new ConversationExportController(
      { findConversationMetadataById: async () => ({ id: f.conversationId, title: 'Fixture export', kind: 'agent' }) } as any,
      f.adapter,
    );
    const one = await controller.export(f.conversationId, 'json');
    const abandoned = await controller.export(f.conversationId, 'json');
    await expect(controller.export(f.conversationId, 'json')).rejects.toThrow('EXPORT_CAPACITY');
    abandoned.getStream().destroy();
    await new Promise((resolve) => setTimeout(resolve, 0));
    let output = '';
    for await (const chunk of one.getStream()) output += String(chunk);
    const parsed = JSON.parse(output);
    expect(parsed.messages.length).toBe(1000);
    expect(output).not.toContain(secret);
    expect(output).toContain('[REDACTED]');
    const md = await controller.export(f.conversationId, 'markdown');
    let markdown = '';
    for await (const chunk of md.getStream()) markdown += String(chunk);
    expect(markdown).toContain('body 999');
    expect(markdown).not.toContain(secret);
    const queryPlan = await f.db.query(
      'EXPLAIN QUERY PLAN SELECT id FROM message_entity WHERE conversationId=? AND contextExcluded=0 ORDER BY createdAt DESC,id DESC',
      [f.conversationId],
    );
    expect(queryPlan.some((row: any) => row.detail.includes('IDX_message_conversation_context_created'))).toBe(true);
  } finally {
    await f.db.destroy();
  }
});
