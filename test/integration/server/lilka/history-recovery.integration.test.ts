import 'reflect-metadata';
import { expect, it, mock } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { ChronicleEntity } from '@/server/lilka/memories/domain/entities/chronicle.entity';
import { CurationBatchEntity } from '@/server/lilka/memories/domain/entities/curation-batch.entity';
import { HistorySourceEntity } from '@/server/lilka/memories/domain/entities/history-source.entity';
import { MemoryCurationWriteEntity } from '@/server/lilka/memories/domain/entities/memory-curation-write.entity';
import { HistoryRecoveryService } from '@/server/lilka/memories/domain/services/history-recovery.service';

it('does not reconcile project history after its configured folder moved', async () => {
  const temporary = await mkdtemp(join(tmpdir(), 'history-recovery-folder-'));
  const db = await new DataSource({
    type: 'sqlite',
    database: ':memory:',
    entities: [CurationBatchEntity, HistorySourceEntity, MemoryCurationWriteEntity, ChronicleEntity],
    synchronize: true,
  }).initialize();
  try {
    const root = await realpath(temporary),
      previous = join(root, 'previous'),
      current = join(root, 'current');
    await mkdir(previous);
    await mkdir(current);
    const path = join(previous, 'document.txt');
    await writeFile(path, 'synthetic');
    const principalId = randomUUID(),
      projectId = randomUUID(),
      batchId = randomUUID();
    const source = await db.getRepository(HistorySourceEntity).save({
      principalId,
      projectId,
      deviceId: randomUUID(),
      sourceKey: randomUUID(),
      kind: 'computer-history',
      policyVersion: 1,
      hash: 'a'.repeat(64),
      observedAt: new Date(),
      localDate: '2026-09-08',
      textPath: 'synthetic',
      byteSize: 0,
      state: 'available',
    });
    await db.getRepository(CurationBatchEntity).save({
      id: batchId,
      batchKey: batchId,
      purpose: 'memory',
      authority: { principalId, target: { type: 'project', id: projectId }, batchId, policyVersion: 1, capturePolicyVersion: 1 },
      sources: [{ id: source.id, kind: source.kind, hash: source.hash, observedAt: source.observedAt.toISOString(), localDate: source.localDate }],
      state: 'unknown',
    });
    const callTool = mock(async () => {
      throw new Error('Must not access provider');
    });
    const service = new HistoryRecoveryService(
      db,
      {
        principal: async () => principalId,
        assertProject: async () => ({ id: projectId, localFolderPath: current }),
        setting: async () => ({ version: 1, policy: { enabled: true }, rules: [{ projectId, kind: 'folder', value: previous, authorized: true }] }),
        readSource: async () => ({ source, content: { canonicalPath: path } }),
      } as any,
      { callTool } as any,
    );
    await expect(service.retry(batchId)).rejects.toThrow('attribution revoked');
    expect(callTool).not.toHaveBeenCalled();
    expect((await db.getRepository(CurationBatchEntity).findOneByOrFail({ id: batchId })).state).toBe('unknown');
  } finally {
    await db.destroy();
    await rm(temporary, { recursive: true, force: true });
  }
});

