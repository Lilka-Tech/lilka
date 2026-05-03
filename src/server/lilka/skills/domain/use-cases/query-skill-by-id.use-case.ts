import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ResultHelper } from '@/server/shared/helpers/result.helper';
import { Result } from '@/server/shared/types/result-helper.type';
import type { SkillEntity } from '../entities/skill.entity';
import { SkillRepository } from '../repositories/skill.repository';

@Injectable()
export class QuerySkillByIdUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly skillRepository: SkillRepository,
  ) {}

  async execute(id: string): Promise<Result<SkillEntity | null>> {
    return ResultHelper.executeWithLogs(this.logger, `input=${JSON.stringify({ id })}`, async () => {
      return this.skillRepository.findById(id);
    });
  }
}
