import { Injectable, NotFoundException } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ResultHelper } from '@/server/shared/helpers/result.helper';
import { Result } from '@/server/shared/types/result-helper.type';

import type { AgencyCreateData } from '../dtos/agency.dto';
import { AgencyEntity } from '../entities/agency.entity';
import { AgencyRepository } from '../repositories/agency.repository';
import { QueryAgencyByIdUseCase } from './query-agency-by-id.use-case';

export type { AgencyCreateData };

@Injectable()
export class CreateAgencyUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly agencyRepository: AgencyRepository,
    private readonly queryAgencyByIdUseCase: QueryAgencyByIdUseCase,
  ) {}

  async execute(data: AgencyCreateData): Promise<Result<AgencyEntity>> {
    return ResultHelper.executeWithLogs(this.logger, `input=${JSON.stringify({ name: data.name })}`, async () => {
      const saved = await this.agencyRepository.create(data as Partial<AgencyEntity>);
      const [result, error] = await this.queryAgencyByIdUseCase.execute(saved.id);

      if (error || !result) {
        throw error || new NotFoundException(`Agency ${saved.id} not found`);
      }

      return result;
    });
  }
}
