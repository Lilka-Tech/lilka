import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { SkillEntity } from '../entities/skill.entity';
import { SkillRepositoryService } from '../repositories/skill.repository';

@Injectable()
export class QuerySkillsByIdsUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly skillRepository: SkillRepositoryService,
  ) {}

  async execute(ids: string[]): Promise<SkillEntity[]> {
    this.logger.info({ count: ids.length }, 'Fetching skills by ids');
    return this.skillRepository.findByIds(ids);
  }
}
