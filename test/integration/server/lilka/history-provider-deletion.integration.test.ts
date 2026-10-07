import 'reflect-metadata';
import { expect, it, mock } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { McpError } from '@modelcontextprotocol/sdk/types.js';
import { DataSource, IsNull } from 'typeorm';
import { HistoryDeletionEntity } from '@/server/lilka/memories/domain/entities/history-deletion.entity';
import { HistorySourceEntity } from '@/server/lilka/memories/domain/entities/history-source.entity';
import { MemoryCurationWriteEntity } from '@/server/lilka/memories/domain/entities/memory-curation-write.entity';
import { MemoryBackendKind, MemoryStoreScopeType } from '@/server/lilka/memories/domain/memory-runtime.types';
import { HistoryProviderDeletionService } from '@/server/lilka/memories/domain/services/history-provider-deletion.service';
import { MemoryMcpToolPolicyService } from '@/server/lilka/memories/domain/services/memory-mcp-tool-policy.service';
import { NativeMemoryProjectionService } from '@/server/lilka/memories/domain/services/native-memory-projection.service';
import { NativeMemoryStoreService } from '@/server/lilka/memories/domain/services/native-memory-store.service';
import { ScopedMemoryMcpGateway } from '@/server/lilka/memories/domain/services/scoped-memory-mcp-gateway.service';

it('does not publish checkpoint evidence from a mutated shared project location', async () => {
  const db = await new DataSource({
    type: 'sqlite',
    database: ':memory:',
    synchronize: true,
    entities: [HistoryDeletionEntity, MemoryCurationWriteEntity],
  }).initialize();
  try {
    const principalId = randomUUID(),
      projectId = randomUUID();
    const write = await db.getRepository(MemoryCurationWriteEntity).save({
      taskId: randomUUID(),
      triggerExecutionId: randomUUID(),
      backend: MemoryBackendKind.OPERATIONAL,
      scopeType: MemoryStoreScopeType.PROJECT,
      scopeId: projectId,
      operation: 'memory_write_page',
      requestHash: randomUUID(),
      request: { path: 'fact.md', body: 'Synthetic' },
      sourceIds: [],
      status: 'completed',
    });
    const repo = db.getRepository(HistoryDeletionEntity);
    const operation = await repo.save({
      principalId,
      requestKey: randomUUID(),
      sourceIds: [],
      chronicleIds: [],
      batchIds: [],
      state: 'provider-pending',
      providerOperations: [
        {
          writeId: write.id,
          backend: write.backend,
          scopeType: write.scopeType,
          scopeId: projectId,
          removedSourceIds: [],
          retainedSourceIds: [],
          action: 'reassess',
          state: 'reassessed',
          residuals: 'not-inspected',
        },
      ],
    });
    const shared = { id: projectId, localFolderPath: '/synthetic/original' };
    let authorizedInspection = false;
    const service = new HistoryProviderDeletionService(
      db,
      {
        status: (id: string) => repo.findOneByOrFail({ id, principalId }),
      } as any,
      { assertProject: async () => shared } as any,
      {
        inspectOperationalCheckpoint: async (_input: unknown, _record: unknown, authorize: () => Promise<void>) => {
          shared.localFolderPath = '/synthetic/changed';
          await authorize();
          authorizedInspection = true;
          return {
            state: 'present',
            checkpoint: 'a'.repeat(40),
            commits: 1,
            objects: 1,
          };
        },
      } as any,
    );
    const result = await service.reconcileRecords(operation.id);
    expect(authorizedInspection).toBe(false);
    expect(result.providerOperations[0].checkpointEvidence).toBeUndefined();
    expect(result.providerOperations[0].residuals).toBe('not-inspected');
    expect(result.state).toBe('provider-pending');
  } finally {
    await db.destroy();
  }
});

