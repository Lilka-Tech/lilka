import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ResultHelper } from '@/server/shared/helpers/result.helper';
import { Result } from '@/server/shared/types/result-helper.type';
import { SkillRepository, type SkillWithFiles } from '../repositories/skill.repository';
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

  async execute(options: QuerySkillsOptions = {}): Promise<Result<SkillWithFiles[]>> {
    return ResultHelper.executeWithLogs(this.logger, `input=${JSON.stringify(options)}`, async () => {
      const skills = await this.skillRepository.findAll();
      return options.includeInvalid ? skills : skills.filter((s) => !this.validator.isInvalid(s));
    });
  }
}
