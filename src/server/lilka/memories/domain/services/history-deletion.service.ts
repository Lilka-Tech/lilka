import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, In, IsNull } from 'typeorm';
import { z } from 'zod';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import { ChronicleEntity } from '../entities/chronicle.entity';
import { CurationBatchEntity } from '../entities/curation-batch.entity';
import { HistoryDeletionEntity, type HistoryDeletionProviderOperation } from '../entities/history-deletion.entity';
import { HistorySourceEntity } from '../entities/history-source.entity';
import { MemoryCurationWriteEntity } from '../entities/memory-curation-write.entity';
import { HistoryService } from './history.service';
import { HistoryPrivateStorageService } from './history-private-storage.service';
import { purgeHistoryTaskCheckpoints } from './history-task-checkpoint-purge';
import { purgeHistoryTaskEvents } from './history-task-event-purge';
import { purgeHistoryTaskMessages } from './history-task-message-purge';
import { purgeHistoryTaskModelCalls } from './history-task-model-call-purge';
import { purgeHistoryTaskPayloads } from './history-task-payload-purge';
import { purgeHistoryTaskResponses } from './history-task-response-purge';
import { purgeHistoryTaskSnapshots } from './history-task-snapshot-purge';
import { redactDeletedMemoryCandidates } from './memory-candidate.service';
import { memoryRecordIdentity } from './memory-record-identity';

@Injectable()
export class HistoryDeletionService {
  constructor(
    @InjectDataSource() private readonly db: DataSource,
    private readonly history: HistoryService,
    private readonly files: HistoryPrivateStorageService,
  ) {}

  async advanceExecutionCleanup(id: string): Promise<HistoryDeletionEntity> {
    const principalId = await this.history.principal();
    return runSerializedTransaction(this.db, async (manager) => {
      const repository = manager.getRepository(HistoryDeletionEntity);
      const operation = await repository.findOneByOrFail({ id, principalId });
      const saved = operation.executionCleanup;
      const progress =
        saved?.version === 6
          ? saved
          : {
              version: 6 as const,
              afterTaskId: '',
              state: 'pending' as const,
              checkpointsPurged: saved?.checkpointsPurged ?? 0,
              snapshotsPurged: saved?.snapshotsPurged ?? 0,
              messagesPurged: saved?.messagesPurged ?? 0,
              responsesPurged: saved?.responsesPurged ?? 0,
              eventsPurged: saved?.eventsPurged ?? 0,
              tasksPurged: saved?.tasksPurged ?? 0,
              modelCallsPurged: 0,
            };
      if (progress.state === 'tasks-processed' || operation.state === 'completed') return operation;
      const checkpoints = await purgeHistoryTaskCheckpoints(manager, id, principalId, progress.afterTaskId);
      const snapshots = await purgeHistoryTaskSnapshots(manager, id, principalId, progress.afterTaskId);
      const messages = await purgeHistoryTaskMessages(manager, id, principalId, progress.afterTaskId);
      const responses = await purgeHistoryTaskResponses(manager, id, principalId, progress.afterTaskId);
      const events = await purgeHistoryTaskEvents(manager, id, principalId, progress.afterTaskId);
      const tasks = await purgeHistoryTaskPayloads(manager, id, principalId, progress.afterTaskId);
      const modelCalls = await purgeHistoryTaskModelCalls(manager, id, principalId, progress.afterTaskId);
      if ((await this.history.principal()) !== principalId) throw new Error('Deletion account changed');
      const waiting = checkpoints.waitingTasks > 0 || snapshots.waitingTasks > 0 || snapshots.remainingSnapshots > 0;
      const more =
        modelCalls.hasMore ||
        checkpoints.hasMoreCheckpoints ||
        messages.hasMoreMessages ||
        responses.hasMoreResponses ||
        events.hasMoreEvents ||
        (snapshots.remainingSnapshots > 0 && snapshots.purged > 0);
      const sweepHadWaiting = Boolean(progress.sweepHadWaiting || waiting);
      const next = checkpoints.nextAfterTaskId;
      const endOfSweep = !more && !next;
      operation.executionCleanup = {
        version: 6,
        afterTaskId: more ? progress.afterTaskId : (next ?? (sweepHadWaiting ? '' : progress.afterTaskId)),
        state: more || next ? 'pending' : sweepHadWaiting ? 'waiting' : 'tasks-processed',
        sweepHadWaiting: endOfSweep ? false : sweepHadWaiting,
        checkpointsPurged: progress.checkpointsPurged + checkpoints.purged,
        snapshotsPurged: progress.snapshotsPurged + snapshots.purged,
        messagesPurged: (progress.messagesPurged ?? 0) + messages.purged,
        responsesPurged: (progress.responsesPurged ?? 0) + responses.purged,
        eventsPurged: (progress.eventsPurged ?? 0) + events.purged,
        tasksPurged: (progress.tasksPurged ?? 0) + tasks.purged,
        modelCallsPurged: (progress.modelCallsPurged ?? 0) + modelCalls.purged,
      };
      await repository.update(id, { executionCleanup: operation.executionCleanup });
      return operation;
    });
  }

