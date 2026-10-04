import { Injectable, Optional } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, In, IsNull } from 'typeorm';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import { HistoryDeletionEntity } from '../entities/history-deletion.entity';
import { HistorySourceEntity } from '../entities/history-source.entity';
import { MemoryCurationWriteEntity } from '../entities/memory-curation-write.entity';
import { MemoryBackendKind, MemoryStoreScopeSchema } from '../memory-runtime.types';
import { HistoryService } from './history.service';
import { HistoryDeletionService } from './history-deletion.service';
import { memoryRecordAbsent } from './memory-record-absence';
import { memoryRecordIdentity, nativeMemoryRecordId } from './memory-record-identity';
import { memoryResultObject } from './memory-result';
import { mempalaceDrawerId } from './mempalace-drawer-id';
import { NativeMemoryProjectionService } from './native-memory-projection.service';
import { NativeMemoryStoreService } from './native-memory-store.service';
import { reconcileOperationalSqlCleanup, reserveOperationalSqlCleanup } from './operational-sql-cleanup-intent';
import { ScopedMemoryMcpGateway } from './scoped-memory-mcp-gateway.service';

/** Performs narrowly targeted logical deletion. Physical residual verification
 * is deliberately separate from successful MCP deletion. Not an agent tool. */
@Injectable()
export class HistoryProviderDeletionService {
  constructor(
    @InjectDataSource() private readonly db: DataSource,
    private readonly deletions: HistoryDeletionService,
    private readonly history: HistoryService,
    private readonly gateway: ScopedMemoryMcpGateway,
    @Optional() private readonly nativeStore?: NativeMemoryStoreService,
    @Optional() private readonly nativeProjection?: NativeMemoryProjectionService,
  ) {}

  /** Only historical SQL versions; Git and other residuals remain independently
   * pending. Never infer complete erasure from a successful SQL publication. */
  async cleanupOperationalSql(id: string): Promise<HistoryDeletionEntity> {
    const authorized = await this.deletions.status(id);
    try {
      await this.runOperationalSqlCleanup(id);
      await runSerializedTransaction(this.db, (manager) =>
        manager.getRepository(HistoryDeletionEntity).update({ id, principalId: authorized.principalId, errorCode: 'SQL_CLEANUP_PENDING' }, { errorCode: null }),
      );
      return this.deletions.status(id);
    } catch (error) {
      await runSerializedTransaction(this.db, (manager) =>
        manager
          .getRepository(HistoryDeletionEntity)
          .update({ id, principalId: authorized.principalId, state: 'provider-pending' }, { errorCode: 'SQL_CLEANUP_PENDING' }),
      );
      throw error;
    }
  }

