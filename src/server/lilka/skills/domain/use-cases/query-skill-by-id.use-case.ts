import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { SkillEntity } from '../entities/skill.entity';
import { SkillRepository } from '../repositories/skill.repository';

@Injectable()
export class QuerySkillByIdUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly skillRepository: SkillRepository,
  ) {}

  async execute(id: string): Promise<SkillEntity | null> {
    this.logger.info(`input=${JSON.stringify({ id })}`);
    try {
      const skill = await this.skillRepository.findById(id);
      this.logger.info(`completed`);
      return skill;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
