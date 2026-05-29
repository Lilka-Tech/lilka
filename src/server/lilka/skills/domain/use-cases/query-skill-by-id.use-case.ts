import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { ResultHelper } from '@/server/shared/helpers/result.helper';
import type { Result } from '@/server/shared/types/result-helper.type';
import type { SkillEntity } from '../entities/skill.entity';
import { SkillRepository } from '../repositories/skill.repository';

@Injectable()
export class QuerySkillByIdUseCase {
  constructor(
    @InjectPinoLogger(QuerySkillByIdUseCase.name)
    private readonly logger: PinoLogger,
    private readonly skillRepository: SkillRepository,
  ) {}

  async execute(id: string): Promise<Result<SkillEntity | null>> {
    this.logger.info(`input=${JSON.stringify({ id })}`);
    const result = await ResultHelper.execute(async () => {
      return this.skillRepository.findById(id);
    });
    this.logger.info(result[1] ? `error=${result[1].message}` : 'completed');
    return result;
  }
}
