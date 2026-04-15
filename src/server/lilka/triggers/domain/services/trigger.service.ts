import { Injectable, Logger } from '@nestjs/common';
import { EventPublisherContract } from '../contracts/event-publisher.contract';
import { TriggerEntity } from '../entities/trigger.entity';
import {
  type TriggerCreateData,
  TriggerRepository,
  type TriggerUpdateData,
} from '../repositories/trigger.repository';

export type { TriggerCreateData, TriggerUpdateData };

@Injectable()
export class TriggerService {
  private readonly logger = new Logger(TriggerService.name);

  constructor(
    private readonly triggerRepository: TriggerRepository,
    private readonly eventPublisher: EventPublisherContract,
  ) {}

  async queryTriggers(): Promise<TriggerEntity[]> {
    this.logger.log('Fetching all triggers');
    return this.triggerRepository.findAll();
  }

  async queryTriggerById(id: string): Promise<TriggerEntity | null> {
    this.logger.log(`Fetching trigger by id: ${id}`);
    return this.triggerRepository.findById(id);
  }

  async createTrigger(data: TriggerCreateData): Promise<TriggerEntity> {
    const saved = await this.triggerRepository.create(data);
    this.eventPublisher.publish('trigger.created', saved);
    return saved;
  }

  async updateTrigger(data: TriggerUpdateData): Promise<TriggerEntity | null> {
    const updated = await this.triggerRepository.update(data);
    if (!updated) return null;
    this.eventPublisher.publish('trigger.updated', updated);
    return updated;
  }

  async deleteTrigger(id: string): Promise<TriggerEntity | null> {
    this.logger.log(`Deleting trigger: ${id}`);
    const trigger = await this.triggerRepository.remove(id);
    if (!trigger) return null;
    this.eventPublisher.publish('trigger.deleted', trigger);
    return trigger;
  }

  async activate(id: string): Promise<void> {
    this.logger.log(`Activating trigger: ${id}`);
    await this.triggerRepository.update({ id, isActive: true });
    const trigger = await this.queryTriggerById(id);
    if (trigger) this.eventPublisher.publish('trigger.updated', trigger);
  }

  async deactivate(id: string): Promise<void> {
    this.logger.log(`Deactivating trigger: ${id}`);
    await this.triggerRepository.update({ id, isActive: false });
    const trigger = await this.queryTriggerById(id);
    if (trigger) this.eventPublisher.publish('trigger.updated', trigger);
  }
}
