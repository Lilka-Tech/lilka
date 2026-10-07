import { Optional } from '@nestjs/common';
import { TRPCError } from '@trpc/server';
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import type { HistoryDeletionEntity } from '../../domain/entities/history-deletion.entity';
import { HistoryCurationService } from '../../domain/services/history-curation.service';
import { HistoryDeletionService } from '../../domain/services/history-deletion.service';
import { HistoryProviderDeletionService } from '../../domain/services/history-provider-deletion.service';
import { HistoryReassessmentService } from '../../domain/services/history-reassessment.service';
import { HistoryTriggerService } from '../../domain/services/history-trigger.service';
import {
  HistoryDeletionIdSchema,
  HistoryDeletionListSchema,
  HistoryDeletionPageSchema,
  HistoryDeletionResponseSchema,
  ReassessHistoryDeletionResponseSchema,
  ReassessHistoryDeletionSchema,
  RequestHistoryDeletionSchema,
} from '../dtos/history-deletion.dto';

export function publicHistoryDeletion(operation: HistoryDeletionEntity) {
  const cleanup = operation.executionCleanup;
  return {
    id: operation.id,
    state: operation.state,
    sourceCount: operation.sourceIds.length,
    chronicleCount: operation.chronicleIds.length,
    createdAt: operation.createdAt.toISOString(),
    updatedAt: operation.updatedAt.toISOString(),
    errorCode: operation.errorCode,
    completeErasureVerified: false as const,
    executionCleanup: cleanup
      ? {
          state:
            cleanup.version === 6 && cleanup.state === 'tasks-processed'
              ? ('processed' as const)
              : cleanup.state === 'waiting'
                ? ('waiting' as const)
                : ('pending' as const),
          checkpoints: cleanup.checkpointsPurged,
          snapshots: cleanup.snapshotsPurged,
          messages: cleanup.messagesPurged ?? 0,
          responses: cleanup.responsesPurged ?? 0,
          events: cleanup.eventsPurged ?? 0,
          tasks: cleanup.tasksPurged ?? 0,
          modelCalls: cleanup.modelCallsPurged ?? 0,
        }
      : null,
    providers: operation.providerOperations.map((item) => ({
      operationId: item.writeId,
      backend: item.backend,
      action: item.action,
      state: item.state,
      residuals: item.residuals,
      errorCode: item.errorCode ?? null,
      absenceVerifiedAt: item.absenceVerifiedAt ?? null,
      reassessmentBatchId: item.reassessmentBatchId ?? null,
      nativeCleanup: item.nativeCleanup
        ? { state: item.nativeCleanup.state, coverage: item.nativeCleanup.coverage ?? null, verifiedAt: item.nativeCleanup.verifiedAt ?? null }
        : null,
      sqlCleanup: item.sqlCleanup
        ? {
            state: item.sqlCleanup.state,
            selectedVersions: item.sqlCleanup.removedPageIds.length,
            reservedAt: item.sqlCleanup.reservedAt,
            processedAt: item.sqlCleanup.processedAt ?? null,
          }
        : null,
      checkpointEvidence: item.checkpointEvidence
        ? {
            checkpoint: item.checkpointEvidence.checkpoint,
            inspectedAt: item.checkpointEvidence.inspectedAt,
            commits: item.checkpointEvidence.commits,
            objects: item.checkpointEvidence.objects,
          }
        : null,
      walCleanup: item.walCleanup
        ? {
            state: item.walCleanup.idRecipe === 'v3' ? item.walCleanup.state : ('unknown' as const),
            verifiedAt: item.walCleanup.idRecipe === 'v3' ? (item.walCleanup.verifiedAt ?? null) : null,
          }
        : null,
    })),
  };
}

@Router()
export class HistoryDeletionRouter {
  constructor(
    private readonly deletions: HistoryDeletionService,
    private readonly providers: HistoryProviderDeletionService,
    @Optional() private readonly reassessment?: HistoryReassessmentService,
    @Optional() private readonly curation?: HistoryCurationService,
    @Optional() private readonly triggers?: HistoryTriggerService,
  ) {}

  @Mutation({ input: ReassessHistoryDeletionSchema, output: ReassessHistoryDeletionResponseSchema })
  async reassess(@Input() input: { id: string; operationId: string; acknowledgeModelProcessing: true }) {
    ReassessHistoryDeletionSchema.parse(input);
    try {
      if (!this.reassessment || !this.curation) throw new Error('Reassessment unavailable');
      const deletion = await this.deletions.status(input.id);
      const operation = deletion.providerOperations.find((item) => item.writeId === input.operationId);
      if (!operation || operation.action !== 'reassess' || operation.state !== 'pending') throw new Error('Operation unavailable');
      const batch = await this.reassessment.enqueue(deletion.id, operation.writeId, { resumeInterrupted: true, authorizeScheduledResume: true });
      await this.triggers?.sync();
      let result: Awaited<ReturnType<HistoryCurationService['runReassessment']>>;
      try {
        result = await this.curation.runReassessment(batch.id);
      } finally {
        await this.triggers?.sync();
      }
      return { batchId: batch.id, processed: result.processed };
    } catch {
      throw new TRPCError({ code: 'BAD_REQUEST', message: 'Reassessment could not finish; inspect the persisted curation batch and provider status' });
    }
  }

  @Mutation({ input: RequestHistoryDeletionSchema, output: HistoryDeletionResponseSchema })
  async request(@Input() input: { sourceIds: string[]; acknowledgeIncompleteErasure: true }) {
    // Validate even for internal callers that bypass the transport schema.
    RequestHistoryDeletionSchema.parse(input);
    try {
      return publicHistoryDeletion(await this.deletions.request(input.sourceIds));
    } catch {
      throw new TRPCError({ code: 'BAD_REQUEST', message: 'Unable to authorize or persist history deletion' });
    }
  }

  @Query({ input: HistoryDeletionIdSchema, output: HistoryDeletionResponseSchema })
  async status(@Input() input: { id: string }) {
    try {
      return publicHistoryDeletion(await this.deletions.status(input.id));
    } catch {
      throw new TRPCError({ code: 'BAD_REQUEST', message: 'History deletion is unavailable' });
    }
  }

  @Query({ input: HistoryDeletionPageSchema, output: HistoryDeletionListSchema })
  async list(@Input() input: { offset: number }) {
    try {
      const result = await this.deletions.list(input.offset);
      return { items: result.items.map(publicHistoryDeletion), nextOffset: result.nextOffset };
    } catch {
      throw new TRPCError({ code: 'BAD_REQUEST', message: 'History deletions are unavailable' });
    }
  }

  @Mutation({ input: HistoryDeletionIdSchema, output: HistoryDeletionResponseSchema })
  async resume(@Input() input: { id: string }) {
    try {
      await this.deletions.removeLocalArtifacts(input.id);
      await this.deletions.advanceExecutionCleanup(input.id);
      await this.providers.removeRecords(input.id);
      await this.providers.reconcileRecords(input.id);
      await this.providers.cleanupOperationalSql(input.id);
      return publicHistoryDeletion(await this.deletions.status(input.id));
    } catch {
      throw new TRPCError({ code: 'BAD_REQUEST', message: 'History deletion requires reconciliation; inspect its persisted status' });
    }
  }
}
