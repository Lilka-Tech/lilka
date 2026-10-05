import { Injectable, Optional } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { DataSource } from 'typeorm';
import type { SkillFileEntity } from '../entities/skill-file.entity';
import { SkillFileRepository } from '../repositories/skill-file.repository';
import { assertSkillMemorySources } from '../services/skill-memory-source-guard';

@Injectable()
export class QuerySkillFilesUseCase {
  constructor(
    @InjectPinoLogger(QuerySkillFilesUseCase.name)
    private readonly logger: PinoLogger,
    private readonly skillFileRepository: SkillFileRepository,
    @Optional() @InjectDataSource() private readonly db?: DataSource,
  ) {}

  async execute(skillId: string): Promise<SkillFileEntity[]> {
    this.logger.debug(`input=${JSON.stringify({ skillId })}`);
    try {
      if (this.db) await assertSkillMemorySources(this.db, skillId);
      const files = await this.skillFileRepository.findBySkillId(skillId);
      this.logger.debug(`completed`);
      return files;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
