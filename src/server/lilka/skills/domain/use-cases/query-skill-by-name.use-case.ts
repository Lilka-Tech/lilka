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

  async execute(name: string): Promise<SkillEntity | null> {
    this.logger.info(`input=${JSON.stringify({ name })}`);
    try {
      const skill = await this.skillRepository.findByName(name);
      this.logger.info(`completed`);
      return skill;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
