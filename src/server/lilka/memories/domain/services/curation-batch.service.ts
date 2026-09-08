import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, type EntityManager } from 'typeorm';
import { runSerializedManagerTransaction, runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import { CurationBatchEntity } from '../entities/curation-batch.entity';
import {
  type CurationAuthority,
  CurationAuthoritySchema,
  type CurationStageBindings,
  type HistorySourceReference,
  HistorySourceReferenceSchema,
} from '../history.types';
import { curationBatchKey } from './history-policy';

@Injectable()
export class CurationBatchService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  /** Called only after source authorization; never exposed directly to model tools. */
  async enqueue(
    input: { authority: Omit<CurationAuthority, 'batchId' | 'leaseToken'>; purpose: 'memory' | 'chronicle'; sources: HistorySourceReference[] },
    manager: EntityManager = this.dataSource.manager,
  ): Promise<CurationBatchEntity> {
    if (manager.connection !== this.dataSource) throw new Error('Curation transaction belongs to another database');
    if (!input.sources.length || input.sources.length > 1000) throw new Error('Curation requires between 1 and 1000 sources');
    const sources = input.sources.map((source) => HistorySourceReferenceSchema.parse(source));
    const authority = CurationAuthoritySchema.parse({ ...input.authority, batchId: randomUUID(), leaseToken: undefined });
    if (authority.reassessment && input.purpose !== 'memory') throw new Error('Reassessment requires memory purpose');
    const batchKey = curationBatchKey({
      scopeType: authority.target.type,
      scopeId: authority.target.id,
      purpose: input.purpose,
      sources,
      reassessment: authority.reassessment,
    });
    return runSerializedManagerTransaction(manager, async (manager) => {
      const repo = manager.getRepository(CurationBatchEntity);
      const existing = await repo.findOne({ where: { batchKey } });
      if (existing) {
        if (existing.authority.principalId !== authority.principalId) throw new Error('Batch belongs to another principal');
        return existing;
      }
      return repo.save(
        repo.create({
          id: authority.batchId,
          batchKey,
          purpose: input.purpose,
          authority,
          sources,
          state: 'pending',
          attempts: 0,
          leaseToken: null,
          leaseUntil: null,
          errorCode: null,
        }),
      );
    });
  }

  async claim(batchId: string, principalId: string, now = new Date(), stageBindings?: CurationStageBindings): Promise<CurationBatchEntity | null> {
    return this.claimKind(batchId, principalId, false, now, stageBindings);
  }

  /** Dedicated executor only; ordinary extraction never claims these batches. */
  async claimReassessment(batchId: string, principalId: string, now = new Date()): Promise<CurationBatchEntity | null> {
    return this.claimKind(batchId, principalId, true, now);
  }

  private async claimKind(
    batchId: string,
    principalId: string,
    reassessment: boolean,
    now: Date,
    stageBindings?: CurationStageBindings,
  ): Promise<CurationBatchEntity | null> {
    return runSerializedTransaction(this.dataSource, async (manager) => {
      const repo = manager.getRepository(CurationBatchEntity);
      const batch = await repo.findOne({ where: { id: batchId } });
      if (!batch || batch.authority.principalId !== principalId || batch.state !== 'pending') return null;
      if (Boolean(batch.authority.reassessment) !== reassessment) throw new Error('Record reassessment execution is not ready for this executor');
      if (reassessment && batch.purpose !== 'memory') throw new Error('Reassessment requires memory purpose');
      const occupied = await repo.find({ where: [{ state: 'running' }, { state: 'unknown' }] });
      if (occupied.some((other) => other.authority.target.type === batch.authority.target.type && other.authority.target.id === batch.authority.target.id))
        return null;
      batch.state = 'running';
      batch.errorCode = null;
      batch.leaseToken = randomUUID();
      batch.authority = CurationAuthoritySchema.parse({ ...batch.authority, leaseToken: batch.leaseToken, ...(!reassessment ? { stageBindings } : {}) });
      batch.leaseUntil = new Date(now.getTime() + 5 * 60_000);
      batch.attempts += 1;
      return repo.save(batch);
    });
  }

  /** Expired work may have written to a provider: require reconciliation, not blind retry. */
  async recoverExpired(now = new Date()): Promise<number> {
    return runSerializedTransaction(this.dataSource, async (manager) => {
      const result = await manager
        .getRepository(CurationBatchEntity)
        .createQueryBuilder()
        .update()
        .set({
          state: 'unknown',
          leaseToken: null,
          leaseUntil: null,
          errorCode: () =>
            "CASE WHEN errorCode IN ('CURATION_READ_BUDGET_EXHAUSTED', 'CURATION_PROVIDER_READ_FAILED') THEN errorCode ELSE 'LEASE_EXPIRED_RECONCILIATION_REQUIRED' END",
        })
        .where('state = :state AND leaseUntil <= :now', { state: 'running', now })
        .execute();
      return result.affected ?? 0;
    });
  }

  async finish(
    batchId: string,
    leaseToken: string,
    state: 'completed' | 'partial' | 'failed' | 'unknown',
    now = new Date(),
  ): Promise<'completed' | 'partial' | 'failed' | 'unknown'> {
    return runSerializedTransaction(this.dataSource, async (manager) => {
      const current = await manager.getRepository(CurationBatchEntity).findOneBy({ id: batchId, leaseToken });
      const coverageFailed = current?.errorCode === 'CURATION_READ_BUDGET_EXHAUSTED' || current?.errorCode === 'CURATION_PROVIDER_READ_FAILED';
      const finalState = state === 'completed' && coverageFailed ? 'partial' : state;
      const result = await manager
        .getRepository(CurationBatchEntity)
        .createQueryBuilder()
        .update()
        .set({
          state: finalState,
          leaseToken: null,
          leaseUntil: null,
          errorCode:
            finalState === 'completed'
              ? null
              : coverageFailed
                ? current!.errorCode
                : finalState === 'unknown'
                  ? 'PROVIDER_OR_EXECUTION_RECONCILIATION_REQUIRED'
                  : finalState === 'partial'
                    ? 'CURATION_INCOMPLETE'
                    : 'CURATION_FAILED',
        })
        .where('id = :batchId AND leaseToken = :leaseToken AND state = :running AND leaseUntil > :now', { batchId, leaseToken, running: 'running', now })
        .execute();
      if (result.affected !== 1) throw new Error('Curation lease is no longer valid');
      return finalState;
    });
  }
}
