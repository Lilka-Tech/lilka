import { Inject, Injectable } from '@nestjs/common';
import { AgencyServiceContract } from '@/server/lilka/agencies/domain/contracts/agency-service.contract';
import { Result } from '@/server/shared/helpers/result.helper';
import { AgencyContract } from '../../domain/contracts/agency.contract';
import { PinoLogger } from 'nestjs-pino';

@Injectable()
export class AgencyAdapter extends AgencyContract {
  constructor(
    private readonly logger: PinoLogger,
    @Inject(AgencyServiceContract)
    private readonly agencyService: AgencyServiceContract,
  ) {
    super();
    this.logger.setContext(AgencyAdapter.name);
  }

  queryAgencyById(id: string): Promise<Result<any>> {
    this.logger.info(`Querying agency ${id} via tasks adapter`);
    return this.agencyService.findById(id);
  }
}
