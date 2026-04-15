import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { Result, ResultHelper } from '@/server/shared/helpers/result.helper';
import { StepServiceContract } from '../../domain/contracts/step-service.contract';
import type { StepEntity } from '../../domain/entities/step.entity';
import { CreateStepUseCase } from '../../domain/use-cases/create-step.use-case';
import { DeleteStepUseCase } from '../../domain/use-cases/delete-step.use-case';
import { QueryStepByIdUseCase } from '../../domain/use-cases/query-step-by-id.use-case';
import { QueryStepsUseCase } from '../../domain/use-cases/query-steps.use-case';
import { QueryStepsByAgencyUseCase } from '../../domain/use-cases/query-steps-by-agency.use-case';
import { UpdateStepUseCase } from '../../domain/use-cases/update-step.use-case';

@Injectable()
export class StepAdapter extends StepServiceContract {
  constructor(
    private readonly logger: PinoLogger,
    private readonly queryStepsUseCase: QueryStepsUseCase,
    private readonly queryStepByIdUseCase: QueryStepByIdUseCase,
    private readonly queryStepsByAgencyUseCase: QueryStepsByAgencyUseCase,
    private readonly createStepUseCase: CreateStepUseCase,
    private readonly updateStepUseCase: UpdateStepUseCase,
    private readonly deleteStepUseCase: DeleteStepUseCase,
  ) {
    super();
    this.logger.setContext(StepAdapter.name);
  }

  async findAll(options?: {
    limit?: number;
    offset?: number;
  }): Promise<Result<{ data: StepEntity[]; total: number }>> {
    this.logger.info('Fetching all steps via adapter');
    return ResultHelper.wrap(this.queryStepsUseCase.execute(options));
  }

  async findById(id: string): Promise<Result<StepEntity>> {
    this.logger.info(`Fetching step ${id} via adapter`);
    const step = await this.queryStepByIdUseCase.execute(id);
    if (!step) {
      return ResultHelper.fail(new Error(`Step ${id} not found`));
    }
    return ResultHelper.ok(step);
  }

  async findByAgency(agencyId: string): Promise<Result<StepEntity[]>> {
    this.logger.info(`Fetching steps for agency ${agencyId} via adapter`);
    return ResultHelper.wrap(this.queryStepsByAgencyUseCase.execute(agencyId));
  }

  async create(data: any): Promise<Result<StepEntity>> {
    this.logger.info('Creating step via adapter');
    return ResultHelper.wrap(this.createStepUseCase.execute(data));
  }

  async update(data: any): Promise<Result<StepEntity>> {
    this.logger.info(`Updating step ${data.id} via adapter`);
    return ResultHelper.wrap(this.updateStepUseCase.execute(data));
  }

  async delete(id: string): Promise<Result<void>> {
    this.logger.info(`Deleting step ${id} via adapter`);
    return ResultHelper.wrap(this.deleteStepUseCase.execute(id).then(() => {}));
  }
}
