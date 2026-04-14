import { Injectable, Logger } from '@nestjs/common';
import { Result, ResultHelper } from '@/server/shared/common/result.helper';
import { AgencyServiceContract } from '../../domain/contracts/agency-service.contract';
import type { AgencyEntity } from '../../domain/entities/agency.entity';
import { AgencyService } from '../../domain/services/agency.service';

@Injectable()
export class AgencyAdapter extends AgencyServiceContract {
  private readonly logger = new Logger(AgencyAdapter.name);

  constructor(private readonly agencyService: AgencyService) {
    super();
  }

  async findAll(): Promise<Result<AgencyEntity[]>> {
    this.logger.log('Fetching all agencies via adapter');
    return ResultHelper.wrap(this.agencyService.queryAgencies());
  }

  async findById(id: string): Promise<Result<AgencyEntity>> {
    this.logger.log(`Fetching agency ${id} via adapter`);
    const agency = await this.agencyService.queryAgencyById(id);
    if (!agency) {
      return ResultHelper.fail(new Error(`Agency ${id} not found`));
    }
    return ResultHelper.ok(agency);
  }

  async create(data: any): Promise<Result<AgencyEntity>> {
    this.logger.log('Creating agency via adapter');
    return ResultHelper.wrap(this.agencyService.createAgency(data));
  }

  async update(id: string, data: any): Promise<Result<AgencyEntity>> {
    this.logger.log(`Updating agency ${id} via adapter`);
    return ResultHelper.wrap(this.agencyService.updateAgency({ id, ...data }));
  }

  async delete(id: string): Promise<Result<void>> {
    this.logger.log(`Deleting agency ${id} via adapter`);
    return ResultHelper.wrap(this.agencyService.deleteAgency(id));
  }

  async writeOutput(agencyId: string, output: string): Promise<Result<void>> {
    this.logger.log(`Writing output for agency ${agencyId} via adapter`);
    return ResultHelper.wrap(this.agencyService.writeOutput(agencyId, output));
  }
}
