import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ResultHelper } from '@/server/shared/helpers/result.helper';
import { Result } from '@/server/shared/types/result-helper.type';
import { AgencyRepository } from '../repositories/agency.repository';

@Injectable()
export class DeleteAgencyUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly agencyRepository: AgencyRepository,
  ) {}

  async execute(id: string): Promise<Result<void>> {
    return ResultHelper.executeWithLogs(this.logger, `input=${JSON.stringify({ id })}`, () => this.agencyRepository.delete(id));
  }
}
