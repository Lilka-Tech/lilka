import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { SkillFileEntity } from '../entities/skill-file.entity';
import { SkillFileRepository } from '../repositories/skill-file.repository';

@Injectable()
export class QuerySkillFilesUseCase {
  constructor(
    @InjectPinoLogger(QuerySkillFilesUseCase.name)
    private readonly logger: PinoLogger,
    private readonly skillFileRepository: SkillFileRepository,
  ) {}

  async execute(skillId: string): Promise<SkillFileEntity[]> {
    this.logger.debug(`input=${JSON.stringify({ skillId })}`);
    try {
      const files = await this.skillFileRepository.findBySkillId(skillId);
      this.logger.debug(`completed`);
      return files;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
