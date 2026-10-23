import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { SkillEntity } from '../entities/skill.entity';
import { SkillRepository } from '../repositories/skill.repository';

@Injectable()
export class QuerySkillByNameUseCase {
  constructor(
    @InjectPinoLogger(QuerySkillByNameUseCase.name)
    private readonly logger: PinoLogger,
    private readonly skillRepository: SkillRepository,
  ) {}

  async execute(name: string, projectId?: string | null, systemTemplate = false): Promise<SkillEntity | null> {
    this.logger.debug(`input=${JSON.stringify({ name })}`);
    try {
      const skill = await this.skillRepository.findByName(name, projectId, systemTemplate);
      this.logger.debug(`completed`);
      return skill;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
