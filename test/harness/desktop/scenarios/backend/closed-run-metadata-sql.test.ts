import { expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DataSource, EntitySchema, getMetadataArgsStorage } from 'typeorm';
import { ConversationGenerationRunEntity } from '@/server/lilka/messages/domain/entities/conversation-generation-run.entity';
import { ConversationGenerationRunRepositoryAdapter } from '@/server/lilka/messages/outbound/adapters/conversation-generation-run.repository.adapter';

const logger = { info() {}, debug() {}, warn() {}, error() {} };
test('actual TypeORM run metadata never hydrates legacy closed trace/observations and keeps pending input schema', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'closed-metadata-'));
  const columns = Object.fromEntries(
    getMetadataArgsStorage()
      .columns.filter((column) => column.target === ConversationGenerationRunEntity)
      .map((column) => [
        column.propertyName,
        { ...column.options, ...(column.mode === 'createDate' ? { createDate: true } : {}), ...(column.mode === 'updateDate' ? { updateDate: true } : {}) },
      ]),
  );
  const schema = new EntitySchema({
    name: 'ConversationGenerationRunEntity',
    target: ConversationGenerationRunEntity,
    tableName: 'conversation_generation_run_entity',
    columns: columns as any,
  });
  const db = await new DataSource({ type: 'sqlite', database: path.join(directory, 'runs.sqlite'), entities: [schema], synchronize: true }).initialize();
  try {
    const repo = db.getRepository(ConversationGenerationRunEntity),
      adapter = new ConversationGenerationRunRepositoryAdapter(repo, logger as any);
    const id = crypto.randomUUID(),
      conversationId = crypto.randomUUID();
    await repo.save({
      id,
      conversationId,
      agentId: crypto.randomUUID(),
      executorKind: 'closed',
      status: 'completed',
      startedAt: new Date().toISOString(),
      closedTrace: [{ outcome: 'x'.repeat(1024 * 1024) }],
      closedCheckpoint: { observations: [{ value: 'y'.repeat(1024 * 1024) }] },
      error: 'z'.repeat(1024 * 1024),
    });
    const actual = await adapter.findLatestMetadataByConversationId(conversationId as any);
    expect(actual?.id).toBe(id);
    expect(actual?.closedTrace).toEqual([]);
    expect(actual?.closedCheckpoint).toBeNull();
    expect(actual?.error).toContain('CLOSED_DIAGNOSTIC_OVERSIZE');
    expect(JSON.stringify(actual).length).toBeLessThan(4096);
    const schemaInput = { type: 'object', properties: { name: { type: 'string' } }, required: ['name'] };
    await repo.update(id, {
      status: 'waiting_input',
      closedCheckpoint: { requestId: 'r1', version: 3, schema: schemaInput, observations: [{ value: 'y'.repeat(300000) }] },
    });
    const waiting = await adapter.findActiveMetadataByConversationId(conversationId as any);
    expect(waiting?.closedCheckpoint).toEqual({ requestId: 'r1', version: 3, schema: schemaInput });
    expect(JSON.stringify(waiting).length).toBeLessThan(4096);
    const resume = await adapter.findClosedResumeById(id as any);
    expect((resume?.closedCheckpoint as any).observations[0].value.length).toBe(300000);
    await repo.update(id, { closedCheckpoint: { observations: [{ value: 'x'.repeat(1048576) }] } });
    await expect(adapter.findClosedResumeById(id as any)).rejects.toThrow('CLOSED_EXECUTION_CAPACITY_EXCEEDED');
    const byId = await adapter.findMetadataById(id as any);
    expect(byId?.id).toBe(id);
    expect(byId?.closedTrace).toEqual([]);
  } finally {
    await db.destroy();
    await rm(directory, { recursive: true, force: true });
  }
});
