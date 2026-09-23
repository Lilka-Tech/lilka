import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, LessThanOrEqual, Repository } from 'typeorm';
import type { ReactionDispatch, ReactionRepository } from '../../application/reactions';
import { HookReactionDispatchEntity } from '../../domain/entities/hook-reaction-dispatch.entity';
import { HookReactionSnapshotMigrationSeed } from '../migration/hook-reaction-snapshot-migration.seed';

@Injectable()
export class TypeOrmReactionRepository implements ReactionRepository {
  constructor(
    @InjectRepository(HookReactionDispatchEntity) private readonly rows: Repository<HookReactionDispatchEntity>,
    private readonly migration?: HookReactionSnapshotMigrationSeed,
  ) {}
  async createUnique(input: Omit<ReactionDispatch, 'status' | 'attempt'>): Promise<ReactionDispatch> {
    await this.migration?.run();
    const existing = await this.rows.findOneBy({ hookExecutionId: input.hookExecutionId, actionId: input.actionId });
    if (existing) return this.toDispatch(existing);
    try {
      return this.toDispatch(await this.rows.save(this.rows.create({ ...input, status: 'pending', attempt: 0 })));
    } catch {
      return this.toDispatch(await this.rows.findOneByOrFail({ hookExecutionId: input.hookExecutionId, actionId: input.actionId }));
    }
  }
  async claim(id: string): Promise<ReactionDispatch | null> {
    await this.migration?.run();
    const result = await this.rows
      .createQueryBuilder()
      .update()
      .set({ status: 'running', claimedAt: new Date(), attempt: () => 'attempt + 1' })
      .where('id = :id AND status IN (:...statuses)', { id, statuses: ['pending', 'retry'] })
      .execute();
    return result.affected === 1 ? this.toDispatch(await this.rows.findOneByOrFail({ id })) : null;
  }
  async retry(id: string, errorCode: string) {
    await this.rows.update({ id }, { status: 'retry', failureCode: errorCode, claimedAt: null, claimedBy: null });
  }
  async complete(id: string) {
    await this.rows.update({ id }, { status: 'completed', failureCode: null });
  }
  async fail(id: string, errorCode: string) {
    await this.rows.update({ id }, { status: 'failed', failureCode: errorCode });
  }
  async recoverRunning(staleBefore = new Date()) {
    await this.migration?.run();
    const stale = await this.rows.findBy({ status: 'running', claimedAt: LessThanOrEqual(staleBefore) });
    if (stale.length) await this.rows.update({ id: In(stale.map(({ id }) => id)) }, { status: 'retry', claimedAt: null, claimedBy: null });
    const ready = await this.rows.findBy([{ status: 'pending' }, { status: 'retry' }]);
    return ready.map(({ id }) => id);
  }
  private toDispatch(row: HookReactionDispatchEntity): ReactionDispatch {
    return {
      id: row.id,
      hookExecutionId: row.hookExecutionId,
      actionId: row.actionId,
      status: row.status,
      attempt: row.attempt,
      ...(row.actionSnapshot ? { actionSnapshot: row.actionSnapshot } : {}),
      ...(row.failureCode ? { errorCode: row.failureCode } : {}),
    };
  }
}
