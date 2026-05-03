import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ResultHelper } from '@/server/shared/helpers/result.helper';
import { Result } from '@/server/shared/types/result-helper.type';
import { AgencyRepository, type AgencyWithSteps } from '../repositories/agency.repository';

@Injectable()
export class QueryAgenciesUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly agencyRepository: AgencyRepository,
  ) {}

  async execute(): Promise<Result<AgencyWithSteps[]>> {
    return ResultHelper.executeWithLogs(this.logger, `input=${JSON.stringify({})}`, () => this.agencyRepository.findAll());
  }
}
