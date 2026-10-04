import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, In, IsNull } from 'typeorm';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import { CurationBatchEntity } from '../entities/curation-batch.entity';
import { HistoryDeletionEntity } from '../entities/history-deletion.entity';
import { HistorySourceEntity } from '../entities/history-source.entity';
import { MemoryCurationWriteEntity } from '../entities/memory-curation-write.entity';
import { sameCurationAuthority } from '../history.types';
import { HistoryService } from './history.service';
import { HistoryReassessmentService } from './history-reassessment.service';
import { selectReassessmentEvidence } from './history-reassessment-evidence';
import { memoryRecordIdentity } from './memory-record-identity';
import { memoryResultObject } from './memory-result';
import { reassessmentProviderOperation, reassessmentProviderState } from './reassessment-provider-operation';
import { ScopedMemoryMcpGateway } from './scoped-memory-mcp-gateway.service';

/** Internal worker boundary, never a generic model-selected provider operation.
 * An applied record still needs provenance finalization and residual cleanup. */
@Injectable()
export class HistoryReassessmentApplicationService {
  constructor(
    @InjectDataSource() private readonly db: DataSource,
    private readonly reassessment: HistoryReassessmentService,
    private readonly history: HistoryService,
    private readonly gateway: ScopedMemoryMcpGateway,
  ) {}

