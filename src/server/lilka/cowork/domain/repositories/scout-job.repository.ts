import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { PinoLogger } from 'nestjs-pino';
import { IsNull, LessThanOrEqual, Repository } from 'typeorm';
import type { ClassificationResult } from '../dtos/cowork.dto';
import { ScoutJobEntity, type ScoutJobStatus } from '../entities/scout-job.entity';

@Injectable()
export class ScoutJobRepository {
  constructor(
    private readonly logger: PinoLogger,
    @InjectRepository(ScoutJobEntity)
    private readonly repo: Repository<ScoutJobEntity>,
  ) {}

  async enqueue(path: string, userProfileId: string | undefined, priority: number): Promise<ScoutJobEntity> {
    this.logger.info(`input=${JSON.stringify({ path, userProfileId, priority })}`);
    const existing = await this.repo.findOne({ where: { path, userProfileId: userProfileId ?? IsNull() } });
    if (existing) {
      existing.status = 'queued';
      existing.priority = Math.max(existing.priority ?? 0, priority);
      existing.nextRunAt = new Date();
      existing.lastError = null;
      const saved = await this.repo.save(existing);
      this.logger.info('completed updated');
      return saved;
    }
    const saved = await this.repo.save(this.repo.create({ path, userProfileId: userProfileId ?? null, priority, nextRunAt: new Date() }));
    this.logger.info('completed created');
    return saved;
  }

  async findDue(limit: number): Promise<ScoutJobEntity[]> {
    const result = await this.repo.find({
      where: { status: 'queued' as ScoutJobStatus, nextRunAt: LessThanOrEqual(new Date()) },
      order: { priority: 'DESC', nextRunAt: 'ASC' },
      take: limit,
    });
    return result;
  }

  async findCompletedByPath(path: string, userProfileId?: string): Promise<ScoutJobEntity | null> {
    return this.repo.findOne({ where: { path, userProfileId: userProfileId ?? IsNull(), status: 'completed' } });
  }

  async markRunning(id: string): Promise<void> {
    await this.repo.update(id, { status: 'running' });
  }

  async markCompleted(id: string, classificationSnapshot: ClassificationResult[]): Promise<void> {
    await this.repo.update(id, { status: 'completed', classificationSnapshot, lastError: null });
  }

  async markFailed(job: ScoutJobEntity, error: string): Promise<void> {
    const attempts = (job.attempts ?? 0) + 1;
    await this.repo.update(job.id, {
      status: attempts >= 5 ? 'failed' : 'queued',
      attempts,
      lastError: error,
      nextRunAt: new Date(Date.now() + Math.min(60_000 * 2 ** attempts, 30 * 60_000)),
    });
  }
}
