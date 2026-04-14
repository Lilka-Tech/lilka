import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { SkillEntity } from '../entities/skill.entity';
import { SkillRepositoryService } from '../repositories/skill.repository';

@Injectable()
export class QuerySkillsUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly skillRepository: SkillRepositoryService,
  ) {}

  async execute(): Promise<SkillEntity[]> {
    this.logger.info('Fetching all skills');
    return this.skillRepository.findAll();
  }
}
