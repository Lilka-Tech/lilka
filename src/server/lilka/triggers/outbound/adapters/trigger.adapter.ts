import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { TriggerServiceContract } from '../../domain/contracts/trigger-service.contract';
import { TriggerEntity } from '../../domain/entities/trigger.entity';
import type { TriggerCreateData } from '../../domain/types/trigger-create-data.type';
import type { TriggerUpdateData } from '../../domain/types/trigger-update-data.type';
import { ChangeTriggerStatusUseCase } from '../../domain/use-cases/change-trigger-status.use-case';
import { CreateTriggerUseCase } from '../../domain/use-cases/create-trigger.use-case';
import { DeleteTriggerUseCase } from '../../domain/use-cases/delete-trigger.use-case';
import { UpdateTriggerUseCase } from '../../domain/use-cases/update-trigger.use-case';

@Injectable()
export class TriggerAdapter implements TriggerServiceContract {
  constructor(
    private readonly logger: PinoLogger,
    private readonly createTriggerUseCase: CreateTriggerUseCase,
    private readonly updateTriggerUseCase: UpdateTriggerUseCase,
    private readonly deleteTriggerUseCase: DeleteTriggerUseCase,
    private readonly changeTriggerStatusUseCase: ChangeTriggerStatusUseCase,
  ) {}

  async create(data: TriggerCreateData): Promise<TriggerEntity> {
    this.logger.info({ type: data.type }, 'Creating trigger');
    const result = await this.createTriggerUseCase.execute(data);
    if (!result) {
      throw new Error('Failed to create trigger');
    }
    return result;
  }

  async update(id: string, data: Omit<TriggerUpdateData, 'id'>): Promise<TriggerEntity> {
    this.logger.info({ id }, 'Updating trigger');
    const result = await this.updateTriggerUseCase.execute({ id, ...data });
    if (!result) {
      throw new Error(`Trigger ${id} not found`);
    }
    return result;
  }

  async delete(id: string): Promise<void> {
    this.logger.info({ id }, 'Deleting trigger');
    await this.deleteTriggerUseCase.execute(id);
  }

  async activate(id: string): Promise<void> {
    this.logger.info({ id }, 'Activating trigger');
    await this.changeTriggerStatusUseCase.execute(id, true);
  }

  async deactivate(id: string): Promise<void> {
    this.logger.info({ id }, 'Deactivating trigger');
    await this.changeTriggerStatusUseCase.execute(id, false);
  }
}
