import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { SkillEntity } from '../entities/skill.entity';
import { SkillRepositoryService } from '../repositories/skill.repository';

@Injectable()
export class QuerySkillByIdUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly skillRepository: SkillRepositoryService,
  ) {}

  async execute(id: string): Promise<SkillEntity | null> {
    this.logger.info({ id }, 'Fetching skill by id');
    return this.skillRepository.findById(id);
  }
}
