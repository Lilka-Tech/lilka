import { Injectable, Optional } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { DataSource } from 'typeorm';
import { ResultHelper } from '@/server/shared/helpers/result.helper';
import type { Result } from '@/server/shared/types/result-helper.type';
import type { SkillEntity } from '../entities/skill.entity';
import { SkillRepository } from '../repositories/skill.repository';
import { assertSkillMemorySources } from '../services/skill-memory-source-guard';

@Injectable()
export class QuerySkillByIdUseCase {
  constructor(
    @InjectPinoLogger(QuerySkillByIdUseCase.name)
    private readonly logger: PinoLogger,
    private readonly skillRepository: SkillRepository,
    @Optional() @InjectDataSource() private readonly db?: DataSource,
  ) {}

  async execute(id: string): Promise<Result<SkillEntity | null>> {
    this.logger.debug(`input=${JSON.stringify({ id })}`);
    const result = await ResultHelper.execute(async () => {
      if (this.db) await assertSkillMemorySources(this.db, id);
      return this.skillRepository.findById(id);
    });
    if (result[1]) this.logger.warn(`error=${result[1].message}`);
    else this.logger.debug('completed');
    return result;
  }
}
