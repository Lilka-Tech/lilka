import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { Result, ResultHelper } from '@/server/shared/helpers/result.helper';
import { TriggerServiceContract } from '../../domain/contracts/trigger-service.contract';
import { TriggerEntity } from '../../domain/entities/trigger.entity';
import { ActivateTriggerUseCase } from '../../domain/use-cases/activate-trigger.use-case';
import { CreateTriggerUseCase } from '../../domain/use-cases/create-trigger.use-case';
import { DeactivateTriggerUseCase } from '../../domain/use-cases/deactivate-trigger.use-case';
import { DeleteTriggerUseCase } from '../../domain/use-cases/delete-trigger.use-case';
import { QueryTriggerByIdUseCase } from '../../domain/use-cases/query-trigger-by-id.use-case';
import { QueryTriggersUseCase } from '../../domain/use-cases/query-triggers.use-case';
import { UpdateTriggerUseCase } from '../../domain/use-cases/update-trigger.use-case';

@Injectable()
export class TriggersAdapter extends TriggerServiceContract {
  constructor(
    private readonly logger: PinoLogger,
    private readonly queryTriggersUseCase: QueryTriggersUseCase,
    private readonly queryTriggerByIdUseCase: QueryTriggerByIdUseCase,
    private readonly createTriggerUseCase: CreateTriggerUseCase,
    private readonly updateTriggerUseCase: UpdateTriggerUseCase,
    private readonly deleteTriggerUseCase: DeleteTriggerUseCase,
    private readonly activateTriggerUseCase: ActivateTriggerUseCase,
    private readonly deactivateTriggerUseCase: DeactivateTriggerUseCase,
  ) {
    super();
  }

  async findAll(): Promise<Result<TriggerEntity[]>> {
    this.logger.info('Fetching all triggers via adapter');
    return ResultHelper.wrap(this.queryTriggersUseCase.execute());
  }

  async findById(id: string): Promise<Result<TriggerEntity>> {
    this.logger.info({ id }, 'Fetching trigger via adapter');
    const result = await this.queryTriggerByIdUseCase.execute(id);
    if (!result) {
      return ResultHelper.fail(new Error(`Trigger ${id} not found`));
    }
    return ResultHelper.ok(result);
  }

  async findByType(type: string): Promise<Result<TriggerEntity[]>> {
    this.logger.info({ type }, 'Fetching triggers by type via adapter');
    const all = await this.queryTriggersUseCase.execute();
    return ResultHelper.ok(all.filter((t) => t.type === type));
  }

  async create(data: any): Promise<Result<TriggerEntity>> {
    this.logger.info('Creating trigger via adapter');
    return ResultHelper.wrap(this.createTriggerUseCase.execute(data));
  }

  async update(id: string, data: any): Promise<Result<TriggerEntity>> {
    this.logger.info({ id }, 'Updating trigger via adapter');
    const result = await this.updateTriggerUseCase.execute({ id, ...data });
    if (!result) {
      return ResultHelper.fail(new Error(`Trigger ${id} not found`));
    }
    return ResultHelper.ok(result);
  }

  async delete(id: string): Promise<Result<void>> {
    this.logger.info({ id }, 'Deleting trigger via adapter');
    await this.deleteTriggerUseCase.execute(id);
    return ResultHelper.ok(undefined);
  }

  async activate(id: string): Promise<Result<void>> {
    this.logger.info({ id }, 'Activating trigger via adapter');
    await this.activateTriggerUseCase.execute(id);
    return ResultHelper.ok(undefined);
  }

  async deactivate(id: string): Promise<Result<void>> {
    this.logger.info({ id }, 'Deactivating trigger via adapter');
    await this.deactivateTriggerUseCase.execute(id);
    return ResultHelper.ok(undefined);
  }
}