for (const action of ['remove', 'reassess'] as const)
  it(`persists ${action} checkpoint residue without treating later incomplete coverage as erasure`, async () => {
    const db = await new DataSource({
      type: 'sqlite',
      database: ':memory:',
      synchronize: true,
      entities: [HistoryDeletionEntity, MemoryCurationWriteEntity],
    }).initialize();
    try {
      const principalId = randomUUID();
      const write = await db.getRepository(MemoryCurationWriteEntity).save({
        taskId: randomUUID(),
        triggerExecutionId: randomUUID(),
        backend: MemoryBackendKind.OPERATIONAL,
        scopeType: MemoryStoreScopeType.USER,
        scopeId: principalId,
        operation: 'memory_write_page',
        requestHash: randomUUID(),
        request: { path: 'fact.md', body: 'Synthetic old fact' },
        sourceIds: [],
        status: 'completed',
      });
      const repo = db.getRepository(HistoryDeletionEntity);
      const operation = await repo.save(
        repo.create({
          principalId,
          requestKey: randomUUID(),
          sourceIds: [],
          chronicleIds: [],
          batchIds: [],
          state: 'provider-pending',
          providerOperations: [
            {
              writeId: write.id,
              backend: write.backend,
              scopeType: write.scopeType,
              scopeId: principalId,
              removedSourceIds: [],
              retainedSourceIds: [],
              action,
              state: action === 'remove' ? 'logical-removed' : 'reassessed',
              residuals: 'not-inspected',
            },
          ],
        }),
      );
      let state = 'present';
      const inspect = mock(async (input: any, record: any, authorize: () => Promise<void>) => {
        expect(input.scope.id).toBe(principalId);
        expect(record).toEqual({
          path: 'fact.md',
          body: 'Synthetic old fact',
        });
        await authorize();
        return {
          state,
          checkpoint: state === 'present' ? 'a'.repeat(40) : undefined,
          commits: 2,
          objects: 12,
        };
      });
      const service = new HistoryProviderDeletionService(
        db,
        {
          status: (id: string) => repo.findOneByOrFail({ id, principalId }),
        } as any,
        {} as any,
        {
          inspectOperationalCheckpoint: inspect,
          withStoreExclusive: (_input: unknown, work: () => Promise<unknown>) => work(),
          callTool: async () => {
            throw new McpError(
              -32603,
              `page fact.md not found in resolved scope lilka/${principalId} — this scope was auto-resolved from the active project; pass explicit workspace+project if this is a parallel multi-project session where the write may have landed in a different scope`,
            );
          },
        } as any,
      );
      expect((await service.reconcileRecords(operation.id)).providerOperations[0]?.residuals).toBe('present');
      state = 'unknown';
      const next = await service.reconcileRecords(operation.id);
      expect(next.providerOperations[0]?.residuals).toBe('present');
      expect(next.providerOperations[0]?.checkpointEvidence).toMatchObject({
        checkpoint: 'a'.repeat(40),
        commits: 2,
        objects: 12,
      });
      expect(next.providerOperations[0]?.checkpointEvidence?.inspectedAt).toBeDefined();
      expect(next.providerOperations[0]?.state).toBe(action === 'remove' ? 'logical-removed' : 'reassessed');
      expect(next.state).toBe('provider-pending');
      expect(inspect).toHaveBeenCalledTimes(2);
    } finally {
      await db.destroy();
    }
  });

it('requeues an unknown deletion only after observing the exact original and rechecks before deleting', async () => {
  const db = await new DataSource({
    type: 'sqlite',
    database: ':memory:',
    synchronize: true,
    entities: [HistoryDeletionEntity, MemoryCurationWriteEntity],
  }).initialize();
  try {
    const principalId = randomUUID();
    const sourceId = randomUUID();
    const write = await db.getRepository(MemoryCurationWriteEntity).save({
      taskId: randomUUID(),
      triggerExecutionId: randomUUID(),
      backend: MemoryBackendKind.OPERATIONAL,
      scopeType: MemoryStoreScopeType.USER,
      scopeId: principalId,
      operation: 'memory_write_page',
      requestHash: randomUUID(),
      request: { path: 'fact.md', body: 'Original fact' },
      sourceIds: [sourceId],
      status: 'completed',
    });
    const repo = db.getRepository(HistoryDeletionEntity);
    const operation = await repo.save(
      repo.create({
        principalId,
        requestKey: randomUUID(),
        sourceIds: [sourceId],
        chronicleIds: [],
        batchIds: [],
        state: 'provider-pending',
        providerOperations: [
          {
            writeId: write.id,
            backend: write.backend,
            scopeType: write.scopeType,
            scopeId: principalId,
            removedSourceIds: [sourceId],
            retainedSourceIds: [],
            action: 'remove',
            state: 'unknown',
            residuals: 'not-inspected',
          },
        ],
      }),
    );
    let body = 'Original fact';
    const deleteCalls: string[] = [];
    const callTool = async (input: any) => {
      if (input.name === 'memory_read_page') return { body };
      deleteCalls.push(input.name);
      return {};
    };
    const service = new HistoryProviderDeletionService(
      db,
      {
        status: (id: string) => repo.findOneByOrFail({ id, principalId }),
      } as any,
      {} as any,
      {
        callTool,
        withStoreExclusive: (_input: unknown, work: () => Promise<unknown>) => work(),
      } as any,
    );
    expect((await service.reconcileRecords(operation.id)).providerOperations[0]?.state).toBe('pending');
    expect(deleteCalls).toEqual([]);
    body = 'Changed independently';
    expect((await service.removeRecords(operation.id)).providerOperations[0]?.state).toBe('unknown');
    expect(deleteCalls).toEqual([]);
    expect((await service.reconcileRecords(operation.id)).providerOperations[0]?.state).toBe('unknown');
    body = 'Original fact';
    expect((await service.reconcileRecords(operation.id)).providerOperations[0]?.state).toBe('pending');
    expect((await service.removeRecords(operation.id)).providerOperations[0]?.state).toBe('logical-removed');
    expect(deleteCalls).toEqual(['memory_delete_page']);
  } finally {
    await db.destroy();
  }
});

