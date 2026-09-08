import 'reflect-metadata';
import { expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdtemp, rename, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { harnessFilesystemIo } from '@/server/lilka/harness/domain/services/harness-native-filesystem';
import { CurationBatchEntity } from '@/server/lilka/memories/domain/entities/curation-batch.entity';
import { HistoryDeletionEntity } from '@/server/lilka/memories/domain/entities/history-deletion.entity';
import { HistorySourceEntity } from '@/server/lilka/memories/domain/entities/history-source.entity';
import { MemoryCurationWriteEntity } from '@/server/lilka/memories/domain/entities/memory-curation-write.entity';
import { MemoryBackendKind, MemoryStoreScopeType } from '@/server/lilka/memories/domain/memory-runtime.types';
import { HistoryDeletionService } from '@/server/lilka/memories/domain/services/history-deletion.service';
import { HistoryProviderDeletionService } from '@/server/lilka/memories/domain/services/history-provider-deletion.service';
import { HistoryReassessmentApplicationService } from '@/server/lilka/memories/domain/services/history-reassessment-application.service';
import { HistoryRecoveryService } from '@/server/lilka/memories/domain/services/history-recovery.service';
import { MemoryCurationAuditService } from '@/server/lilka/memories/domain/services/memory-curation-audit.service';
import { MemoryMcpToolPolicyService } from '@/server/lilka/memories/domain/services/memory-mcp-tool-policy.service';
import { memoryRecordAbsent } from '@/server/lilka/memories/domain/services/memory-record-absence';
import { memoryRecordIdentity } from '@/server/lilka/memories/domain/services/memory-record-identity';
import { memoryResultObject } from '@/server/lilka/memories/domain/services/memory-result';
import { MemoryRuntimeCatalogService } from '@/server/lilka/memories/domain/services/memory-runtime-catalog.service';
import { MemoryRuntimeInstallService } from '@/server/lilka/memories/domain/services/memory-runtime-install.service';
import { MemoryStoreLifecycleService } from '@/server/lilka/memories/domain/services/memory-store-lifecycle.service';
import { MemoryStorePathService } from '@/server/lilka/memories/domain/services/memory-store-path.service';
import { forgetMemPalaceWalEntries } from '@/server/lilka/memories/domain/services/mempalace-wal-forgetting';
import { provenanceRecordRead } from '@/server/lilka/memories/domain/services/provenance-record-read';
import { reassessmentProviderOperation, reassessmentProviderState } from '@/server/lilka/memories/domain/services/reassessment-provider-operation';
import { ScopedMemoryMcpGateway } from '@/server/lilka/memories/domain/services/scoped-memory-mcp-gateway.service';

const enabled = Boolean(process.env.LILKA_HISTORY_REAL_PROVIDERS);
(enabled ? it : it.skip)(
  'links exact cross-batch contributions after real provider read-back without a second mutation',
  async () => {
    const directory = await mkdtemp(join(tmpdir(), 'lilka-history-providers-reuse-'));
    const logger = { info() {}, warn() {}, error() {}, debug() {} };
    const db = await new DataSource({ type: 'sqlite', database: ':memory:', synchronize: true, entities: [MemoryCurationWriteEntity] }).initialize();
    const lifecycle = new MemoryStoreLifecycleService(db);
    await lifecycle.onApplicationBootstrap();
    const gateway = new ScopedMemoryMcpGateway(
      logger as any,
      new MemoryStorePathService(directory),
      new MemoryRuntimeInstallService(logger as any, new MemoryRuntimeCatalogService()),
      new MemoryMcpToolPolicyService(),
      undefined,
      lifecycle,
    );
    try {
      for (const backend of [MemoryBackendKind.OPERATIONAL, MemoryBackendKind.INVESTIGATIVE]) {
        const scope = { type: MemoryStoreScopeType.USER, id: randomUUID() };
        const authority = { principalId: scope.id, target: scope, batchId: randomUUID() };
        const audit = new MemoryCurationAuditService(db.getRepository(MemoryCurationWriteEntity), {
          findOne: async ({ where }: any) => ({ id: where.id, triggerExecution: { id: randomUUID(), curation: authority } }),
        } as any);
        const name = backend === MemoryBackendKind.OPERATIONAL ? 'memory_write_page' : 'mempalace_add_drawer';
        if (backend === MemoryBackendKind.INVESTIGATIVE) {
          await expect(gateway.callTool({ backend, scope, access: ['read'], name: 'mempalace_list_wings', args: {} })).rejects.toThrow(
            'provider returned an error response',
          );
          await expect(gateway.callTool({ backend, scope, access: ['read'], name: 'mempalace_status', args: {} })).rejects.toThrow(
            'provider returned an error response',
          );
        }
        const args =
          backend === MemoryBackendKind.OPERATIONAL
            ? { path: 'notes/reuse.md', body: '# Reuse\nSynthetic fact.' }
            : { wing: '  Validation pessoal  ', room: ' réutilisation ', content: 'Synthetic fact.' };
        let mutations = 0,
          reads = 0;
        const execute = () =>
          gateway.withStoreExclusive({ backend, scope }, () =>
            audit.execute({
              taskId: randomUUID(),
              backend,
              scopeType: scope.type,
              operation: name,
              args,
              sourceIds: [randomUUID()],
              write: async () => {
                mutations++;
                return gateway.callTool({ backend, scope, access: ['write'], name, args });
              },
              verifyExisting: async (write) => {
                const plan = provenanceRecordRead(write);
                reads++;
                const invalidReadArgs = Object.fromEntries(Object.keys(plan.read.args).map((key) => [key, { invalid: true }]));
                await expect(gateway.validateRead({ backend, scope, name: plan.read.name, args: invalidReadArgs })).rejects.toThrow(
                  'Invalid memory provider arguments',
                );
                await gateway.validateRead({ backend, scope, ...plan.read });
                const result = await gateway.callTool({ backend, scope, access: ['read'], ...plan.read });
                plan.assertUnchanged(result);
                return result;
              },
            }),
          );
        await gateway.validateWrite({ backend, scope, name, args });
        await execute();
        authority.batchId = randomUUID();
        await execute();
        expect(mutations).toBe(1);
        expect(reads).toBe(1);
        const contributions = await db.getRepository(MemoryCurationWriteEntity).findBy({ scopeId: scope.id });
        expect(contributions).toHaveLength(2);
        expect(new Set(contributions.map((row) => row.batchId)).size).toBe(2);
        expect(new Set(contributions.map((row) => row.sourceIds![0])).size).toBe(2);
        expect(new Set(contributions.map(memoryRecordIdentity)).size).toBe(1);
        expect(contributions.every((row) => row.status === 'completed')).toBe(true);
        const current = contributions[0]!;
        const changed = reassessmentProviderOperation(current, {
          outcome: 'replace',
          content: 'Changed synthetic fact.',
          sourceIds: current.sourceIds!,
          reviewedSourceIds: current.sourceIds!,
        });
        await gateway.callTool({ backend, scope, access: ['write'], ...changed.mutation });
        authority.batchId = randomUUID();
        await expect(execute()).rejects.toThrow('does not support provenance reuse');
        expect(mutations).toBe(1);
        expect(await db.getRepository(MemoryCurationWriteEntity).countBy({ scopeId: scope.id })).toBe(2);
        expect(reassessmentProviderState(changed, await gateway.callTool({ backend, scope, access: ['read'], ...changed.read }))).toBe('desired');
        if (backend === MemoryBackendKind.INVESTIGATIVE) {
          expect((await db.query('SELECT state FROM memory_store_lifecycle'))[0].state).toBe('write-started');
          await gateway.callTool({ backend, scope, access: ['read'], name: 'mempalace_status', args: {} });
          expect((await db.query('SELECT state FROM memory_store_lifecycle'))[0].state).toBe('ready');
          const paths = new MemoryStorePathService(directory);
          await gateway.disconnect(paths.processKey({ backend, scope }));
          const database = join(paths.resolveDataDir({ backend, scope }), 'chroma.sqlite3');
          const heldDatabase = `${database}.validation-held`;
          await rename(database, heldDatabase);
          try {
            await expect(gateway.callTool({ backend, scope, access: ['read'], name: 'mempalace_status', args: {} })).rejects.toThrow(
              'database missing; reconciliation required',
            );
            expect((await db.query('SELECT state FROM memory_store_lifecycle'))[0].state).toBe('missing');
          } finally {
            await rename(heldDatabase, database);
          }
          await expect(gateway.callTool({ backend, scope, access: ['read'], name: 'mempalace_status', args: {} })).rejects.toThrow(
            'database missing; reconciliation required',
          );
        }
      }
    } finally {
      await gateway.onModuleDestroy();
      await db.destroy();
      await rm(directory, { recursive: true, force: true });
    }
  },
  120_000,
);

(enabled ? it : it.skip)(
  'writes and reads synthetic evidence through the real isolated ai-memory and MemPalace engines',
  async () => {
    const directory = await mkdtemp(join(tmpdir(), 'lilka-history-providers-'));
    const logger = { info() {}, warn() {}, error() {}, debug() {} };
    const runtimes = new MemoryRuntimeInstallService(logger as any, new MemoryRuntimeCatalogService());
    const gateway = new ScopedMemoryMcpGateway(logger as any, new MemoryStorePathService(directory), runtimes, new MemoryMcpToolPolicyService());
    const db = await new DataSource({
      type: 'sqlite',
      database: join(directory, 'deletion.sqlite'),
      synchronize: true,
      entities: [HistoryDeletionEntity, MemoryCurationWriteEntity, CurationBatchEntity, HistorySourceEntity],
    }).initialize();
    // Diagnostic metadata only: never print tool arguments, results or private paths.
    if (process.env.LILKA_HISTORY_PROVIDER_TIMINGS) {
      const original = gateway.callTool.bind(gateway);
      gateway.callTool = async (input) => {
        const started = Date.now();
        console.info(`[provider-test] start ${input.backend} ${input.name}`);
        try {
          const result = await original(input);
          console.info(`[provider-test] completed ${input.backend} ${input.name} ${Date.now() - started}ms`);
          return result;
        } catch (error) {
          console.info(`[provider-test] failed ${input.backend} ${input.name} ${Date.now() - started}ms`);
          throw error;
        }
      };
    }
    try {
      for (const backend of [MemoryBackendKind.OPERATIONAL, MemoryBackendKind.INVESTIGATIVE]) {
        expect(runtimes.resolveInstalled(backend)).not.toBeNull();
        const scope = { type: MemoryStoreScopeType.USER, id: randomUUID() };
        const tools = await gateway.listTools({ backend, scope, access: ['read', 'write'] });
        const deletionName = backend === MemoryBackendKind.OPERATIONAL ? 'memory_delete_page' : 'mempalace_delete_drawer';
        expect(tools.some((tool) => tool.name === deletionName)).toBe(false);
        const maintenance = await gateway.listTools({ backend, scope, access: ['forget'] });
        expect(maintenance.some((tool) => tool.name === deletionName)).toBe(true);
        expect(tools.some((tool) => tool.access === 'write')).toBe(true);
        const desired = backend === MemoryBackendKind.OPERATIONAL ? 'memory_write_page' : 'mempalace_add_drawer';
        const write = tools.find((tool) => tool.name === desired);
        expect(write).toBeDefined();
        if (process.env.LILKA_HISTORY_PRINT_SCHEMAS) console.info(JSON.stringify({ backend, write: write?.inputSchema }));
        const args =
          backend === MemoryBackendKind.OPERATIONAL
            ? { path: 'history/fixture.md', body: '# History fixture\nThe synthetic validation fixture uses port 4567. Ação 🧠|x.' }
            : {
                wing: '  Validação  ',
                room: ' história ',
                content: 'The synthetic validation fixture uses port 4567. Ação 🧠|x.' + ' Fragmented synthetic evidence.'.repeat(80),
                source_file: 'lilka://validation/fixture',
              };
        await expect(gateway.validateWrite({ backend, scope, name: desired, args: {} })).rejects.toThrow('Invalid memory provider arguments');
        await gateway.validateWrite({ backend, scope, name: desired, args });
        const result = await gateway.callTool({ backend, scope, access: ['write'], name: desired, args });
        const originalChunkIds: string[] = [];
        if (backend === MemoryBackendKind.INVESTIGATIVE) {
          const decoded = memoryResultObject(result);
          expect(decoded.chunks).toBeGreaterThan(1);
          expect(Array.isArray(decoded.chunk_ids)).toBe(true);
          originalChunkIds.push(...decoded.chunk_ids);
          expect(originalChunkIds.length).toBe(decoded.chunks);
          const logical = memoryResultObject(
            await gateway.callTool({ backend, scope, access: ['read'], name: 'mempalace_get_drawer', args: { drawer_id: decoded.drawer_id } }),
          );
          expect(logical.content).toBe(args.content);
          expect(logical.chunk_ids).toEqual(originalChunkIds);
        }
        const sourceId = randomUUID();
        const batchId = randomUUID();
        const source = await db.getRepository(HistorySourceEntity).save({
          id: sourceId,
          principalId: scope.id,
          deviceId: randomUUID(),
          sourceKey: randomUUID(),
          kind: 'conversation',
          policyVersion: 1,
          hash: 'a'.repeat(64),
          observedAt: new Date(),
          localDate: '2026-09-07',
          textPath: 'synthetic-unread-source',
          byteSize: 0,
          state: 'available',
        });
        await db.getRepository(CurationBatchEntity).save({
          id: batchId,
          batchKey: batchId,
          purpose: 'memory',
          authority: { principalId: scope.id, target: scope, batchId, policyVersion: 1 },
          sources: [{ id: sourceId, kind: source.kind, hash: source.hash, observedAt: source.observedAt.toISOString(), localDate: source.localDate }],
          state: 'unknown',
          attempts: 1,
        });
        const writeIntent = await db.getRepository(MemoryCurationWriteEntity).save({
          taskId: randomUUID(),
          triggerExecutionId: randomUUID(),
          backend,
          scopeType: scope.type,
          scopeId: scope.id,
          operation: desired,
          requestHash: randomUUID(),
          request: args,
          batchId,
          sourceIds: [sourceId],
          status: 'unknown',
        });
        const history = { principal: async () => scope.id, setting: async () => ({ version: 1, policy: { enabled: true }, chroniclesEnabled: true }) } as any;
        const callToolBeforeRecovery = gateway.callTool.bind(gateway);
        let recoveryReads = 0;
        gateway.callTool = async (input) => {
          expect(input.access).toEqual(['read']);
          recoveryReads++;
          return callToolBeforeRecovery(input);
        };
        try {
          await new HistoryRecoveryService(db, history, gateway).retry(batchId);
        } finally {
          gateway.callTool = callToolBeforeRecovery;
        }
        expect(recoveryReads).toBe(1);
        expect((await db.getRepository(MemoryCurationWriteEntity).findOneByOrFail({ id: writeIntent.id })).status).toBe('completed');
        expect((await db.getRepository(CurationBatchEntity).findOneByOrFail({ id: batchId })).state).toBe('pending');
        const replacement = reassessmentProviderOperation(writeIntent, {
          outcome: 'replace',
          content: 'Reassessed synthetic fixture: port 7890. Ação 🧠|x.',
          sourceIds: [sourceId],
          reviewedSourceIds: [sourceId],
        });
        expect(reassessmentProviderState(replacement, await gateway.callTool({ backend, scope, access: ['read'], ...replacement.read }))).toBe('original');
        const batchRepo = db.getRepository(CurationBatchEntity);
        const preApplication = await batchRepo.findOneByOrFail({ id: batchId });
        const applicationAuthority = {
          ...preApplication.authority,
          leaseToken: randomUUID(),
          reassessment: { deletionId: randomUUID(), writeId: writeIntent.id },
        };
        await batchRepo.update(batchId, {
          state: 'running',
          authority: applicationAuthority,
          leaseToken: applicationAuthority.leaseToken,
          leaseUntil: new Date(Date.now() + 60_000),
          reassessmentDecision: {
            input: { outcome: 'replace', content: replacement.desired!, sourceIds: [sourceId], reviewedSourceIds: [sourceId] },
            taskId: writeIntent.taskId,
            deletionId: applicationAuthority.reassessment.deletionId,
            writeId: writeIntent.id,
            agencyVersion: 'synthetic',
            promptVersion: 'synthetic',
            publishedAt: new Date().toISOString(),
          },
        });
        // Task authorization is separately tested; this fixture exercises the
        // actual SQLite application reservation and both real provider boundaries.
        const application = new HistoryReassessmentApplicationService(
          db,
          {
            authorizeTask: async () => ({
              authority: applicationAuthority,
              batch: await batchRepo.findOneByOrFail({ id: batchId }),
            }),
          } as any,
          history,
          gateway,
        );
        expect(await application.apply(writeIntent.taskId)).toEqual({ providerApplied: true });
        expect(await application.apply(writeIntent.taskId)).toEqual({ providerApplied: true });
        expect((await batchRepo.findOneByOrFail({ id: batchId })).reassessmentApplication?.state).toBe('applied');
        await batchRepo.update(batchId, { state: 'pending', authority: preApplication.authority, leaseToken: null, leaseUntil: null });
        const updated = memoryResultObject(await gateway.callTool({ backend, scope, access: ['read'], ...replacement.read }));
        expect(updated.body ?? updated.content ?? updated.document).toBe(replacement.desired);
        expect(reassessmentProviderState(replacement, updated)).toBe('desired');
        // Restore only this temporary synthetic store so the subsequent deletion
        // recovery fixture still compares against its original audited body.
        const restore = reassessmentProviderOperation(writeIntent, {
          outcome: 'replace',
          content: replacement.expected,
          sourceIds: [sourceId],
          reviewedSourceIds: [sourceId],
        });
        await gateway.callTool({ backend, scope, access: [restore.access], ...restore.mutation });
        const restored = memoryResultObject(await gateway.callTool({ backend, scope, access: ['read'], ...restore.read }));
        expect(restored.body ?? restored.content ?? restored.document).toBe(replacement.expected);
        expect(reassessmentProviderState(replacement, restored)).toBe('original');
        if (backend === MemoryBackendKind.INVESTIGATIVE) {
          // Subsequent forgetting must also understand the audit representation
          // of an update, whose ID stays fixed instead of hashing new content.
          await db.getRepository(MemoryCurationWriteEntity).update(writeIntent.id, {
            operation: restore.mutation.name,
            request: restore.mutation.args,
          });
        }
        const operation = await db.getRepository(HistoryDeletionEntity).save({
          principalId: scope.id,
          requestKey: randomUUID(),
          sourceIds: [sourceId],
          chronicleIds: [],
          batchIds: [],
          state: 'provider-pending',
          providerOperations: [
            {
              writeId: writeIntent.id,
              backend,
              scopeType: scope.type,
              scopeId: scope.id,
              removedSourceIds: [sourceId],
              retainedSourceIds: [],
              action: 'remove',
              state: 'unknown',
              residuals: 'not-inspected',
            },
          ],
        });
        const deletions = new HistoryDeletionService(db, history, {} as any);
        const providerDeletion = new HistoryProviderDeletionService(db, deletions, history, gateway);
        // Simulate a persisted reservation interrupted before deletion. The real
        // provider read must prove the original is still present before requeue.
        expect((await providerDeletion.reconcileRecords(operation.id)).providerOperations[0]?.state).toBe('pending');
        // Equal provider identifiers in different users must never alias. Use
        // exactly the same fact so MemPalace also derives the same drawer ID.
        const otherScope = { type: MemoryStoreScopeType.USER, id: randomUUID() };
        const otherResult = await gateway.callTool({ backend, scope: otherScope, access: ['write'], name: desired, args });
        if (process.env.LILKA_HISTORY_PRINT_SCHEMAS) console.info(JSON.stringify({ backend, result }));
        const text = JSON.stringify(result);
        expect(text).not.toContain('"success":false');
        if (backend === MemoryBackendKind.OPERATIONAL) {
          const read = await gateway.callTool({ backend, scope, access: ['read'], name: 'memory_read_page', args: { path: 'history/fixture.md' } });
          expect(JSON.stringify(read)).toContain('port 4567');
          if (process.env.LILKA_HISTORY_PRINT_SCHEMAS) console.info(JSON.stringify({ backend, read: memoryResultObject(read) }));
          await expect(gateway.callTool({ backend, scope, access: ['write'], name: deletionName, args: { path: 'history/fixture.md' } })).rejects.toThrow(
            'forget access',
          );
          expect((await providerDeletion.removeRecords(operation.id)).providerOperations[0]?.state).toBe('logical-removed');
          expect((await providerDeletion.reconcileRecords(operation.id)).providerOperations[0]?.absenceVerifiedAt).toBeDefined();
          const missing = await gateway
            .callTool({ backend, scope, access: ['read'], name: 'memory_read_page', args: { path: 'history/fixture.md' } })
            .catch((error) => error);
          expect(missing).toBeInstanceOf(Error);
          expect(memoryRecordAbsent(backend, scope.id, { path: 'history/fixture.md' }, undefined, missing)).toBe(true);
          const preserved = await gateway.callTool({
            backend,
            scope: otherScope,
            access: ['read'],
            name: 'memory_read_page',
            args: { path: 'history/fixture.md' },
          });
          expect(memoryResultObject(preserved).body).toBe(args.body);
          if (process.env.LILKA_HISTORY_PRINT_MISSING) console.info(JSON.stringify({ backend, missing: missing.message }));
        } else {
          const drawerId = memoryResultObject(result).drawer_id;
          expect(memoryResultObject(otherResult).drawer_id).toBe(drawerId);
          expect(typeof drawerId).toBe('string');
          // Model weights come from the verified runtime, never a fresh per-user download.
          expect(existsSync(join(directory, scope.id, 'mempalace', '.cache', 'chroma', 'onnx_models'))).toBe(false);
          expect(existsSync(join(directory, otherScope.id, 'mempalace', '.cache', 'chroma', 'onnx_models'))).toBe(false);
          const read = await gateway.callTool({ backend, scope, access: ['read'], name: 'mempalace_get_drawer', args: { drawer_id: drawerId } });
          expect(JSON.stringify(read)).toContain('port 4567');
          if (process.env.LILKA_HISTORY_PRINT_SCHEMAS) console.info(JSON.stringify({ backend, read: memoryResultObject(read) }));
          await expect(gateway.callTool({ backend, scope, access: ['write'], name: deletionName, args: { drawer_id: drawerId } })).rejects.toThrow(
            'forget access',
          );
          expect((await providerDeletion.removeRecords(operation.id)).providerOperations[0]?.state).toBe('logical-removed');
          const deleted = memoryResultObject(
            await gateway.callTool({ backend, scope, access: ['read'], name: 'mempalace_get_drawer', args: { drawer_id: drawerId } }),
          );
          expect(deleted.error).toBe(`Drawer not found: ${drawerId}`);
          expect(deleted.content).toBeUndefined();
          expect(memoryRecordAbsent(backend, scope.id, { drawer_id: drawerId }, deleted)).toBe(true);
          for (const physicalId of originalChunkIds) {
            const physical = await gateway.callTool({ backend, scope, access: ['read'], name: 'mempalace_get_drawer', args: { drawer_id: physicalId } });
            expect(memoryRecordAbsent(backend, scope.id, { drawer_id: physicalId }, physical)).toBe(true);
          }
          const preserved = await gateway.callTool({
            backend,
            scope: otherScope,
            access: ['read'],
            name: 'mempalace_get_drawer',
            args: { drawer_id: drawerId },
          });
          expect(memoryResultObject(preserved).content).toBe(args.content);
          await gateway.withStoppedStore(
            { backend, scope },
            async () => {},
            async (dataDir) => {
              await expect(gateway.callTool({ backend, scope, access: ['read'], name: 'mempalace_get_drawer', args: { drawer_id: drawerId } })).rejects.toThrow(
                'stopped for maintenance',
              );
              const relative = '.mempalace/wal/write_log.jsonl';
              const wal = await harnessFilesystemIo<string>(dataDir, relative, 'readBounded', String(8 * 1024 * 1024));
              const decodeWal = (body: string) =>
                body
                  .split('\n')
                  .filter((line) => line.trim())
                  .map((line) => JSON.parse(line));
              expect(JSON.stringify(decodeWal(wal))).toContain(drawerId as string);
              const filtered = forgetMemPalaceWalEntries(wal, [drawerId as string]);
              expect(filtered.removed).toBeGreaterThanOrEqual(2);
              expect(JSON.stringify(decodeWal(filtered.body))).not.toContain(drawerId as string);
            },
          );
          expect(await deletions.runnable()).toContain(operation.id);
          const reconciled = await providerDeletion.reconcileRecords(operation.id);
          expect(reconciled.providerOperations[0]?.walCleanup?.state).toBe('verified');
          expect(reconciled.providerOperations[0]?.residuals).toBe('not-inspected');
          expect(reconciled.state).toBe('provider-pending');
          expect(await deletions.runnable()).not.toContain(operation.id);
          const repeated = new HistoryProviderDeletionService(db, deletions, history, gateway);
          expect((await repeated.reconcileRecords(operation.id)).providerOperations[0]?.walCleanup).toEqual(reconciled.providerOperations[0]?.walCleanup);
          const restarted = await gateway.callTool({ backend, scope, access: ['read'], name: 'mempalace_get_drawer', args: { drawer_id: drawerId } });
          expect(memoryRecordAbsent(backend, scope.id, { drawer_id: drawerId }, restarted)).toBe(true);
          await gateway.withStoppedStore(
            { backend, scope },
            async () => {},
            async (dataDir) => {
              const wal = await harnessFilesystemIo<string>(dataDir, '.mempalace/wal/write_log.jsonl', 'readBounded', String(8 * 1024 * 1024));
              expect(forgetMemPalaceWalEntries(wal, [drawerId as string]).removed).toBe(0);
            },
          );
          expect(
            memoryResultObject(
              await gateway.callTool({ backend, scope: otherScope, access: ['read'], name: 'mempalace_get_drawer', args: { drawer_id: drawerId } }),
            ).content,
          ).toBe(args.content);
        }
      }
    } finally {
      await gateway.onModuleDestroy();
      await db.destroy();
      await rm(directory, { recursive: true, force: true });
    }
  },
  120_000,
);
