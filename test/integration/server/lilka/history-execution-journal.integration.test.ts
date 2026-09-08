import 'reflect-metadata';
import { expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { CurationBatchEntity } from '@/server/lilka/memories/domain/entities/curation-batch.entity';
import { HistoryService } from '@/server/lilka/memories/domain/services/history.service';
import { HistoryJournalInputSchema, HistoryJournalOutputSchema } from '@/server/lilka/memories/inbound/dtos/history.dto';

it('pages the owned batch journal and rejects foreign scope and account changes', async () => {
  const db = await new DataSource({ type: 'sqlite', database: ':memory:', entities: [CurationBatchEntity], synchronize: true }).initialize();
  try {
    await db.query('CREATE TABLE task_entity(id TEXT, projectId TEXT, userProfileId TEXT, triggerExecution TEXT)');
    await db.query('CREATE TABLE execution_trace_entity(id TEXT, projectId TEXT, principalId TEXT, taskId TEXT)');
    await db.query('CREATE TABLE trace_event_entity(id TEXT, traceId TEXT, sequence INTEGER, type TEXT, occurredAt TEXT, payload TEXT)');
    const principalId = randomUUID(),
      batchId = randomUUID(),
      taskId = randomUUID(),
      traceId = randomUUID();
    const authority = { principalId, batchId, target: { type: 'user', id: principalId } };
    await db
      .getRepository(CurationBatchEntity)
      .save({ id: batchId, batchKey: randomUUID(), purpose: 'chronicle', authority: authority as any, sources: [], state: 'completed' });
    await db.query('INSERT INTO task_entity VALUES (?,NULL,?,?)', [taskId, principalId, JSON.stringify({ curation: authority })]);
    await db.query('INSERT INTO execution_trace_entity VALUES (?,NULL,?,?)', [traceId, principalId, taskId]);
    for (let sequence = 1; sequence <= 52; sequence++)
      await db.query('INSERT INTO trace_event_entity VALUES (?,?,?,?,?,?)', [
        randomUUID(),
        traceId,
        sequence,
        'task.event',
        '2026-09-07 12:00:00',
        'PRIVATE_SENTINEL',
      ]);
    const service = new HistoryService(db, {} as any, {} as any);
    let currentPrincipal = principalId;
    service.principal = async () => currentPrincipal;
    service.assertProject = async () => {
      throw new Error('Project denied');
    };
    const first = await service.executionJournal({ batchId });
    expect(HistoryJournalOutputSchema.safeParse(first).success).toBe(true);
    expect(first.events).toHaveLength(50);
    expect(first.nextCursor).toEqual({ traceId, sequence: 50 });
    expect(JSON.stringify(first)).not.toContain('PRIVATE_SENTINEL');
    const second = await service.executionJournal({ batchId, cursor: first.nextCursor! });
    expect(second.events.map((event) => event.sequence)).toEqual([51, 52]);
    expect(second.nextCursor).toBeNull();
    currentPrincipal = randomUUID();
    await expect(service.executionJournal({ batchId })).rejects.toThrow('not found');
    currentPrincipal = principalId;
    await expect(service.executionJournal({ batchId, projectId: randomUUID() })).rejects.toThrow('Project denied');
    await db.query('UPDATE execution_trace_entity SET principalId = ?', [randomUUID()]);
    expect((await service.executionJournal({ batchId })).events).toHaveLength(0);
    await db.query('UPDATE execution_trace_entity SET principalId = ?', [principalId]);
    let principalReads = 0;
    service.principal = async () => (++principalReads === 1 ? principalId : randomUUID());
    await expect(service.executionJournal({ batchId })).rejects.toThrow('account changed');
    expect(HistoryJournalInputSchema.safeParse({ batchId, principalId }).success).toBe(false);
    expect(HistoryJournalInputSchema.safeParse({ batchId, cursor: { traceId, sequence: -1 } }).success).toBe(false);
    service.principal = async () => principalId;
    const projectId = randomUUID(),
      projectBatchId = randomUUID(),
      projectTaskId = randomUUID(),
      projectTraceId = randomUUID();
    const projectAuthority = { principalId, batchId: projectBatchId, target: { type: 'project', id: projectId } };
    await db
      .getRepository(CurationBatchEntity)
      .save({ id: projectBatchId, batchKey: randomUUID(), purpose: 'chronicle', authority: projectAuthority as any, sources: [], state: 'completed' });
    await db.query('INSERT INTO task_entity VALUES (?,?,?,?)', [projectTaskId, projectId, principalId, JSON.stringify({ curation: projectAuthority })]);
    await db.query('INSERT INTO execution_trace_entity VALUES (?,?,NULL,?)', [projectTraceId, projectId, projectTaskId]);
    await db.query('INSERT INTO trace_event_entity VALUES (?,?,?,?,?,?)', [
      randomUUID(),
      projectTraceId,
      1,
      'task.started',
      '2026-09-07 12:00:00',
      'PROJECT_PRIVATE_SENTINEL',
    ]);
    service.assertProject = async (id) => {
      if (id !== projectId) throw new Error('Project denied');
      return { id } as any;
    };
    const projectPage = await service.executionJournal({ batchId: projectBatchId, projectId });
    expect(projectPage.events.map((event) => event.taskId)).toEqual([projectTaskId]);
    expect(JSON.stringify(projectPage)).not.toContain('PROJECT_PRIVATE_SENTINEL');
    await expect(service.executionJournal({ batchId: projectBatchId })).rejects.toThrow('not found');
    await expect(service.executionJournal({ batchId, projectId })).rejects.toThrow('not found');
    let projectChecks = 0;
    service.assertProject = async (id) => {
      if (++projectChecks > 1) throw new Error('Project revoked');
      return { id } as any;
    };
    await expect(service.executionJournal({ batchId: projectBatchId, projectId })).rejects.toThrow('Project revoked');
  } finally {
    await db.destroy();
  }
});