it('persists WAL uncertainty before cleanup and resumes without claiming complete provider erasure', async () => {
  const db = await new DataSource({
    type: 'sqlite',
    database: ':memory:',
    synchronize: true,
    entities: [HistoryDeletionEntity, MemoryCurationWriteEntity],
  }).initialize();
  try {
    const principalId = randomUUID();
    const sourceId = randomUUID();
    const write = await db.getRepository(MemoryCurationWriteEntity).save({
      taskId: randomUUID(),
      triggerExecutionId: randomUUID(),
      backend: MemoryBackendKind.INVESTIGATIVE,
      scopeType: MemoryStoreScopeType.USER,
      scopeId: principalId,
      operation: 'mempalace_add_drawer',
      requestHash: randomUUID(),
      request: { wing: 'fixture', room: 'room', content: 'Synthetic fact' },
      sourceIds: [sourceId],
      status: 'completed',
    });
    const repo = db.getRepository(HistoryDeletionEntity);
    const operation = await repo.save(
      repo.create({
        principalId,
        requestKey: randomUUID(),
        sourceIds: [sourceId],
        chronicleIds: [],
        batchIds: [],
        state: 'provider-pending',
        providerOperations: [
          {
            writeId: write.id,
            backend: write.backend,
            scopeType: write.scopeType,
            scopeId: principalId,
            removedSourceIds: [],
            retainedSourceIds: [],
            action: 'remove',
            state: 'logical-removed',
            residuals: 'not-inspected',
          },
        ],
      }),
    );
    let fails = true;
    const cleanup = mock(async (input: any, drawerId: string, authorize: () => Promise<void>) => {
      expect(input.scope.id).toBe(principalId);
      expect(drawerId).toStartWith('drawer_fixture_room_');
      expect((await repo.findOneByOrFail({ id: operation.id })).providerOperations[0]?.walCleanup?.state).toBe('unknown');
      await authorize();
      if (fails) throw new Error('Private WAL failure details');
    });
    const callTool = mock(async (input: any) => ({
      error: `Drawer not found: ${input.args.drawer_id}`,
    }));
    const service = new HistoryProviderDeletionService(
      db,
      {
        status: (id: string) => repo.findOneByOrFail({ id, principalId }),
      } as any,
      {} as any,
      {
        callTool,
        forgetInvestigativeWal: cleanup,
        withStoreExclusive: (_input: unknown, work: () => Promise<unknown>) => work(),
      } as any,
    );
    const failed = await service.reconcileRecords(operation.id);
    expect(failed.providerOperations[0]?.walCleanup?.state).toBe('unknown');
    expect(JSON.stringify(failed)).not.toContain('Private WAL');
    fails = false;
    const completed = await service.reconcileRecords(operation.id);
    expect(completed.providerOperations[0]?.walCleanup?.state).toBe('verified');
    expect(completed.providerOperations[0]?.walCleanup?.verifiedAt).toBeDefined();
    expect(completed.providerOperations[0]?.residuals).toBe('not-inspected');
    expect(completed.state).toBe('provider-pending');
    await service.reconcileRecords(operation.id);
    expect(cleanup).toHaveBeenCalledTimes(2);
    callTool.mockImplementation(async () => ({ content: 'Reintroduced fact' }) as any);
    expect((await service.reconcileRecords(operation.id)).providerOperations[0]?.walCleanup).toBeUndefined();
    expect(cleanup).toHaveBeenCalledTimes(2);
  } finally {
    await db.destroy();
  }
});

