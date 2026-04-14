import { Injectable, Logger } from '@nestjs/common';
import { Result, ResultHelper } from '@/server/shared/common/result.helper';
import { TriggerServiceContract } from '../../domain/contracts/trigger-service.contract';
import { TriggerEntity } from '../../domain/entities/trigger.entity';
import { TriggerService } from '../../domain/services/trigger.service';

@Injectable()
export class TriggersAdapter extends TriggerServiceContract {
  private readonly logger = new Logger(TriggersAdapter.name);

  constructor(private readonly triggerService: TriggerService) {
    super();
  }

  async findAll(): Promise<Result<TriggerEntity[]>> {
    this.logger.log('Fetching all triggers via adapter');
    return ResultHelper.wrap(this.triggerService.queryTriggers());
  }

  async findById(id: string): Promise<Result<TriggerEntity>> {
    this.logger.log(`Fetching trigger ${id} via adapter`);
    const result = await this.triggerService.queryTriggerById(id);
    if (!result) {
      return ResultHelper.fail(new Error(`Trigger ${id} not found`));
    }
    return ResultHelper.ok(result);
  }

  async findByType(type: string): Promise<Result<TriggerEntity[]>> {
    this.logger.log(`Fetching triggers of type ${type} via adapter`);
    const all = await this.triggerService.queryTriggers();
    return ResultHelper.ok(all.filter((t) => t.type === type));
  }

  async create(data: any): Promise<Result<TriggerEntity>> {
    this.logger.log('Creating trigger via adapter');
    return ResultHelper.wrap(this.triggerService.createTrigger(data));
  }

  async update(id: string, data: any): Promise<Result<TriggerEntity>> {
    this.logger.log(`Updating trigger ${id} via adapter`);
    const result = await this.triggerService.updateTrigger({ id, ...data });
    if (!result) {
      return ResultHelper.fail(new Error(`Trigger ${id} not found`));
    }
    return ResultHelper.ok(result);
  }

  async delete(id: string): Promise<Result<void>> {
    this.logger.log(`Deleting trigger ${id} via adapter`);
    await this.triggerService.deleteTrigger(id);
    return ResultHelper.ok(undefined);
  }

  async activate(id: string): Promise<Result<void>> {
    this.logger.log(`Activating trigger ${id} via adapter`);
    await this.triggerService.activate(id);
    return ResultHelper.ok(undefined);
  }

  async deactivate(id: string): Promise<Result<void>> {
    this.logger.log(`Deactivating trigger ${id} via adapter`);
    await this.triggerService.deactivate(id);
    return ResultHelper.ok(undefined);
  }
}
