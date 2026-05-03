import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ResultHelper } from '@/server/shared/helpers/result.helper';
import { Result } from '@/server/shared/types/result-helper.type';
import type { AgencyUpdateData } from '../dtos/agency.dto';
import { AgencyEntity } from '../entities/agency.entity';
import { AgencyRepository } from '../repositories/agency.repository';
import { QueryAgencyByIdUseCase } from './query-agency-by-id.use-case';

export type { AgencyUpdateData };

@Injectable()
export class UpdateAgencyUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly agencyRepository: AgencyRepository,
    private readonly queryAgencyByIdUseCase: QueryAgencyByIdUseCase,
  ) {}

  async execute(data: AgencyUpdateData): Promise<Result<AgencyEntity | null>> {
    return ResultHelper.executeWithLogs(this.logger, `input=${JSON.stringify({ id: data.id })}`, async () => {
      const updateData = Object.fromEntries(Object.entries(data).filter(([k, v]) => v !== undefined && k !== 'id')) as Partial<AgencyEntity>;

      await this.agencyRepository.update(data.id, updateData);
      const [result, error] = await this.queryAgencyByIdUseCase.execute(data.id);
      if (error) throw error;

      return result;
    });
  }
}
