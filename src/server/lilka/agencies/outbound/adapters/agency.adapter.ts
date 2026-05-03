import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ResultHelper } from '@/server/shared/helpers/result.helper';
import type { Result } from '@/server/shared/types/result-helper.type';
import { AgencyServiceContract } from '../../domain/contracts/agency-service.contract';
import type { AgencyEntity } from '../../domain/entities/agency.entity';
import { QueryAgencyByIdUseCase } from '../../domain/use-cases/query-agency-by-id.use-case';
import { WriteAgencyOutputUseCase } from '../../domain/use-cases/write-agency-output.use-case';

@Injectable()
export class AgencyAdapter implements AgencyServiceContract {
  constructor(
    private readonly logger: PinoLogger,
    private readonly queryAgencyByIdUseCase: QueryAgencyByIdUseCase,
    private readonly writeAgencyOutputUseCase: WriteAgencyOutputUseCase,
  ) {}

  async findById(id: string): Promise<Result<AgencyEntity>> {
    this.logger.info(`id=${id}`);
    try {
      const [agency, err] = await this.queryAgencyByIdUseCase.execute(id);
      if (err || !agency) {
        this.logger.info(`completed (not found)`);
        return ResultHelper.fail(err || new Error(`Agency ${id} not found`));
      }
      this.logger.info(`completed`);
      return ResultHelper.ok(agency);
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      this.logger.error(`error=${error.message}`);
      return ResultHelper.fail(error);
    }
  }

  async writeOutput(agencyId: string, output: string): Promise<void> {
    this.logger.info(`agencyId=${agencyId} outputLen=${output.length}`);
    await this.writeAgencyOutputUseCase.execute(agencyId, output);
    this.logger.info(`completed`);
  }
}
