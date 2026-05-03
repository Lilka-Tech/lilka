import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ResultHelper } from '@/server/shared/helpers/result.helper';
import { Result } from '@/server/shared/types/result-helper.type';
import { AgencyRepository, type AgencyWithSteps } from '../repositories/agency.repository';

@Injectable()
export class QueryAgencyByIdUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly agencyRepository: AgencyRepository,
  ) {}

  async execute(id: string): Promise<Result<AgencyWithSteps | null>> {
    return ResultHelper.executeWithLogs(this.logger, `input=${JSON.stringify({ id })}`, () => this.agencyRepository.findById(id));
  }
}