  private async runOperationalSqlCleanup(id: string): Promise<HistoryDeletionEntity> {
    const operation = await this.deletions.status(id);
    if (operation.state !== 'provider-pending') return operation;
    let failed = false;
    for (const item of operation.providerOperations) {
      const recordSqlFailure = async (pending: boolean) =>
        runSerializedTransaction(this.db, async (manager) => {
          const repo = manager.getRepository(HistoryDeletionEntity);
          const latest = await repo.findOneByOrFail({ id, principalId: operation.principalId });
          const current = latest.providerOperations.find((value) => value.writeId === item.writeId);
          if (
            latest.state !== 'provider-pending' ||
            current?.backend !== item.backend ||
            current.scopeType !== item.scopeType ||
            current.scopeId !== item.scopeId ||
            current.action !== item.action ||
            current.state !== item.state
          )
            return;
          // Do not replace diagnostics owned by another deletion stage.
          if (pending && !current.errorCode) current.errorCode = 'SQL_CLEANUP_PENDING';
          else if (!pending && current.errorCode === 'SQL_CLEANUP_PENDING') delete current.errorCode;
          else return;
          await repo.save(latest);
        });
      try {
        if (
          item.backend !== MemoryBackendKind.OPERATIONAL ||
          item.sqlCleanup?.state === 'processed' ||
          (item.nativeCleanup?.state === 'processed' && !item.sqlCleanup) ||
          !((item.action === 'remove' && item.state === 'logical-removed') || (item.action === 'reassess' && item.state === 'reassessed'))
        )
          continue;
        const write = await this.db.getRepository(MemoryCurationWriteEntity).findOneBy({ id: item.writeId });
        if (
          !write ||
          write.backend !== item.backend ||
          write.scopeType !== item.scopeType ||
          write.scopeId !== item.scopeId ||
          write.operation !== 'memory_write_page' ||
          typeof write.request?.path !== 'string' ||
          typeof write.request?.body !== 'string'
        ) {
          if (item.sqlCleanup) throw new Error('SQL cleanup audit requires reconciliation');
          continue;
        }
        const scope = MemoryStoreScopeSchema.parse({ type: item.scopeType, id: item.scopeId });
        const authorize = async () => {
          const latest = await this.deletions.status(id);
          const current = latest.providerOperations.find((value) => value.writeId === item.writeId);
          if (
            latest.principalId !== operation.principalId ||
            latest.state !== 'provider-pending' ||
            current?.scopeId !== scope.id ||
            current.scopeType !== scope.type ||
            current.backend !== item.backend ||
            current.action !== item.action ||
            current.state !== item.state
          )
            throw new Error('Deletion authorization changed');
          if (scope.type === 'project') return this.history.assertProject(scope.id, operation.principalId);
          if (scope.id !== operation.principalId) throw new Error('Deletion scope mismatch');
        };
        const project = await authorize();
        const authorizedFolder = project?.localFolderPath;
        const check = async () => {
          const current = await authorize();
          if (
            scope.type === 'project' &&
            (current?.localFolderPath !== authorizedFolder ||
              current?.harnessRepositoryPath !== project?.harnessRepositoryPath ||
              current?.harnessSharingEnabled !== project?.harnessSharingEnabled)
          )
            throw new Error('Deletion store location changed');
        };
        const input = { backend: item.backend, scope, project };
        if (memoryResultObject(write.result).native === true) {
          const recordId = nativeMemoryRecordId(write);
          if (!recordId) throw new Error('Native audit record identity is unavailable');
          if (item.sqlCleanup?.state === 'unknown') throw new Error('An uncertain legacy SQL publication requires separate reconciliation');
          if (!this.nativeStore || !this.nativeProjection) throw new Error('Native memory cleanup unavailable');
          await runSerializedTransaction(this.db, async (manager) => {
            const repo = manager.getRepository(HistoryDeletionEntity);
            const latest = await repo.findOneByOrFail({ id, principalId: operation.principalId });
            const current = latest.providerOperations.find((value) => value.writeId === item.writeId);
            if (!current || current.state !== item.state || current.action !== item.action) throw new Error('Native cleanup authorization changed');
            current.nativeCleanup = { version: 1, state: 'unknown' };
            await repo.save(latest);
          });
          await check();
          const records = await this.gateway.nativeRecords(input, recordId);
          if (item.action === 'remove' && records.some((record) => !record.deleted)) throw new Error('Native memory record has been recreated');
          if (item.action === 'reassess') {
            const record = records.find((record) => !record.deleted);
            if (record?.body === write.request.body) throw new Error('Reassessed content still contains the old exact body');
            const projected = await this.nativeProjection.reconcile(input);
            if (projected.enabled && (projected.pending || projected.conflicts.length || projected.errors.length))
              throw new Error('Reassessed projection needs reconciliation');
          }
          // Moves preserve identity and leave tombstones at prior paths. Purge only
          // this audited generation, including its moved paths, never a new record
          // subsequently created at the immutable original audit path.
          for (const record of records) {
            await check();
            if (record.deleted) {
              const root = await this.nativeProjection.root(input);
              if (root) await this.nativeProjection.forget(input, { path: record.path, expectedBody: write.request.body, expectedRevision: record.revision });
              else await this.nativeStore.purgeRecord(input, { path: record.path, expectedBody: record.body, expectedRevision: record.revision });
            } else await this.nativeStore.purgeCaches(input, { path: record.path, expectedBody: write.request.body });
          }
          await check();
          const coverage = (await this.nativeProjection.root(input)) ? ('database-and-projection' as const) : ('database' as const);
          await runSerializedTransaction(this.db, async (manager) => {
            const repo = manager.getRepository(HistoryDeletionEntity);
            const latest = await repo.findOneByOrFail({ id, principalId: operation.principalId });
            const current = latest.providerOperations.find((value) => value.writeId === item.writeId);
            if (!current || current.state !== item.state || current.action !== item.action) throw new Error('Native cleanup authorization changed');
            current.nativeCleanup = { version: 1, state: 'processed', verifiedAt: new Date().toISOString(), coverage };
            // Legacy repositories, backups and physical SQLite media remain outside this proof.
            delete current.errorCode;
            await repo.save(latest);
          });
          continue;
        }
        const target = { deletionId: id, principalId: operation.principalId, writeId: item.writeId, scopeType: scope.type, scopeId: scope.id };
        if (item.sqlCleanup) {
          const state = await this.gateway.reconcileOperationalHistoricalSql(input, check, (hash) => reconcileOperationalSqlCleanup(this.db, target, hash));
          if (state === 'processed') {
            await recordSqlFailure(false);
            continue;
          }
          if (state === 'conflict') throw new Error('SQL cleanup requires reconciliation');
        }
        const result = await this.gateway.forgetOperationalHistoricalSql(
          input,
          { path: write.request.path, expectedBody: write.request.body },
          check,
          (intent) => reserveOperationalSqlCleanup(this.db, target, intent),
        );
        // A no-op after preimage reconciliation can mean the store changed while
        // acquiring the next lease. It cannot resolve an existing uncertain intent.
        if (result.published || item.sqlCleanup) {
          const state = await this.gateway.reconcileOperationalHistoricalSql(input, check, (hash) => reconcileOperationalSqlCleanup(this.db, target, hash));
          if (state !== 'processed') throw new Error('SQL cleanup requires reconciliation');
        }
        await recordSqlFailure(false);
      } catch {
        // Keep independent records moving. Each iteration reauthorizes its own
        // current destination; failed intentions remain persisted for retry.
        failed = true;
        await recordSqlFailure(true);
      }
    }
    if (failed) throw new Error('SQL cleanup requires reconciliation');
    return this.deletions.status(id);
  }

