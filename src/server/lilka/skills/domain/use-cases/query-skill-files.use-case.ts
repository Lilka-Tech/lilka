import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { SkillFileEntity } from '../entities/skill-file.entity';
import { SkillFileRepositoryService } from '../repositories/skill-file.repository';

@Injectable()
export class QuerySkillFilesUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly skillFileRepository: SkillFileRepositoryService,
  ) {}

  async execute(skillId: string): Promise<SkillFileEntity[]> {
    this.logger.info({ skillId }, 'Fetching skill files');
    return this.skillFileRepository.findBySkillId(skillId);
  }
}
