import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { SkillEntity } from '../entities/skill.entity';
import { SkillRepository } from '../repositories/skill.repository';

@Injectable()
export class QuerySkillsByIdsUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly skillRepository: SkillRepository,
  ) {}

  async execute(ids: string[]): Promise<SkillEntity[]> {
    this.logger.info(`input=${JSON.stringify({ count: ids.length })}`);
    try {
      const skills = await this.skillRepository.findByIds(ids);
      this.logger.info(`completed`);
      return skills;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
