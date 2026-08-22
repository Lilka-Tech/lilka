import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { SkillEntity } from '@/server/lilka/skills/domain/entities/skill.entity';
import { QuerySkillsUseCase } from '@/server/lilka/skills/domain/use-cases/query-skills.use-case';
import { SkillContract } from '../../domain/contracts/skill.contract';

@Injectable()
export class SkillAdapter implements SkillContract {
  constructor(
    @InjectPinoLogger(SkillAdapter.name)
    private readonly logger: PinoLogger,
    private readonly querySkillsUseCase: QuerySkillsUseCase,
  ) {}

  async querySkills(): Promise<SkillEntity[]> {
    this.logger.info('input={}');
    try {
      const [skills, queryError] = await this.querySkillsUseCase.execute();
      if (queryError || !skills) {
        const error = queryError ?? new Error('Failed to query skills');
        this.logger.error(`error=${error.message}`);
        throw error;
      }
      this.logger.debug('completed');
      return skills;
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      this.logger.error(`error=${error.message}`);
      throw error;
    }
  }
}
