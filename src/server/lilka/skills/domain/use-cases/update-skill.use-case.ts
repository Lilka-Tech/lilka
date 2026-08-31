import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { ResultHelper } from '@/server/shared/helpers/result.helper';
import type { Result } from '@/server/shared/types/result-helper.type';
import type { SkillEntity } from '../entities/skill.entity';
import { SkillRepository } from '../repositories/skill.repository';
import type { SkillUpdateData } from '../types/skill.types';

export type { SkillUpdateData };

@Injectable()
export class UpdateSkillUseCase {
  constructor(
    @InjectPinoLogger(UpdateSkillUseCase.name)
    private readonly logger: PinoLogger,
    private readonly skillRepository: SkillRepository,
  ) {}

  async execute(data: SkillUpdateData): Promise<Result<SkillEntity | null>> {
    this.logger.debug(`input=${JSON.stringify({ id: data.id })}`);
    const result = await ResultHelper.execute(async () => {
      const current = await this.skillRepository.findById(data.id);
      if (current?.originCapabilityId) throw new BadRequestException('Plugin-projected skills are read-only; update the source plugin instead');
      const result = await this.skillRepository.update(data);

      return result;
    });
    if (result[1]) this.logger.warn(`error=${result[1].message}`);
    else this.logger.debug('completed');
    return result;
  }
}
