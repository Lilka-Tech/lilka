import { Injectable, Optional } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { DataSource } from 'typeorm';
import type { SkillEntity } from '../entities/skill.entity';
import { SkillRepository } from '../repositories/skill.repository';
import { assertSkillMemorySources } from '../services/skill-memory-source-guard';

@Injectable()
export class QuerySkillsByIdsUseCase {
  constructor(
    @InjectPinoLogger(QuerySkillsByIdsUseCase.name)
    private readonly logger: PinoLogger,
    private readonly skillRepository: SkillRepository,
    @Optional() @InjectDataSource() private readonly db?: DataSource,
  ) {}

  async execute(ids: string[]): Promise<SkillEntity[]> {
    if (this.db) for (const id of ids) await assertSkillMemorySources(this.db, id);
    this.logger.debug(`input=${JSON.stringify({ count: ids.length })}`);
    try {
      const skills = await this.skillRepository.findByIds(ids);
      this.logger.debug(`completed`);
      return skills;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
