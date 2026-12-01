import { expect, test } from 'bun:test';
import path from 'node:path';
import { EntitySchema } from 'typeorm';
import { initializeLilkaDataSource } from '@/server/lilka/bootstrap/initialize-lilka-data-source';
import { ConversationLinkedTaskService } from '@/server/lilka/conversations/domain/services/conversation-linked-task.service';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import { QueryMetrics } from './data-baseline';

test('linked task scans bounded projections across pages, prioritizes exact before prefix and never hydrates giant outputs', async () => {
  if (!process.env.LILKA_HARNESS_RUN_ID || !process.env.LILKA_DATA_DIR) throw new Error('PRIVATE_HARNESS_REQUIRED');
  const metrics = new QueryMetrics();
  const schema = new EntitySchema({
    name: 'TaskEntity',
    target: TaskEntity,
    tableName: 'task_entity',
    columns: {
      id: { type: String, primary: true },
      agencyId: { type: String },
      input: { type: 'text', nullable: true },
      output: { type: 'text', nullable: true },
      createdAt: { type: 'datetime' },
    },
  });
  const db = await initializeLilkaDataSource({
    type: 'sqlite',
    database: path.join(process.env.LILKA_DATA_DIR, 'linked-task.sqlite'),
    entities: [schema],
    synchronize: true,
    logging: ['query'],
    logger: metrics,
  });
  try {
    const repo = db.getRepository(TaskEntity);
    const date = new Date('2026-01-01T12:00:00Z');
    // 201 identical timestamps exercise the id tie-break cursor, without retaining output data.
    for (let i = 0; i < 201; i++)
      await repo.insert({
        id: String(i).padStart(4, '0'),
        agencyId: 'agency',
        input: i === 0 ? '\u2003target\u00a0' : `unrelated ${i}`,
        output: 'X'.repeat(65536),
        createdAt: date,
      });
    await repo.insert({
      id: '9999',
      agencyId: 'agency',
      input: 'target longer ' + 'Z'.repeat(1024 * 1024),
      output: 'Y'.repeat(4 * 1024 * 1024),
      createdAt: date,
    });
    let linked: string | undefined;
    const service = new ConversationLinkedTaskService(
      {
        updateConversation: async (_id: unknown, update: { linkedTaskId: string }) => {
          linked = update.linkedTaskId;
          return update;
        },
      } as never,
      repo,
    );
    const conversation = { id: 'conversation', kind: ConversationKind.AGENCY, targetId: 'agency', title: 'target', createdAt: date };
    metrics.reset();
    await service.ensureLinkedTask(conversation as never);
    expect(linked).toBe('0000');
    const selects = metrics.queries.filter((q) => /^SELECT/i.test(q));
    expect(selects).toHaveLength(2);
    expect(selects.every((q) => !q.includes('"output"') && q.includes('substr(') && q.includes('LIMIT 200'))).toBe(true);
    conversation.title = 'target longer';
    await service.ensureLinkedTask(conversation as never);
    expect(linked).toBe('9999');
    conversation.title = 'missing';
    await service.ensureLinkedTask(conversation as never);
    expect(linked).toBe('9999');
    // Projection must not trim a truncation boundary and mistake a long input for a short exact title.
    await repo.insert({ id: 'zzzz', agencyId: 'agency', input: 'target' + ' '.repeat(70) + 'end', createdAt: date });
    conversation.title = 'target';
    await service.ensureLinkedTask(conversation as never);
    expect(linked).toBe('0000');
    await repo.insert({ id: 'future', agencyId: 'agency', input: 'unrelated future', createdAt: new Date(date.getTime() + 2 * 60 * 60 * 1000) });
    conversation.title = 'no match at all';
    await service.ensureLinkedTask(conversation as never);
    expect(linked).toBe('zzzz'); // near creation time wins over the newest task, including non-UTC local environments.
  } finally {
    await db.destroy();
  }
});