for (const scenario of ['changed-record', 'lost-delete-response'] as const)
  it(`retains uncertainty without replay for ${scenario}`, async () => {
    const db = await new DataSource({
      type: 'sqlite',
      database: ':memory:',
      synchronize: true,
      entities: [HistoryDeletionEntity, MemoryCurationWriteEntity],
    }).initialize();
    try {
      const principalId = randomUUID();
      const sourceId = randomUUID();
      const write = await db.getRepository(MemoryCurationWriteEntity).save({
        taskId: randomUUID(),
        triggerExecutionId: randomUUID(),
        backend: MemoryBackendKind.OPERATIONAL,
        scopeType: MemoryStoreScopeType.USER,
        scopeId: principalId,
        operation: 'memory_write_page',
        requestHash: randomUUID(),
        request: { path: 'fact.md', body: 'Original fact' },
        sourceIds: [sourceId],
        status: 'completed',
      });
      const repo = db.getRepository(HistoryDeletionEntity);
      const operation = await repo.save(
        repo.create({
          principalId,
          requestKey: randomUUID(),
          sourceIds: [sourceId],
          chronicleIds: [],
          batchIds: [],
          state: 'provider-pending',
          providerOperations: [
            {
              writeId: write.id,
              backend: write.backend,
              scopeType: write.scopeType,
              scopeId: principalId,
              removedSourceIds: [],
              retainedSourceIds: [],
              action: 'remove',
              state: 'pending',
              residuals: 'not-inspected',
            },
          ],
        }),
      );
      const callTool = mock(async (input: any) => {
        if (input.name === 'memory_read_page')
          return {
            body: scenario === 'changed-record' ? 'A new independent fact' : 'Original fact',
          };
        throw new Error('Sensitive evidence echoed after delete');
      });
      const writeRepo = db.getRepository(MemoryCurationWriteEntity);
      const find = writeRepo.find.bind(writeRepo);
      const peerQueries: unknown[] = [];
      writeRepo.find = async (options) => {
        peerQueries.push(options?.where);
        return find(options);
      };
      const service = new HistoryProviderDeletionService(
        db,
        {
          status: (id: string) => repo.findOneByOrFail({ id, principalId }),
        } as any,
        {} as any,
        {
          callTool,
          withStoreExclusive: (_input: unknown, work: () => Promise<unknown>) => work(),
        } as any,
      );
      const result = await service.removeRecords(operation.id);
      expect(result.providerOperations[0]?.state).toBe('unknown');
      expect(result.providerOperations[0]?.errorCode).toBe('PROVIDER_DELETION_RECONCILIATION_REQUIRED');
      expect(JSON.stringify(result)).not.toContain('Sensitive evidence');
      expect(callTool).toHaveBeenCalledTimes(scenario === 'changed-record' ? 1 : 2);
      expect(peerQueries).toEqual(
        scenario === 'changed-record'
          ? []
          : [
              {
                backend: write.backend,
                scopeType: write.scopeType,
                scopeId: principalId,
                supersededByBatchId: IsNull(),
              },
            ],
      );
      await service.removeRecords(operation.id);
      expect(callTool).toHaveBeenCalledTimes(scenario === 'changed-record' ? 1 : 2);
      callTool.mockImplementation(async (input: any) => {
        expect(input.name).toBe('memory_read_page');
        expect(input.access).toEqual(['read']);
        throw new McpError(
          -32603,
          `page fact.md not found in resolved scope lilka/${principalId} — this scope was auto-resolved from the active project; pass explicit workspace+project if this is a parallel multi-project session where the write may have landed in a different scope`,
        );
      });
      const reconciled = await service.reconcileRecords(operation.id);
      expect(reconciled.providerOperations[0]?.state).toBe('logical-removed');
      expect(reconciled.providerOperations[0]?.absenceVerifiedAt).toBeDefined();
      expect(reconciled.providerOperations[0]?.residuals).toBe('not-inspected');
      expect(reconciled.state).toBe('provider-pending');
      expect(callTool).toHaveBeenCalledTimes(scenario === 'changed-record' ? 2 : 3);
      callTool.mockImplementation(async () => {
        throw new Error('Connection timeout');
      });
      const unavailable = await service.reconcileRecords(operation.id);
      expect(unavailable.providerOperations[0]?.state).toBe('unknown');
      expect(unavailable.providerOperations[0]?.absenceVerifiedAt).toBeUndefined();
      expect(unavailable.providerOperations[0]?.errorCode).toBe('PROVIDER_ABSENCE_NOT_PROVEN');
    } finally {
      await db.destroy();
    }
  });

