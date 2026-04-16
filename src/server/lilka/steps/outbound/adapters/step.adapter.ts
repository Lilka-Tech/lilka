import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { StepServiceContract } from '../../domain/contracts/step-service.contract';
import { StepEntity } from '../../domain/entities/step.entity';
import { QueryStepsByAgencyUseCase } from '../../domain/use-cases/query-steps-by-agency.use-case';

@Injectable()
export class StepAdapter extends StepServiceContract {
  constructor(
    private readonly logger: PinoLogger,
    private readonly queryStepsByAgencyUseCase: QueryStepsByAgencyUseCase,
  ) {
    super();
  }

  async findByAgency(agencyId: string): Promise<StepEntity[]> {
    this.logger.info(`agencyId=${agencyId}`);
    const result = await this.queryStepsByAgencyUseCase.execute(agencyId);
    this.logger.info(`completed`);
    return result;
  }
}
