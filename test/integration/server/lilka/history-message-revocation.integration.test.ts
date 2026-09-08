import 'reflect-metadata';
import { expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { DataSource, EntitySchema } from 'typeorm';
import { MessageEntity } from '@/server/lilka/messages/domain/entities/message.entity';
import { MessagesRepositoryAdapter } from '@/server/lilka/messages/outbound/adapters/messages.repository.adapter';

it('rejects late task message writes and updates after curation revocation without blocking ordinary messages', async () => {
  // Minimal message mapping retains real repository writes and SQLite transactions.
  const mapping = new EntitySchema({
    name: 'MessageEntity',
    target: MessageEntity,
    columns: {
      id: { type: String, primary: true, generated: 'uuid' },
      taskId: { type: String, nullable: true },
      content: { type: 'simple-json' },
    },
  });
  const db = await new DataSource({ type: 'sqlite', database: ':memory:', entities: [mapping], synchronize: true }).initialize();
  try {
    await db.query('CREATE TABLE task_entity (id TEXT, triggerExecution TEXT)');
    await db.query('CREATE TABLE curation_batch_entity (id TEXT, authority TEXT, state TEXT)');
    const taskId = randomUUID(),
      principalId = randomUUID(),
      batchId = randomUUID();
    const authority = { batchId, principalId, target: { type: 'user', id: principalId } };
    await db.query('INSERT INTO task_entity VALUES (?,?)', [taskId, JSON.stringify({ curation: authority })]);
    await db.query('INSERT INTO curation_batch_entity VALUES (?,?,?)', [batchId, JSON.stringify(authority), 'running']);
    const repository = db.getRepository(MessageEntity);
    const adapter = new MessagesRepositoryAdapter(repository, { info() {} } as any);
    const existing = await repository.save({ taskId, content: 'original synthetic evidence' });
    await adapter.updateMessage(existing.id, { content: 'authorized update' });
    await db.query('UPDATE curation_batch_entity SET state = ?', ['cancelled']);
    await expect(adapter.createUserTaskMessage(taskId, null, [])).rejects.toThrow('revoked');
    await expect(adapter.createAssistantTaskMessage(taskId, null, { text: 'late', streamParts: [] } as any)).rejects.toThrow('revoked');
    await expect(adapter.updateMessage(existing.id, { content: 'late', taskId: null })).rejects.toThrow('revoked');
    expect((await repository.findOneByOrFail({ id: existing.id })).content).toBe('authorized update');
    const ordinary = await repository.save({ content: 'ordinary conversation' });
    await adapter.updateMessage(ordinary.id, { content: 'ordinary update' });
    expect((await repository.findOneByOrFail({ id: ordinary.id })).content).toBe('ordinary update');
    await expect(adapter.updateMessage(ordinary.id, { taskId, content: 'scope reassignment' })).rejects.toThrow('revoked');
    expect(await repository.count()).toBe(2);
  } finally {
    await db.destroy();
  }
});