  async reconcileRecords(id: string): Promise<HistoryDeletionEntity> {
    const operation = await this.deletions.status(id);
    if (operation.state !== 'provider-pending') return operation;
    for (const item of operation.providerOperations) {
      if (item.action === 'reassess' && item.state === 'reassessed' && item.backend === MemoryBackendKind.OPERATIONAL) {
        const write = await this.db.getRepository(MemoryCurationWriteEntity).findOneBy({ id: item.writeId });
        if (
          !write ||
          write.backend !== item.backend ||
          write.scopeType !== item.scopeType ||
          write.scopeId !== item.scopeId ||
          write.operation !== 'memory_write_page' ||
          typeof write.request?.path !== 'string' ||
          typeof write.request?.body !== 'string'
        )
          continue;
        const scope = MemoryStoreScopeSchema.parse({ type: item.scopeType, id: item.scopeId });
        const authorize = async () => {
          await this.deletions.status(id);
          if (scope.type === 'project') return this.history.assertProject(scope.id, operation.principalId);
          if (scope.id !== operation.principalId) throw new Error('Deletion scope mismatch');
        };
        const project = await authorize();
        const authorizedFolder = project?.localFolderPath;
        try {
          const result = await this.gateway.inspectOperationalCheckpoint(
            { backend: item.backend, scope, project },
            { path: write.request.path, body: write.request.body },
            async () => {
              const currentProject = await authorize();
              if (scope.type === 'project' && currentProject?.localFolderPath !== authorizedFolder) throw new Error('Deletion store location changed');
            },
          );
          await authorize();
          if (result.state === 'present')
            await runSerializedTransaction(this.db, async (manager) => {
              const repo = manager.getRepository(HistoryDeletionEntity);
              const latest = await repo.findOneByOrFail({ id });
              const current = latest.providerOperations.find((candidate) => candidate.writeId === item.writeId);
              if (latest.state === 'provider-pending' && current?.action === 'reassess' && current.state === 'reassessed') {
                current.residuals = 'present';
                if (result.checkpoint)
                  current.checkpointEvidence = {
                    checkpoint: result.checkpoint,
                    inspectedAt: new Date().toISOString(),
                    commits: result.commits,
                    objects: result.objects,
                  };
                await repo.save(latest);
              }
            });
        } catch {
          // Reassessment success is not proof that its old checkpoints vanished.
        }
        continue;
      }
      if (item.action !== 'remove' || !['unknown', 'logical-removed'].includes(item.state)) continue;
      const write = await this.db.getRepository(MemoryCurationWriteEntity).findOneBy({ id: item.writeId });
      if (!write || write.backend !== item.backend || write.scopeType !== item.scopeType || write.scopeId !== item.scopeId) continue;
      const args = write.request ?? {};
      let name: string;
      let record: Record<string, unknown>;
      if (item.backend === MemoryBackendKind.OPERATIONAL && write.operation === 'memory_write_page' && typeof args.path === 'string') {
        name = 'memory_read_page';
        record = { path: args.path };
      } else if (
        item.backend === MemoryBackendKind.INVESTIGATIVE &&
        write.operation === 'mempalace_add_drawer' &&
        typeof args.wing === 'string' &&
        typeof args.room === 'string' &&
        typeof args.content === 'string'
      ) {
        name = 'mempalace_get_drawer';
        record = { drawer_id: mempalaceDrawerId(args.wing, args.room, args.content) };
      } else if (
        item.backend === MemoryBackendKind.INVESTIGATIVE &&
        write.operation === 'mempalace_update_drawer' &&
        typeof args.drawer_id === 'string' &&
        typeof args.content === 'string'
      ) {
        name = 'mempalace_get_drawer';
        record = { drawer_id: args.drawer_id };
      } else continue;
      const scope = MemoryStoreScopeSchema.parse({ type: item.scopeType, id: item.scopeId });
      const authorize = async () => {
        await this.deletions.status(id);
        if (scope.type === 'project') return this.history.assertProject(scope.id, operation.principalId);
        if (scope.id !== operation.principalId) throw new Error('Deletion scope mismatch');
      };
      await this.gateway.withStoreExclusive({ backend: item.backend, scope }, async () => {
        const project = await authorize();
        const authorizedFolder = project?.localFolderPath;
        let result: unknown;
        let error: unknown;
        try {
          result = await this.gateway.callTool({
            backend: item.backend,
            scope,
            project,
            access: ['read'],
            name,
            recordId: nativeMemoryRecordId(write) ?? undefined,
            args: record,
            beforeCall: async () => {
              await authorize();
            },
          });
        } catch (failure) {
          error = failure;
        }
        await authorize();
        const absent = memoryRecordAbsent(item.backend, scope.id, record, result, error);
        const expected = item.backend === MemoryBackendKind.OPERATIONAL ? args.body : args.content;
        const observed = memoryResultObject(result);
        const originalPresent = !error && !absent && typeof expected === 'string' && (observed.body ?? observed.content ?? observed.document) === expected;
        await runSerializedTransaction(this.db, async (manager) => {
          const repo = manager.getRepository(HistoryDeletionEntity);
          const latest = await repo.findOneByOrFail({ id });
          const current = latest.providerOperations.find((candidate) => candidate.writeId === item.writeId);
          if (!current || current.action !== 'remove' || !['unknown', 'logical-removed'].includes(current.state)) return;
          // A fresh exact-content read resolves a pre-delete failure. Only
          // requeue: removeRecords must recheck content and all contributions
          // again under the store lock before any destructive provider call.
          current.state = absent ? 'logical-removed' : originalPresent ? 'pending' : 'unknown';
          if (absent) {
            current.absenceVerifiedAt = new Date().toISOString();
            delete current.errorCode;
          } else {
            delete current.absenceVerifiedAt;
            delete current.walCleanup;
            if (originalPresent) delete current.errorCode;
            else current.errorCode = 'PROVIDER_ABSENCE_NOT_PROVEN';
          }
          // Even verified absence from the live index is not physical erasure.
          await repo.save(latest);
        });
        if (absent && item.backend === MemoryBackendKind.OPERATIONAL && typeof args.path === 'string' && typeof args.body === 'string') {
          try {
            const inspection = await this.gateway.inspectOperationalCheckpoint(
              { backend: item.backend, scope, project },
              { path: args.path, body: args.body },
              async () => {
                const currentProject = await authorize();
                if (scope.type === 'project' && currentProject?.localFolderPath !== authorizedFolder) throw new Error('Deletion store location changed');
              },
            );
            await authorize();
            if (inspection.state === 'present')
              await runSerializedTransaction(this.db, async (manager) => {
                const repo = manager.getRepository(HistoryDeletionEntity);
                const latest = await repo.findOneByOrFail({ id });
                const current = latest.providerOperations.find((candidate) => candidate.writeId === item.writeId);
                if (latest.state === 'provider-pending' && current?.action === 'remove' && current.state === 'logical-removed') {
                  current.residuals = 'present';
                  if (inspection.checkpoint)
                    current.checkpointEvidence = {
                      checkpoint: inspection.checkpoint,
                      inspectedAt: new Date().toISOString(),
                      commits: inspection.commits,
                      objects: inspection.objects,
                    };
                  await repo.save(latest);
                }
              });
            // Unknown coverage never clears previously observed residuals and
            // never upgrades logical removal to physical erasure.
          } catch {
            // Retryable diagnostics; private native errors are not persisted.
          }
        }
        if (absent && item.backend === MemoryBackendKind.INVESTIGATIVE && typeof record.drawer_id === 'string') {
          const reserved = await runSerializedTransaction(this.db, async (manager) => {
            const repo = manager.getRepository(HistoryDeletionEntity);
            const latest = await repo.findOneByOrFail({ id });
            const current = latest.providerOperations.find((candidate) => candidate.writeId === item.writeId);
            if (
              !current ||
              current.action !== 'remove' ||
              current.state !== 'logical-removed' ||
              (current.walCleanup?.state === 'verified' && current.walCleanup.idRecipe === 'v3')
            )
              return false;
            current.walCleanup = { state: 'unknown' };
            await repo.save(latest);
            return true;
          });
          if (reserved) {
            try {
              await this.gateway.forgetInvestigativeWal({ backend: item.backend, scope, project }, record.drawer_id, async () => {
                const currentProject = await authorize();
                if (scope.type === 'project' && currentProject?.localFolderPath !== authorizedFolder) throw new Error('Deletion store location changed');
              });
              await authorize();
              await runSerializedTransaction(this.db, async (manager) => {
                const repo = manager.getRepository(HistoryDeletionEntity);
                const latest = await repo.findOneByOrFail({ id });
                const current = latest.providerOperations.find((candidate) => candidate.writeId === item.writeId);
                if (current?.action === 'remove' && current.state === 'logical-removed') {
                  current.walCleanup = { state: 'verified', verifiedAt: new Date().toISOString(), idRecipe: 'v3' };
                  // ChromaDB and other copies have NOT been verified absent.
                  await repo.save(latest);
                }
              });
            } catch {
              // Persisted unknown is retryable; never publish evidence-bearing errors.
            }
          }
        }
      });
    }
    return this.deletions.status(id);
  }

