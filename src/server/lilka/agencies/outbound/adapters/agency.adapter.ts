import { Injectable } from '@nestjs/common';
import { Result, ResultHelper } from '@/server/shared/helpers/result.helper';
import { AgencyServiceContract } from '../../domain/contracts/agency-service.contract';
import type { AgencyEntity } from '../../domain/entities/agency.entity';
import { CreateAgencyUseCase } from '../../domain/use-cases/create-agency.use-case';
import { DeleteAgencyUseCase } from '../../domain/use-cases/delete-agency.use-case';
import { QueryAgenciesUseCase } from '../../domain/use-cases/query-agencies.use-case';
import { QueryAgencyByIdUseCase } from '../../domain/use-cases/query-agency-by-id.use-case';
import { UpdateAgencyUseCase } from '../../domain/use-cases/update-agency.use-case';
import { WriteAgencyOutputUseCase } from '../../domain/use-cases/write-agency-output.use-case';
import { PinoLogger } from 'nestjs-pino';

@Injectable()
export class AgencyAdapter extends AgencyServiceContract {
  constructor(
    private readonly logger: PinoLogger,
    private readonly queryAgenciesUseCase: QueryAgenciesUseCase,
    private readonly queryAgencyByIdUseCase: QueryAgencyByIdUseCase,
    private readonly createAgencyUseCase: CreateAgencyUseCase,
    private readonly updateAgencyUseCase: UpdateAgencyUseCase,
    private readonly deleteAgencyUseCase: DeleteAgencyUseCase,
    private readonly writeAgencyOutputUseCase: WriteAgencyOutputUseCase,
  ) {
    super();
    this.logger.setContext(AgencyAdapter.name);
  }

  async findAll(): Promise<Result<AgencyEntity[]>> {
    this.logger.info('Fetching all agencies via adapter');
    return ResultHelper.wrap(this.queryAgenciesUseCase.execute());
  }

  async findById(id: string): Promise<Result<AgencyEntity>> {
    this.logger.info(`Fetching agency ${id} via adapter`);
    const agency = await this.queryAgencyByIdUseCase.execute(id);
    if (!agency) {
      return ResultHelper.fail(new Error(`Agency ${id} not found`));
    }
    return ResultHelper.ok(agency);
  }

  async create(data: any): Promise<Result<AgencyEntity>> {
    this.logger.info('Creating agency via adapter');
    return ResultHelper.wrap(this.createAgencyUseCase.execute(data));
  }

  async update(id: string, data: any): Promise<Result<AgencyEntity>> {
    this.logger.info(`Updating agency ${id} via adapter`);
    return ResultHelper.wrap(
      this.updateAgencyUseCase.execute({ id, ...data }) as Promise<AgencyEntity>,
    );
  }

  async delete(id: string): Promise<Result<void>> {
    this.logger.info(`Deleting agency ${id} via adapter`);
    return ResultHelper.wrap(this.deleteAgencyUseCase.execute(id));
  }

  async writeOutput(agencyId: string, output: string): Promise<Result<void>> {
    this.logger.info(`Writing output for agency ${agencyId} via adapter`);
    return ResultHelper.wrap(this.writeAgencyOutputUseCase.execute(agencyId, output));
  }
}
