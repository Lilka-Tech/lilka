import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { PinoLogger } from 'nestjs-pino';
import { IsNull, Repository } from 'typeorm';
import { ScoutCursorEntity } from '../entities/scout-cursor.entity';

@Injectable()
export class ScoutCursorRepository {
  constructor(
    private readonly logger: PinoLogger,
    @InjectRepository(ScoutCursorEntity)
    private readonly repo: Repository<ScoutCursorEntity>,
  ) {}

  async findByPath(path: string, userProfileId?: string): Promise<ScoutCursorEntity | null> {
    this.logger.info(`input=${path}`);
    const result = await this.repo.findOne({ where: { path, userProfileId: userProfileId ?? IsNull() } });
    this.logger.info('completed');
    return result;
  }

  async upsert(path: string, lastSeenAt: Date, userProfileId?: string): Promise<ScoutCursorEntity> {
    this.logger.info(`input=${JSON.stringify({ path, lastSeenAt })}`);
    const existing = await this.repo.findOne({ where: { path, userProfileId: userProfileId ?? IsNull() } });
    if (existing) {
      existing.lastSeenAt = lastSeenAt;
      const updated = await this.repo.save(existing);
      this.logger.info('completed updated');
      return updated;
    }
    const entity = this.repo.create({ path, lastSeenAt, userProfileId: userProfileId ?? null });
    const created = await this.repo.save(entity);
    this.logger.info('completed created');
    return created;
  }

  async findRecent(limit: number, userProfileId?: string): Promise<ScoutCursorEntity[]> {
    this.logger.info(`input=${JSON.stringify({ limit, userProfileId })}`);
    const result = await this.repo.find({
      where: { userProfileId: userProfileId ?? IsNull() },
      order: { lastSeenAt: 'DESC' },
      take: limit,
    });
    this.logger.info(`completed rows=${result.length}`);
    return result;
  }

  async backfillUserProfileId(userProfileId: string): Promise<number> {
    const result = await this.repo.createQueryBuilder().update(ScoutCursorEntity).set({ userProfileId }).where('userProfileId IS NULL').execute();
    return result.affected ?? 0;
  }
}