for (const moveMode of ['original', 'moved', 'moved-recreated'] as const)
  for (const action of ['remove', 'reassess'] as const)
    it(`cleans native ${action} ${moveMode} data without fake legacy SQL evidence or erasing other records`, async () => {
      const directory = await mkdtemp(join(tmpdir(), 'lilka-native-forget-'));
      const db = await new DataSource({
        type: 'sqlite',
        database: ':memory:',
        synchronize: true,
        entities: [HistoryDeletionEntity, MemoryCurationWriteEntity, HistorySourceEntity],
      }).initialize();
      try {
        const moved = moveMode !== 'original',
          recreated = moveMode === 'moved-recreated';
        const store = new NativeMemoryStoreService(db),
          projection = new NativeMemoryProjectionService(store);
        projection.root = async () => directory;
        const gateway = new ScopedMemoryMcpGateway(store, projection, new MemoryMcpToolPolicyService(), { migrate: async () => ({ conflicts: 0 }) } as any);
        const principalId = randomUUID(),
          sourceId = randomUUID();
        const input = {
          backend: MemoryBackendKind.OPERATIONAL,
          scope: { type: MemoryStoreScopeType.USER, id: principalId },
        };
        const body = 'Old source-grounded content';
        const result = await gateway.callTool({
          ...input,
          name: 'memory_write_page',
          access: ['write'],
          args: {
            path: 'facts/original.md',
            body,
            expectedRevision: 0,
            requestKey: 'affected',
          },
        });
        await store.write(input, {
          path: 'other/kept.md',
          body: 'Other source',
          requestKey: 'other',
        });
        await projection.reconcile(input);
        const write = await db.getRepository(MemoryCurationWriteEntity).save({
          taskId: randomUUID(),
          triggerExecutionId: randomUUID(),
          backend: input.backend,
          scopeType: input.scope.type,
          scopeId: principalId,
          operation: 'memory_write_page',
          requestHash: randomUUID(),
          request: { path: 'facts/original.md', body, expectedRevision: 0 },
          sourceIds: [sourceId],
          status: 'completed',
          result,
        });
        const activePath = moved ? 'facts/moved.md' : 'facts/original.md';
        if (moved) {
          await store.move(input, {
            path: 'facts/original.md',
            toPath: activePath,
            expectedRevision: 1,
          });
          if (recreated)
            await store.write(input, {
              path: 'facts/original.md',
              body,
              expectedRevision: 0,
              requestKey: 'unrelated-generation',
            });
          await projection.reconcile(input);
        }
        if (action === 'reassess')
          await store.write(input, {
            path: activePath,
            body: 'Retained source content',
            expectedRevision: moved ? 2 : 1,
            requestKey: 'replacement',
          });
        const repo = db.getRepository(HistoryDeletionEntity);
        const operation = await repo.save({
          principalId,
          requestKey: randomUUID(),
          sourceIds: [sourceId],
          chronicleIds: [],
          batchIds: [],
          state: 'provider-pending',
          providerOperations: [
            {
              writeId: write.id,
              backend: input.backend,
              scopeType: input.scope.type,
              scopeId: principalId,
              removedSourceIds: [sourceId],
              retainedSourceIds: [],
              action,
              state: action === 'remove' ? 'pending' : 'reassessed',
              residuals: 'not-inspected',
            },
          ],
        });
        const service = new HistoryProviderDeletionService(
          db,
          {
            status: (id: string) => repo.findOneByOrFail({ id, principalId }),
          } as any,
          {} as any,
          gateway,
          store,
          projection,
        );
        if (action === 'remove') await service.removeRecords(operation.id);
        await service.cleanupOperationalSql(operation.id);
        await service.cleanupOperationalSql(operation.id);
        const updated = await repo.findOneByOrFail({ id: operation.id });
        expect(updated.providerOperations[0].nativeCleanup?.state).toBe('processed');
        expect(updated.providerOperations[0].sqlCleanup).toBeUndefined();
        expect(updated.providerOperations[0].residuals).toBe('not-inspected');
        expect((await store.read(input, 'other/kept.md'))?.body).toBe('Other source');
        expect((await db.query('SELECT * FROM native_memory_requests WHERE request_key=?', ['other'])).length).toBe(1);
        expect((await store.read(input, activePath))?.body ?? null).toBe(action === 'remove' ? null : 'Retained source content');
        expect(await readFile(join(directory, activePath), 'utf8')).not.toContain(body);
        if (moved && !recreated) expect(await readFile(join(directory, 'facts/original.md'), 'utf8')).not.toContain(body);
        if (recreated) {
          expect((await store.read(input, 'facts/original.md'))?.body).toBe(body);
          expect(await readFile(join(directory, 'facts/original.md'), 'utf8')).toContain(body);
          expect(
            JSON.parse((await db.query('SELECT payload FROM native_memory_requests WHERE request_key=?', ['unrelated-generation']))[0].payload).deleted,
          ).toBe(false);
        }
      } finally {
        await db.destroy();
        await rm(directory, { recursive: true, force: true });
      }
    });
