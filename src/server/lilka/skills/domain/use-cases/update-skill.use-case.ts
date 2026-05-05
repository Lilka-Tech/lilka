import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ResultHelper } from '@/server/shared/helpers/result.helper';
import { Result } from '@/server/shared/types/result-helper.type';

import type { SkillUpdateData } from '../dtos/skill.dto';
import type { SkillEntity } from '../entities/skill.entity';
import { SkillRepository } from '../repositories/skill.repository';

export type { SkillUpdateData };

@Injectable()
export class UpdateSkillUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly skillRepository: SkillRepository,
  ) {}

  async execute(data: SkillUpdateData): Promise<Result<SkillEntity | null>> {
    return ResultHelper.executeWithLogs(this.logger, `input=${JSON.stringify({ id: data.id })}`, async () => {
      const result = await this.skillRepository.update(data);

      return result;
    });
  }
}
