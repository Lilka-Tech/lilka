import 'reflect-metadata';
import { expect, it, mock } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { CurationBatchEntity } from '@/server/lilka/memories/domain/entities/curation-batch.entity';
import { MemoryCurationWriteEntity } from '@/server/lilka/memories/domain/entities/memory-curation-write.entity';
import { HistoryPolicySchema } from '@/server/lilka/memories/domain/history.types';
import { HistoryReassessmentService } from '@/server/lilka/memories/domain/services/history-reassessment.service';

it('bounds candidate pages and charges conflicting reads before provider access', async () => {
  const db = await new DataSource({
    type: 'sqlite',
    database: ':memory:',
    entities: [MemoryCurationWriteEntity, CurationBatchEntity],
    synchronize: true,
  }).initialize();
  try {
    const principalId = randomUUID(),
      taskId = randomUUID(),
      batchId = randomUUID(),
      content = 'x'.repeat(20_000);
    const write = await db.getRepository(MemoryCurationWriteEntity).save({
      taskId,
      triggerExecutionId: randomUUID(),
      backend: 'operational',
      scopeType: 'user',
      scopeId: principalId,
      operation: 'memory_write_page',
      requestHash: 'synthetic',
      request: { path: 'synthetic.md', body: content },
      status: 'completed',
    });
    const authority = {
      principalId,
      target: { type: 'user', id: principalId },
      batchId,
      policyVersion: 1,
      leaseToken: randomUUID(),
      reassessment: { deletionId: randomUUID(), writeId: write.id },
    };
    await db.getRepository(CurationBatchEntity).save({
      id: batchId,
      batchKey: batchId,
      purpose: 'memory',
      authority: authority as any,
      sources: [],
      state: 'running',
      leaseToken: authority.leaseToken,
      leaseUntil: new Date(Date.now() + 60_000),
    });
    let changed = false,
      revoked = false,
      revokeDuringRead = false;
    const callTool = mock(async (request: any) => {
      expect(request.access).toEqual(['read']);
      expect(request.name).toBe('memory_read_page');
      expect(request.args).toEqual({ path: 'synthetic.md' });
      await request.beforeCall();
      if (revokeDuringRead) revoked = true;
      return [{ type: 'text', text: JSON.stringify({ body: changed ? 'External update' : content }) }];
    });
    const gateway = { withStoreExclusive: async (_scope: unknown, callback: () => unknown) => callback(), callTool };
    const service = new HistoryReassessmentService(db, {} as any, {} as any, gateway as any);
    service.authorizeTask = async () => {
      if (revoked) throw new Error('Permission revoked');
      return { authority, batch: { sources: [{ id: randomUUID() }] }, policy: HistoryPolicySchema.parse({ maxReadCalls: 3 }) } as any;
    };
    await expect(service.readRecord(taskId, -1)).rejects.toThrow('offset');
    expect(callTool).not.toHaveBeenCalled();
    const first = await service.readRecord(taskId);
    expect(first).toEqual({ role: 'candidate-not-evidence', content: content.slice(0, 16000), nextOffset: 16000 });
    expect(await service.readRecord(taskId, 16000)).toEqual({ role: 'candidate-not-evidence', content: content.slice(16000), nextOffset: null });
    changed = true;
    await expect(service.readRecord(taskId)).rejects.toThrow('reconciliation');
    await expect(service.readRecord(taskId)).rejects.toThrow('budget exhausted');
    expect((await db.getRepository(CurationBatchEntity).findOneByOrFail({ id: batchId })).errorCode).toBe('CURATION_READ_BUDGET_EXHAUSTED');
    expect(callTool).toHaveBeenCalledTimes(3);
    changed = false;
    revokeDuringRead = true;
    await expect(service.readRecord(randomUUID())).rejects.toThrow('Permission revoked');
    expect(callTool).toHaveBeenCalledTimes(4);
  } finally {
    await db.destroy();
  }
});

it('withholds candidate content when its project, record or decision changes during provider access', async () => {
  const db = await new DataSource({
    type: 'sqlite',
    database: ':memory:',
    entities: [MemoryCurationWriteEntity, CurationBatchEntity],
    synchronize: true,
  }).initialize();
  try {
    const principalId = randomUUID(),
      projectId = randomUUID(),
      taskId = randomUUID(),
      batchId = randomUUID();
    const content = 'Synthetic project-only candidate';
    const write = await db.getRepository(MemoryCurationWriteEntity).save({
      taskId,
      triggerExecutionId: randomUUID(),
      backend: 'operational',
      scopeType: 'project',
      scopeId: projectId,
      operation: 'memory_write_page',
      requestHash: 'synthetic',
      request: { path: 'candidate.md', body: content },
      status: 'completed',
    });
    const authority = {
      principalId,
      target: { type: 'project', id: projectId },
      batchId,
      policyVersion: 1,
      leaseToken: randomUUID(),
      reassessment: { deletionId: randomUUID(), writeId: write.id },
    };
    let folder = '/synthetic/original',
      decision: unknown;
    let duringRead: () => Promise<void> = async () => {};
    const assertProject = mock(async (id: string, principal: string) => {
      expect(id).toBe(projectId);
      expect(principal).toBe(principalId);
      return { localFolderPath: folder };
    });
    const callTool = mock(async (request: any) => {
      expect(request.scope).toEqual({ type: 'project', id: projectId });
      expect(request.project.localFolderPath).toBe('/synthetic/original');
      expect(request.args).toEqual({ path: 'candidate.md' });
      await request.beforeCall();
      await duringRead();
      return [{ type: 'text', text: JSON.stringify({ body: content }) }];
    });
    const gateway = { withStoreExclusive: async (_scope: unknown, callback: () => unknown) => callback(), callTool };
    const service = new HistoryReassessmentService(db, {} as any, { assertProject } as any, gateway as any);
    const sources = [{ id: randomUUID() }];
    service.authorizeTask = async () => ({ authority, batch: { sources, reassessmentDecision: decision }, policy: HistoryPolicySchema.parse({}) }) as any;

    duringRead = async () => {
      folder = '/synthetic/replacement';
    };
    await expect(service.readRecord(taskId)).rejects.toThrow('project folder changed');
    folder = '/synthetic/original';
    duringRead = async () => {
      decision = { published: true };
    };
    await expect(service.readRecord(taskId)).rejects.toThrow('record access changed');
    decision = undefined;
    duringRead = async () => {
      await db.getRepository(MemoryCurationWriteEntity).update(write.id, { request: { path: 'candidate.md', body: 'Concurrent update' } });
    };
    await expect(service.readRecord(taskId)).rejects.toThrow('record changed');
    expect(callTool).toHaveBeenCalledTimes(3);
    const [usage] = await db.query('SELECT calls FROM history_curation_read_budget WHERE taskId = ?', [taskId]);
    expect(usage.calls).toBe(3);
  } finally {
    await db.destroy();
  }
});