  /** Persist intent and revoke new reads/writes atomically. Provider work must be
   * reconciled separately; acceptance is never reported as physical erasure. */
  async request(sourceIds: string[]): Promise<HistoryDeletionEntity> {
    const ids = [...new Set(z.array(z.string().uuid()).min(1).max(100).parse(sourceIds))].sort();
    const principalId = await this.history.principal();
    const requestKey = createHash('sha256').update(JSON.stringify(ids)).digest('hex');
    return runSerializedTransaction(this.db, async (manager) => {
      if ((await this.history.principal()) !== principalId) throw new Error('Deletion account changed');
      const repo = manager.getRepository(HistoryDeletionEntity);
      const existing = await repo.findOneBy({ principalId, requestKey });
      if (existing) return existing;
      const sources = await manager.getRepository(HistorySourceEntity).findBy({ id: In(ids), principalId });
      if (sources.length !== ids.length) throw new Error('Deletion sources are not authorized');
      const selected = new Set(ids);
      const batches = await manager
        .getRepository(CurationBatchEntity)
        .createQueryBuilder('batch')
        .where("json_extract(batch.authority, '$.principalId') = :principalId", { principalId })
        .getMany();
      // A later Chronicle revision may incorporate an older source, so inspect
      // all revisions in the affected authorized scopes, not just this batch.
      const projectIds = [...new Set(sources.map((source) => source.projectId).filter(Boolean))];
      const chronicleQuery = manager
        .getRepository(ChronicleEntity)
        .createQueryBuilder('chronicle')
        .where(
          `((chronicle.scopeType = :userScope AND chronicle.scopeId = :principalId)${
            projectIds.length ? ' OR (chronicle.scopeType = :projectScope AND chronicle.scopeId IN (:...projectIds))' : ''
          })`,
          { userScope: 'user', principalId, projectScope: 'project', projectIds },
        )
        .andWhere("EXISTS (SELECT 1 FROM json_each(chronicle.sources) evidence WHERE json_extract(evidence.value, '$.id') IN (:...sourceIds))", {
          sourceIds: ids,
        });
      const chronicles = await chronicleQuery.getMany();
      const derivedBatchIds = new Set(chronicles.map((chronicle) => chronicle.batchId));
      const impactedBatches = batches.filter((batch) => derivedBatchIds.has(batch.id) || batch.sources.some((source) => selected.has(source.id)));
      const writeRepo = manager.getRepository(MemoryCurationWriteEntity);
      const writes = await writeRepo
        .createQueryBuilder('write')
        .where(
          `EXISTS (SELECT 1 FROM curation_batch_entity ownedBatch
          WHERE ownedBatch.id = write.batchId AND json_extract(ownedBatch.authority, '$.principalId') = :principalId)`,
          { principalId },
        )
        .andWhere('write.supersededByBatchId IS NULL')
        .andWhere('EXISTS (SELECT 1 FROM json_each(write.sourceIds) evidence WHERE evidence.value IN (:...sourceIds))', { sourceIds: ids })
        .getMany();
      const affectedRecords = new Map<string, MemoryCurationWriteEntity[]>();
      for (const write of writes) {
        const target = batches.find((batch) => batch.id === write.batchId)!.authority.target;
        if (write.scopeType !== target.type || (write.scopeId && write.scopeId !== target.id)) throw new Error('Deletion provenance requires reconciliation');
        const key = memoryRecordIdentity(write) ?? `unknown:${write.id}`;
        affectedRecords.set(key, [...(affectedRecords.get(key) ?? []), write]);
      }
      // Additional contributions may come from other batches but never from a
      // different provider/store. Keep nullable legacy provenance in `writes`
      // for reconciliation without broadening a peer query to every scope.
      const stores = [
        ...new Map(
          writes
            .filter((write) => !!write.scopeId)
            .map((write) => [
              JSON.stringify([write.backend, write.scopeType, write.scopeId]),
              { backend: write.backend, scopeType: write.scopeType, scopeId: write.scopeId! },
            ]),
        ).values(),
      ];
      const allWrites = [...writes];
      for (let offset = 0; offset < stores.length; offset += 50) {
        allWrites.push(...(await writeRepo.find({ where: stores.slice(offset, offset + 50).map((store) => ({ ...store, supersededByBatchId: IsNull() })) })));
      }
      const contributions = new Map<string, MemoryCurationWriteEntity[]>();
      for (const write of new Map(allWrites.map((write) => [write.id, write])).values()) {
        const identity = memoryRecordIdentity(write);
        if (identity) contributions.set(identity, [...(contributions.get(identity) ?? []), write]);
      }
      const peers = (write: MemoryCurationWriteEntity) => contributions.get(memoryRecordIdentity(write) ?? '') ?? [write];
      const supportingIds = [...new Set(writes.flatMap((write) => peers(write).flatMap((peer) => peer.sourceIds ?? [])))];
      const alreadyDeleted = new Set<string>();
      for (let offset = 0; offset < supportingIds.length; offset += 200) {
        const previous = await manager.getRepository(HistorySourceEntity).findBy({
          id: In(supportingIds.slice(offset, offset + 200)),
          principalId,
          state: 'deleted',
        });
        previous.forEach((source) => {
          alreadyDeleted.add(source.id);
        });
      }
      const operation = await repo.save(
        repo.create({
          principalId,
          requestKey,
          sourceIds: ids,
          chronicleIds: chronicles.map((chronicle) => chronicle.id),
          batchIds: impactedBatches.map((batch) => batch.id),
          providerOperations: [...affectedRecords.values()].map((affected): HistoryDeletionProviderOperation => {
            // Choose the latest audited representation for the read-before-delete
            // check; an inconsistent provider state still requires reconciliation.
            const write = [...affected].sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime() || b.id.localeCompare(a.id))[0]!;
            const records = peers(write);
            const retainedSourceIds = [...new Set(records.flatMap((peer) => peer.sourceIds ?? []))]
              .filter((id) => !selected.has(id) && !alreadyDeleted.has(id))
              .sort();
            const unknownContributions = records.some((peer) => !peer.sourceIds?.length);
            const target = batches.find((batch) => batch.id === write.batchId)!.authority.target;
            if (write.scopeType !== target.type || (write.scopeId && write.scopeId !== target.id))
              throw new Error('Deletion provenance requires reconciliation');
            return {
              writeId: write.id,
              writeIds: affected.map((item) => item.id).sort(),
              backend: write.backend,
              scopeType: target.type,
              scopeId: target.id,
              removedSourceIds: [...new Set(affected.flatMap((item) => item.sourceIds ?? []))].filter((id) => selected.has(id)).sort(),
              retainedSourceIds,
              action: retainedSourceIds.length || unknownContributions ? 'reassess' : 'remove',
              state: 'pending',
              residuals: 'not-inspected',
            };
          }),
          state: 'pending',
          errorCode: null,
        }),
      );
      // Tombstones also prevent the structured collector from re-importing the
      // same source identity. Files remain until the persisted worker removes them.
      await manager.getRepository(HistorySourceEntity).update({ id: In(ids), principalId }, { state: 'deleted' });
      await redactDeletedMemoryCandidates(manager, principalId, ids);
      // Remove every affected revision from queries in the same transaction as
      // the tombstones. Secure SQLite/WAL erasure is a separate residual gate.
      if (chronicles.length) await manager.getRepository(ChronicleEntity).delete({ id: In(chronicles.map((chronicle) => chronicle.id)) });
      for (const batch of impactedBatches) {
        await manager.getRepository(CurationBatchEntity).update(batch.id, {
          state: 'cancelled',
          leaseToken: null,
          leaseUntil: null,
          errorCode: 'SOURCE_DELETION_REQUESTED',
          reassessmentDecision: null,
        });
      }
      return operation;
    });
  }

  async status(id: string): Promise<HistoryDeletionEntity> {
    z.string().uuid().parse(id);
    const principalId = await this.history.principal();
    const operation = await this.db.getRepository(HistoryDeletionEntity).findOneBy({ id, principalId });
    if (!operation || (await this.history.principal()) !== principalId) throw new Error('Deletion operation is not authorized');
    return operation;
  }

  async list(offset = 0): Promise<{ items: HistoryDeletionEntity[]; nextOffset: number | null }> {
    z.number().int().min(0).max(100000).parse(offset);
    const principalId = await this.history.principal();
    const rows = await this.db
      .getRepository(HistoryDeletionEntity)
      .find({ where: { principalId }, order: { createdAt: 'DESC', id: 'DESC' }, skip: offset, take: 51 });
    if ((await this.history.principal()) !== principalId) throw new Error('Deletion account changed');
    return { items: rows.slice(0, 50), nextOffset: rows.length > 50 ? offset + 50 : null };
  }

  async runnable(): Promise<string[]> {
    const principalId = await this.history.principal();
    return runSerializedTransaction(this.db, async (manager) => {
      const rows = await manager
        .getRepository(HistoryDeletionEntity)
        .createQueryBuilder('deletion')
        .where('deletion.principalId = :principalId', { principalId })
        .andWhere(`(deletion.state = 'pending' OR (deletion.state = 'provider-pending' AND deletion.errorCode = 'SQL_CLEANUP_PENDING') OR (
        deletion.state IN ('local-removed', 'provider-pending')
        AND json_array_length(deletion.batchIds) > 0
        AND (COALESCE(json_extract(deletion.executionCleanup, '$.state'), 'pending') <> 'tasks-processed'
          OR COALESCE(json_extract(deletion.executionCleanup, '$.version'), 0) < 6)
      ) OR (deletion.state = 'provider-pending' AND EXISTS (
        SELECT 1 FROM json_each(deletion.providerOperations) item
        WHERE (json_extract(item.value, '$.backend') = 'operational'
          AND ((json_extract(item.value, '$.residuals') = 'not-inspected' AND COALESCE(json_extract(item.value, '$.nativeCleanup.state'), '') <> 'processed') OR json_extract(item.value, '$.sqlCleanup.state') = 'unknown')
          AND ((json_extract(item.value, '$.action') = 'reassess' AND json_extract(item.value, '$.state') = 'reassessed')
            OR (json_extract(item.value, '$.action') = 'remove' AND json_extract(item.value, '$.state') = 'logical-removed')))
        OR json_extract(item.value, '$.action') = 'remove'
        AND (json_extract(item.value, '$.state') IN ('pending', 'unknown')
          OR (json_extract(item.value, '$.state') = 'logical-removed' AND (
            json_extract(item.value, '$.absenceVerifiedAt') IS NULL
            OR (json_extract(item.value, '$.backend') = 'investigative'
              AND (COALESCE(json_extract(item.value, '$.walCleanup.state'), 'unknown') <> 'verified'
                OR COALESCE(json_extract(item.value, '$.walCleanup.idRecipe'), '') <> 'v3')))))
      )))`)
        .orderBy('deletion.updatedAt', 'ASC')
        .addOrderBy('deletion.id', 'ASC')
        .take(10)
        .getMany();
      if ((await this.history.principal()) !== principalId) throw new Error('Deletion account changed');
      // Rotate selected work durably even when a legacy provider operation cannot
      // advance. This is scheduling fairness, not authorization or a provider lease.
      if (rows.length) await manager.getRepository(HistoryDeletionEntity).update({ id: In(rows.map((row) => row.id)), principalId }, { updatedAt: new Date() });
      return rows.map((row) => row.id);
    });
  }

  async removeLocalArtifacts(id: string): Promise<HistoryDeletionEntity> {
    const operation = await this.status(id);
    if (operation.state !== 'pending') return operation;
    const sources = await this.db.getRepository(HistorySourceEntity).findBy({ id: In(operation.sourceIds), principalId: operation.principalId });
    try {
      for (const source of sources) {
        if ((await this.history.principal()) !== operation.principalId) throw new Error('Deletion account changed');
        // Native remove is contained and idempotent for missing files. Preserve
        // paths in SQLite until the whole pass succeeds, allowing crash recovery.
        if (source.textPath) await this.files.remove(operation.principalId, source.textPath);
        if ((await this.history.principal()) !== operation.principalId) throw new Error('Deletion account changed');
        if (source.screenshotPath) await this.files.remove(operation.principalId, source.screenshotPath);
      }
      await runSerializedTransaction(this.db, async (manager) => {
        if ((await this.history.principal()) !== operation.principalId) throw new Error('Deletion account changed');
        await manager.getRepository(HistorySourceEntity).update(
          { id: In(operation.sourceIds), principalId: operation.principalId },
          {
            textPath: '',
            screenshotPath: null,
            byteSize: 0,
            screenshotBytes: 0,
          },
        );
        await manager.getRepository(HistoryDeletionEntity).update(operation.id, {
          state: operation.providerOperations.length ? 'provider-pending' : 'local-removed',
          errorCode: null,
        });
      });
    } catch {
      await this.db.getRepository(HistoryDeletionEntity).update(operation.id, { errorCode: 'LOCAL_DELETION_RETRY_REQUIRED' });
    }
    // Local unlink is not proof that provider versions, SQLite pages, task
    // evidence or checkpoints are absent. Never advance to completed here.
    return this.status(id);
  }
}
