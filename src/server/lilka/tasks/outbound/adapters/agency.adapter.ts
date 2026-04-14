import { Inject, Injectable, Logger } from '@nestjs/common';
import { AgencyServiceContract } from '@/server/lilka/agencies/domain/contracts/agency-service.contract';
import { Result } from '@/server/shared/common/result.helper';
import { AgencyContract } from '../../domain/contracts/agency.contract';

@Injectable()
export class AgencyAdapter extends AgencyContract {
  private readonly logger = new Logger(AgencyAdapter.name);

  constructor(
    @Inject(AgencyServiceContract)
    private readonly agencyService: AgencyServiceContract,
  ) {
    super();
  }

  queryAgencyById(id: string): Promise<Result<any>> {
    this.logger.log(`Querying agency ${id} via tasks adapter`);
    return this.agencyService.findById(id);
  }
}
