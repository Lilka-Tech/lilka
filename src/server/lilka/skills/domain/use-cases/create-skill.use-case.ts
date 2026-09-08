import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, type PinoLogger } from 'nestjs-pino';
import { ResultHelper } from '@/server/shared/helpers/result.helper';
import type { Result } from '@/server/shared/types/result-helper.type';
import type { SkillEntity } from '../entities/skill.entity';
import { SkillMutationService } from '../services/skill-mutation.service';
import type { SkillCreateData } from '../types/skill.types';

export type { SkillCreateData };

@Injectable()
export class CreateSkillUseCase {
  constructor(
    @InjectPinoLogger(CreateSkillUseCase.name) private readonly logger: PinoLogger,
    private readonly mutations: SkillMutationService,
  ) {}
  async execute(data: SkillCreateData): Promise<Result<SkillEntity | null>> {
    const result = await ResultHelper.execute(() => this.mutations.create(data));
    if (result[1]) this.logger.warn(`Skill mutation failed: ${result[1].message}`);
    return result;
  }
}