  async apply(taskId: string, finalize = false): Promise<{ providerApplied: boolean }> {
    const initial = await this.reassessment.authorizeTask(taskId, 'application');
    const decision = initial.batch.reassessmentDecision;
    const binding = initial.authority.reassessment;
    if (!decision || !binding || decision.deletionId !== binding.deletionId || decision.writeId !== binding.writeId)
      throw new Error('Reassessment decision is unavailable');
    const write = await this.db.getRepository(MemoryCurationWriteEntity).findOneBy({ id: binding.writeId });
    const scope = initial.authority.target;
    if (!write || write.scopeId !== scope.id || write.scopeType !== scope.type) throw new Error('Reassessment provider scope changed');
    const plan = reassessmentProviderOperation(write, decision.input);
    const operationHash = createHash('sha256')
      .update(JSON.stringify([initial.batch.id, plan.identity, plan.expected, plan.mutation, decision]))
      .digest('hex');
    const project = scope.type === 'project' ? await this.history.assertProject(scope.id, initial.authority.principalId) : undefined;
    const authorize = async () => {
      const current = await this.reassessment.authorizeTask(taskId, 'application');
      if (!sameCurationAuthority(current.authority, initial.authority) || JSON.stringify(current.batch.reassessmentDecision) !== JSON.stringify(decision))
        throw new Error('Reassessment authority changed');
      const latest = await this.db.getRepository(MemoryCurationWriteEntity).findOneBy({ id: write.id });
      if (
        !latest ||
        latest.backend !== write.backend ||
        latest.scopeType !== write.scopeType ||
        latest.scopeId !== write.scopeId ||
        latest.operation !== write.operation ||
        JSON.stringify(latest.request) !== JSON.stringify(write.request)
      )
        throw new Error('Reassessment provider record changed');
      if (scope.type === 'project' && (await this.history.assertProject(scope.id, initial.authority.principalId)).localFolderPath !== project?.localFolderPath)
        throw new Error('Reassessment project folder changed');
    };
    return this.gateway.withStoreExclusive({ backend: write.backend, scope }, async () => {
      await authorize();
      // Durable reservation precedes even the first provider read. An interrupted
      // reservation is unknown, not failed and not automatically assumed applied.
      await runSerializedTransaction(this.db, async (manager) => {
        const repo = manager.getRepository(CurationBatchEntity);
        const batch = await repo.findOneByOrFail({ id: initial.batch.id });
        if (
          batch.state !== 'running' ||
          batch.leaseToken !== initial.authority.leaseToken ||
          !batch.leaseUntil ||
          batch.leaseUntil <= new Date() ||
          JSON.stringify(batch.reassessmentDecision) !== JSON.stringify(decision)
        )
          throw new Error('Reassessment reservation changed');
        if (batch.reassessmentApplication && batch.reassessmentApplication.operationHash !== operationHash)
          throw new Error('Reassessment operation changed after reservation');
        await repo.update(batch.id, {
          reassessmentApplication: {
            operationHash,
            state: 'unknown',
            attempts: (batch.reassessmentApplication?.attempts ?? 0) + 1,
            updatedAt: new Date().toISOString(),
            errorCode: 'REASSESSMENT_PROVIDER_RECONCILIATION_REQUIRED',
          },
        });
      });
      let state: 'desired' | 'original' | 'conflict' | 'unknown' = 'unknown';
      let lastRead: Record<string, unknown> = {};
      const read = async () => {
        let result: unknown;
        let error: unknown;
        try {
          result = await this.gateway.callTool({ backend: write.backend, scope, project, access: ['read'], ...plan.read, beforeCall: authorize });
        } catch (failure) {
          error = failure;
        }
        await authorize();
        lastRead = memoryResultObject(result);
        return reassessmentProviderState(plan, result, error);
      };
      try {
        state = await read();
        if (state === 'original') {
          await authorize();
          await this.gateway.callTool({
            backend: write.backend,
            scope,
            project,
            access: [plan.access],
            ...plan.mutation,
            args: { ...plan.mutation.args, ...(lastRead.native === true ? { expectedRevision: lastRead.revision } : {}) },
            provenance: { sourceIds: decision.input.outcome === 'replace' ? decision.input.sourceIds : undefined, taskId },
            beforeCall: authorize,
          });
          state = await read();
        }
        await authorize();
      } catch {
        // Provider/authorization errors can contain private evidence. Persist a
        // safe state only. A later authorized attempt must inspect the record.
        state = 'unknown';
      }
      const recorded = await runSerializedTransaction(this.db, async (manager) => {
        const repo = manager.getRepository(CurationBatchEntity);
        const current = await repo.findOneByOrFail({ id: initial.batch.id });
        if (
          current.state !== 'running' ||
          current.leaseToken !== initial.authority.leaseToken ||
          !current.leaseUntil ||
          current.leaseUntil <= new Date() ||
          JSON.stringify(current.reassessmentDecision) !== JSON.stringify(decision)
        )
          return false;
        if (current.reassessmentApplication?.operationHash !== operationHash) return false;
        if (state === 'desired' && finalize) {
          if (!initial.task?.triggerExecution?.id) throw new Error('Reassessment finalization requires trigger provenance');
          const deletionRepo = manager.getRepository(HistoryDeletionEntity);
          const deletion = await deletionRepo.findOneBy({ id: binding.deletionId, principalId: initial.authority.principalId });
          const item = deletion?.providerOperations.find((candidate) => candidate.writeId === binding.writeId);
          if (
            !deletion ||
            !item ||
            item.action !== 'reassess' ||
            item.state !== 'pending' ||
            item.backend !== write.backend ||
            item.scopeType !== scope.type ||
            item.scopeId !== scope.id
          )
            throw new Error('Reassessment deletion changed');
          const writes = manager.getRepository(MemoryCurationWriteEntity);
          const storeWrites = await writes.find({
            where: { backend: write.backend, scopeType: write.scopeType, scopeId: write.scopeId!, supersededByBatchId: IsNull() },
            take: 10_001,
          });
          if (storeWrites.length > 10_000) throw new Error('Reassessment finalization exceeds store budget');
          const peers = storeWrites.filter((candidate) => memoryRecordIdentity(candidate) === plan.identity);
          if (!peers.some((peer) => peer.id === write.id) || peers.some((peer) => peer.status !== 'completed' || !peer.sourceIds?.length))
            throw new Error('Reassessment provenance requires reconciliation');
          const evidenceIds = [...new Set(peers.flatMap((peer) => peer.sourceIds!))];
          if (evidenceIds.length > 1000) throw new Error('Reassessment finalization exceeds evidence budget');
          const sources: HistorySourceEntity[] = [];
          for (let offset = 0; offset < evidenceIds.length; offset += 200)
            sources.push(
              ...(await manager.getRepository(HistorySourceEntity).findBy({
                id: In(evidenceIds.slice(offset, offset + 200)),
                principalId: initial.authority.principalId,
              })),
            );
          const remaining = selectReassessmentEvidence({
            principalId: initial.authority.principalId,
            operation: item,
            writes: peers,
            sources,
            deletedSourceIds: new Set([...deletion.sourceIds, ...sources.filter((source) => source.state === 'deleted').map((source) => source.id)]),
          });
          if (
            JSON.stringify(remaining) !== JSON.stringify(current.sources.map((source) => source.id).sort()) ||
            current.sources.some(
              (reference) => !sources.some((source) => source.id === reference.id && source.hash === reference.hash && source.kind === reference.kind),
            )
          )
            throw new Error('Reassessment evidence changed before finalization');
          if (decision.input.outcome === 'replace') {
            await writes.save(
              writes.create({
                taskId,
                triggerExecutionId: initial.task.triggerExecution.id,
                backend: write.backend,
                scopeType: write.scopeType,
                scopeId: scope.id,
                batchId: current.id,
                operation: plan.mutation.name,
                request: plan.mutation.args,
                requestHash: operationHash,
                operationKey: `reassessment:${current.id}`,
                sourceIds: decision.input.sourceIds,
                status: 'completed',
                result: {
                  reassessed: true,
                  ...(lastRead.native === true ? { native: true, id: lastRead.id, path: lastRead.path, revision: lastRead.revision } : {}),
                },
                error: null,
              }),
            );
            item.state = 'reassessed';
            item.retainedSourceIds = decision.input.sourceIds;
          } else {
            item.action = 'remove';
            item.state = 'logical-removed';
            item.retainedSourceIds = [];
            item.absenceVerifiedAt = new Date().toISOString();
          }
          // Preserve old requests/results as audit history, but stop counting
          // them as current independent support on subsequent forgetting.
          await writes.update({ id: In(peers.map((peer) => peer.id)), supersededByBatchId: IsNull() }, { supersededByBatchId: current.id });
          item.residuals = 'not-inspected';
          delete item.errorCode;
          delete item.walCleanup;
          await deletionRepo.save(deletion);
          await repo.update(current.id, { state: 'completed', leaseToken: null, leaseUntil: null, errorCode: null });
        }
        await repo.update(current.id, {
          reassessmentApplication: {
            operationHash,
            state: state === 'desired' ? 'applied' : 'unknown',
            attempts: current.reassessmentApplication!.attempts,
            updatedAt: new Date().toISOString(),
            ...(state === 'desired' && finalize ? { finalizedAt: new Date().toISOString() } : {}),
            errorCode: state === 'desired' ? null : state === 'conflict' ? 'REASSESSMENT_PROVIDER_CONFLICT' : 'REASSESSMENT_PROVIDER_RECONCILIATION_REQUIRED',
          },
        });
        return true;
      });
      return { providerApplied: recorded && state === 'desired' };
    });
  }
}
