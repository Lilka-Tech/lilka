import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { SkillEntity } from '../entities/skill.entity';
import { SkillRepository } from '../repositories/skill.repository';
import { SkillValidatorService } from '../services/skill-validator.service';

export interface QuerySkillsOptions {
  /** When true, returns every skill including rows flagged as invalid/legacy. */
  includeInvalid?: boolean;
}

@Injectable()
export class QuerySkillsUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly skillRepository: SkillRepository,
    private readonly validator: SkillValidatorService,
  ) {}

  async execute(options: QuerySkillsOptions = {}): Promise<SkillEntity[]> {
    this.logger.info(`input=${JSON.stringify(options)}`);
    try {
      const skills = await this.skillRepository.findAll();
      const filtered = options.includeInvalid ? skills : skills.filter((s) => !this.validator.isInvalid(s));
      this.logger.info(`completed hidden=${skills.length - filtered.length}`);
      return filtered;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