it('reconciles uncertain writes without replaying them and rechecks consent after provider reads', async () => {
  const db = await new DataSource({
    type: 'sqlite',
    database: ':memory:',
    entities: [CurationBatchEntity, HistorySourceEntity, MemoryCurationWriteEntity, ChronicleEntity],
    synchronize: true,
  }).initialize();
  try {
    const principalId = randomUUID();
    let currentPrincipal = principalId;
    const setting = { version: 1, chroniclesEnabled: true, policy: { enabled: true } };
    const batchId = randomUUID();
    const batches = db.getRepository(CurationBatchEntity);
    const writes = db.getRepository(MemoryCurationWriteEntity);
    await batches.save({
      id: batchId,
      batchKey: batchId,
      purpose: 'memory',
      authority: { principalId, target: { type: 'user', id: principalId }, batchId, policyVersion: 1 },
      sources: [],
      state: 'unknown',
      attempts: 1,
    });
    const write = await writes.save({
      taskId: randomUUID(),
      triggerExecutionId: randomUUID(),
      backend: 'operational',
      scopeType: 'user',
      scopeId: principalId,
      batchId,
      operation: 'memory_write_page',
      requestHash: 'test',
      operationKey: 'test',
      request: { path: 'test', body: 'exact evidence' },
      sourceIds: [],
      status: 'unknown',
    });
    let body = 'prefix exact evidence suffix';
    let switchAccount = false;
    const callTool = mock(async () => {
      if (switchAccount) currentPrincipal = randomUUID();
      return [{ type: 'text', text: JSON.stringify({ body }) }];
    });
    const service = new HistoryRecoveryService(db, { principal: async () => currentPrincipal, setting: async () => setting } as any, { callTool } as any);
    const originalAuthority = (await batches.findOneByOrFail({ id: batchId })).authority;
    await batches.update(batchId, { authority: { ...originalAuthority, target: { type: 'user' as any, id: randomUUID() } } });
    await expect(service.retry(batchId)).rejects.toThrow('responsible principal');
    expect(callTool).not.toHaveBeenCalled();
    await batches.update(batchId, { authority: originalAuthority });
    await writes.update(write.id, { scopeId: randomUUID() });
    await expect(service.retry(batchId)).rejects.toThrow('write scope');
    expect(callTool).not.toHaveBeenCalled();
    await writes.update(write.id, { scopeId: principalId, backend: 'investigative' });
    await expect(service.retry(batchId)).rejects.toThrow('Provider reconciliation');
    expect(callTool).not.toHaveBeenCalled();
    await writes.update(write.id, { backend: 'operational' });
    await expect(service.retry(batchId)).rejects.toThrow('does not prove');
    expect((await writes.findOneByOrFail({ id: write.id })).status).toBe('unknown');
    body = 'exact evidence';
    switchAccount = true;
    await expect(service.retry(batchId)).rejects.toThrow('principal changed');
    expect((await batches.findOneByOrFail({ id: batchId })).state).toBe('unknown');
    currentPrincipal = principalId;
    switchAccount = false;
    await service.retry(batchId);
    expect((await writes.findOneByOrFail({ id: write.id })).status).toBe('completed');
    expect((await batches.findOneByOrFail({ id: batchId })).state).toBe('pending');
    expect(callTool.mock.calls.every(([input]: any) => input.name === 'memory_read_page' && input.access.join() === 'read')).toBe(true);
    await batches.update(batchId, { state: 'unknown' });
    setting.version = 2;
    await expect(service.retry(batchId)).rejects.toThrow('Policy changed');
    expect(callTool).toHaveBeenCalledTimes(3);
    setting.version = 1;
    await writes.update(write.id, { status: 'unknown' });
    callTool.mockImplementationOnce(async () => {
      throw new Error('private-screen-secret');
    });
    await expect(service.retry(batchId)).rejects.toThrow('Private provider reconciliation failed');
    expect((await writes.findOneByOrFail({ id: write.id })).status).toBe('unknown');
    const source = await db.getRepository(HistorySourceEntity).save({
      principalId,
      deviceId: randomUUID(),
      sourceKey: randomUUID(),
      kind: 'conversation',
      policyVersion: 1,
      hash: 'a'.repeat(64),
      observedAt: new Date(),
      localDate: '2026-09-07',
      textPath: 'unused',
      byteSize: 0,
      state: 'available',
    });
    const chronicleBatchId = randomUUID();
    const reference = {
      id: source.id,
      kind: 'conversation' as const,
      hash: source.hash,
      observedAt: source.observedAt.toISOString(),
      localDate: source.localDate,
    };
    await batches.save({
      id: chronicleBatchId,
      batchKey: chronicleBatchId,
      purpose: 'chronicle',
      authority: { principalId, target: { type: 'user', id: principalId }, batchId: chronicleBatchId, policyVersion: 1 },
      sources: [reference],
      state: 'unknown',
    });
    expect((await service.retry(chronicleBatchId)).reconciled).toBe(false);
    await batches.update(chronicleBatchId, { state: 'unknown' });
    await db.getRepository(ChronicleEntity).save({
      scopeType: 'user' as any,
      scopeId: principalId,
      localDate: source.localDate,
      revision: 1,
      summary: 'Published before interruption',
      sources: [reference],
      batchId: chronicleBatchId,
      taskId: randomUUID(),
      agencyVersion: 'test',
      promptVersion: 'test',
    });
    expect((await service.retry(chronicleBatchId)).reconciled).toBe(true);
    expect((await batches.findOneByOrFail({ id: chronicleBatchId })).errorCode).toBe('PUBLICATION_RECONCILED_AFTER_INTERRUPTION');
    expect(callTool).toHaveBeenCalledTimes(4);
    let providerRead = false;
    let callbackType = '';
    callTool.mockImplementationOnce(async (input: any) => {
      // The request has entered the gateway queue; ownership changes before
      // its turn. No evidence may be read under the earlier check.
      currentPrincipal = randomUUID();
      callbackType = typeof input.beforeCall;
      await input.beforeCall();
      providerRead = true;
      return [{ type: 'text', text: JSON.stringify({ body: 'exact evidence' }) }];
    });
    await expect(service.retry(batchId)).rejects.toThrow('Private provider reconciliation failed');
    expect(callbackType).toBe('function');
    expect(providerRead).toBe(false);
    expect((await writes.findOneByOrFail({ id: write.id })).status).toBe('unknown');
    currentPrincipal = principalId;
    await batches.update(batchId, { sources: [reference] });
    callTool.mockImplementationOnce(async () => {
      // Retention may run while the provider is answering. Its successful
      // response must not revive authorization for evidence that has expired.
      await db.getRepository(HistorySourceEntity).update(source.id, { state: 'expired' });
      return [{ type: 'text', text: JSON.stringify({ body: 'exact evidence' }) }];
    });
    await expect(service.retry(batchId)).rejects.toThrow('evidence is no longer available');
    expect((await writes.findOneByOrFail({ id: write.id })).status).toBe('unknown');
    expect((await batches.findOneByOrFail({ id: batchId })).state).toBe('unknown');
    const callsAfterExpiry = callTool.mock.calls.length;
    await expect(service.retry(batchId)).rejects.toThrow('evidence is no longer available');
    expect(callTool.mock.calls.length).toBe(callsAfterExpiry);
  } finally {
    await db.destroy();
  }
});
