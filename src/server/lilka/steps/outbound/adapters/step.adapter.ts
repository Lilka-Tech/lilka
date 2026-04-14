import { Injectable, Logger } from '@nestjs/common';
import { Result, ResultHelper } from '@/server/shared/common/result.helper';
import { StepServiceContract } from '../../domain/contracts/step-service.contract';
import type { StepEntity } from '../../domain/entities/step.entity';
import { StepService } from '../../domain/services/step.service';

@Injectable()
export class StepAdapter extends StepServiceContract {
  private readonly logger = new Logger(StepAdapter.name);

  constructor(private readonly stepService: StepService) {
    super();
  }

  async findAll(options?: {
    limit?: number;
    offset?: number;
  }): Promise<Result<{ data: StepEntity[]; total: number }>> {
    this.logger.log('Fetching all steps via adapter');
    return ResultHelper.wrap(this.stepService.querySteps(options));
  }

  async findById(id: string): Promise<Result<StepEntity>> {
    this.logger.log(`Fetching step ${id} via adapter`);
    const step = await this.stepService.queryStepById(id);
    if (!step) {
      return ResultHelper.fail(new Error(`Step ${id} not found`));
    }
    return ResultHelper.ok(step);
  }

  async findByAgency(agencyId: string): Promise<Result<StepEntity[]>> {
    this.logger.log(`Fetching steps for agency ${agencyId} via adapter`);
    return ResultHelper.wrap(this.stepService.queryStepsByAgency(agencyId));
  }

  async create(data: any): Promise<Result<StepEntity>> {
    this.logger.log('Creating step via adapter');
    return ResultHelper.wrap(this.stepService.createStep(data));
  }

  async update(data: any): Promise<Result<StepEntity>> {
    this.logger.log(`Updating step ${data.id} via adapter`);
    return ResultHelper.wrap(this.stepService.updateStep(data));
  }

  async delete(id: string): Promise<Result<void>> {
    this.logger.log(`Deleting step ${id} via adapter`);
    return ResultHelper.wrap(this.stepService.deleteStep(id).then(() => {}));
  }
}
