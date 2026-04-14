import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { SkillEntity } from '../entities/skill.entity';
import { SkillRepositoryService } from '../repositories/skill.repository';

@Injectable()
export class QuerySkillByNameUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly skillRepository: SkillRepositoryService,
  ) {}

  async execute(name: string): Promise<SkillEntity | null> {
    this.logger.info({ name }, 'Fetching skill by name');
    return this.skillRepository.findByName(name);
  }
}
