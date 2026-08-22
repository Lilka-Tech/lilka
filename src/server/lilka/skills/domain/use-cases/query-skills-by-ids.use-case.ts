import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { SkillEntity } from '../entities/skill.entity';
import { SkillRepository } from '../repositories/skill.repository';

@Injectable()
export class QuerySkillsByIdsUseCase {
  constructor(
    @InjectPinoLogger(QuerySkillsByIdsUseCase.name)
    private readonly logger: PinoLogger,
    private readonly skillRepository: SkillRepository,
  ) {}

  async execute(ids: string[]): Promise<SkillEntity[]> {
    this.logger.debug(`input=${JSON.stringify({ count: ids.length })}`);
    try {
      const skills = await this.skillRepository.findByIds(ids);
      this.logger.debug(`completed`);
      return skills;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
