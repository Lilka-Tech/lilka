import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { PinoLogger } from 'nestjs-pino';
import { Repository } from 'typeorm';
import { ScoutCursorEntity } from '../entities/scout-cursor.entity';

@Injectable()
export class ScoutCursorRepository {
  constructor(
    private readonly logger: PinoLogger,
    @InjectRepository(ScoutCursorEntity)
    private readonly repo: Repository<ScoutCursorEntity>,
  ) {}

  async findByPath(path: string): Promise<ScoutCursorEntity | null> {
    this.logger.info(`input=${path}`);
    const result = await this.repo.findOne({ where: { path } });
    this.logger.info('completed');
    return result;
  }

  async upsert(path: string, lastSeenAt: Date): Promise<ScoutCursorEntity> {
    this.logger.info(`input=${JSON.stringify({ path, lastSeenAt })}`);
    const existing = await this.repo.findOne({ where: { path } });
    if (existing) {
      existing.lastSeenAt = lastSeenAt;
      const updated = await this.repo.save(existing);
      this.logger.info('completed updated');
      return updated;
    }
    const entity = this.repo.create({ path, lastSeenAt });
    const created = await this.repo.save(entity);
    this.logger.info('completed created');
    return created;
  }
}
