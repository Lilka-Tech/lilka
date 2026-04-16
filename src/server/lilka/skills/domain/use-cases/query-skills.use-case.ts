import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { SkillEntity } from '../entities/skill.entity';
import { SkillRepository } from '../repositories/skill.repository';

@Injectable()
export class QuerySkillsUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly skillRepository: SkillRepository,
  ) {}

  async execute(): Promise<SkillEntity[]> {
    this.logger.info(`input=${JSON.stringify({})}`);
    try {
      const skills = await this.skillRepository.findAll();
      this.logger.info(`completed`);
      return skills;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