  async removeRecords(id: string): Promise<HistoryDeletionEntity> {
    const operation = await this.deletions.status(id);
    if (operation.state !== 'provider-pending') return operation;
    for (const item of operation.providerOperations) {
      if (item.action !== 'remove' || item.state !== 'pending') continue;
      const write = await this.db.getRepository(MemoryCurationWriteEntity).findOneBy({ id: item.writeId });
      if (!write || write.backend !== item.backend || write.scopeType !== item.scopeType || write.scopeId !== item.scopeId) continue;
      const args = write.request ?? {};
      let readName: string;
      let deleteName: string;
      let record: Record<string, unknown>;
      let expected: string;
      if (
        item.backend === MemoryBackendKind.OPERATIONAL &&
        write.operation === 'memory_write_page' &&
        typeof args.path === 'string' &&
        typeof args.body === 'string'
      ) {
        readName = 'memory_read_page';
        deleteName = 'memory_delete_page';
        record = { path: args.path };
        expected = args.body;
      } else if (
        item.backend === MemoryBackendKind.INVESTIGATIVE &&
        write.operation === 'mempalace_add_drawer' &&
        typeof args.wing === 'string' &&
        typeof args.room === 'string' &&
        typeof args.content === 'string'
      ) {
        readName = 'mempalace_get_drawer';
        deleteName = 'mempalace_delete_drawer';
        record = { drawer_id: mempalaceDrawerId(args.wing, args.room, args.content) };
        expected = args.content;
      } else if (
        item.backend === MemoryBackendKind.INVESTIGATIVE &&
        write.operation === 'mempalace_update_drawer' &&
        typeof args.drawer_id === 'string' &&
        typeof args.content === 'string'
      ) {
        readName = 'mempalace_get_drawer';
        deleteName = 'mempalace_delete_drawer';
        record = { drawer_id: args.drawer_id };
        expected = args.content;
      } else continue;
      const scope = MemoryStoreScopeSchema.parse({ type: item.scopeType, id: item.scopeId });
      const assertAuthorization = async () => {
        await this.deletions.status(id);
        if (scope.type === 'project') return this.history.assertProject(scope.id, operation.principalId);
        if (scope.id !== operation.principalId) throw new Error('Deletion scope mismatch');
        return undefined;
      };
      const project = await assertAuthorization();
      // Reserve the provider operation durably before even inspecting its state.
      // An interrupted or ambiguous operation is never blindly replayed.
      const reserved = await runSerializedTransaction(this.db, async (manager) => {
        const repo = manager.getRepository(HistoryDeletionEntity);
        const latest = await repo.findOneByOrFail({ id });
        const current = latest.providerOperations.find((candidate) => candidate.writeId === item.writeId);
        if (!current || current.state !== 'pending' || current.action !== 'remove') return false;
        current.state = 'unknown';
        current.errorCode = 'PROVIDER_DELETION_RECONCILIATION_REQUIRED';
        await repo.save(latest);
        return true;
      });
      if (!reserved) continue;
      try {
        await this.gateway.withStoreExclusive({ backend: item.backend, scope }, async () => {
          await assertAuthorization();
          const current = memoryResultObject(
            await this.gateway.callTool({
              backend: item.backend,
              scope,
              project,
              access: ['read'],
              name: readName,
              recordId: nativeMemoryRecordId(write) ?? undefined,
              args: record,
              beforeCall: async () => {
                await assertAuthorization();
              },
            }),
          );
          if ((current.body ?? current.content ?? current.document) !== expected) throw new Error('Provider record changed');
          await assertAuthorization();
          const identity = memoryRecordIdentity(write);
          const peers = (
            await this.db.getRepository(MemoryCurationWriteEntity).find({
              where: {
                backend: write.backend,
                scopeType: scope.type,
                scopeId: scope.id,
                supersededByBatchId: IsNull(),
              },
            })
          ).filter((peer) => memoryRecordIdentity(peer) === identity);
          const supportingIds = [...new Set(peers.flatMap((peer) => peer.sourceIds ?? []))].filter((sourceId) => !operation.sourceIds.includes(sourceId));
          const deleted = new Set<string>();
          for (let offset = 0; offset < supportingIds.length; offset += 200) {
            const sources = await this.db
              .getRepository(HistorySourceEntity)
              .findBy({ id: In(supportingIds.slice(offset, offset + 200)), principalId: operation.principalId, state: 'deleted' });
            sources.forEach((source) => {
              deleted.add(source.id);
            });
          }
          const retained = supportingIds.filter((sourceId) => !deleted.has(sourceId));
          if (retained.length || peers.some((peer) => !peer.sourceIds?.length)) {
            await runSerializedTransaction(this.db, async (manager) => {
              const repo = manager.getRepository(HistoryDeletionEntity);
              const latest = await repo.findOneByOrFail({ id });
              const current = latest.providerOperations.find((candidate) => candidate.writeId === item.writeId)!;
              current.action = 'reassess';
              current.state = 'pending';
              current.retainedSourceIds = retained.sort();
              current.errorCode = 'PROVIDER_CONTRIBUTIONS_CHANGED';
              await repo.save(latest);
            });
            return;
          }
          await this.gateway.callTool({
            backend: item.backend,
            scope,
            project,
            access: ['forget'],
            name: deleteName,
            recordId: nativeMemoryRecordId(write) ?? undefined,
            args: { ...record, ...(current.native === true ? { expectedRevision: current.revision } : {}) },
            beforeCall: async () => {
              await assertAuthorization();
            },
          });
          await assertAuthorization();
          await runSerializedTransaction(this.db, async (manager) => {
            const repo = manager.getRepository(HistoryDeletionEntity);
            const latest = await repo.findOneByOrFail({ id });
            const current = latest.providerOperations.find((candidate) => candidate.writeId === item.writeId)!;
            current.state = 'logical-removed';
            current.residuals = 'not-inspected';
            delete current.errorCode;
            await repo.save(latest);
          });
        });
      } catch {
        // Native/MCP errors can contain evidence. Keep only the durable safe code.
        // Unknown includes a successful delete followed by a lost response.
      }
    }
    return this.deletions.status(id);
  }
}
