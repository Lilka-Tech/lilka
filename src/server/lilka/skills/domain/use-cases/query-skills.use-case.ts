import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { ResultHelper } from '@/server/shared/helpers/result.helper';
import type { Result } from '@/server/shared/types/result-helper.type';
import { SkillRepository, type SkillWithFiles } from '../repositories/skill.repository';
import { SkillValidatorService } from '../services/skill-validator.service';

export interface QuerySkillsOptions {
  /** When true, returns every skill including rows flagged as invalid/legacy. */
  includeInvalid?: boolean;
  projectId?: string;
  includeGlobal?: boolean;
  includeReadOnly?: boolean;
}

@Injectable()
export class QuerySkillsUseCase {
  constructor(
    @InjectPinoLogger(QuerySkillsUseCase.name)
    private readonly logger: PinoLogger,
    private readonly skillRepository: SkillRepository,
    private readonly validator: SkillValidatorService,
  ) {}

  async execute(options: QuerySkillsOptions = {}): Promise<Result<SkillWithFiles[]>> {
    this.logger.debug(`input=${JSON.stringify(options)}`);
    const result = await ResultHelper.execute(async () => {
      const skills = await this.skillRepository.findAll(options);
      const scoped = skills.filter((skill) => {
        if (options.projectId && skill.originProjectId !== options.projectId && !((options.includeGlobal ?? true) && !skill.originProjectId)) return false;
        if (!options.projectId && options.includeGlobal === false && !skill.originProjectId) return false;
        if (options.includeReadOnly === false && (!skill.originProjectId || Boolean(skill.originCapabilityId))) return false;
        return true;
      });
      return options.includeInvalid ? scoped : scoped.filter((s) => !this.validator.isInvalid(s));
    });
    if (result[1]) this.logger.warn(`error=${result[1].message}`);
    else this.logger.debug('completed');
    return result;
  }
}
