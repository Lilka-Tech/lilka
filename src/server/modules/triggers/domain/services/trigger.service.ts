import { Injectable } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import { TriggerEntity } from '../entities/trigger.entity';

export interface TriggerCreateData {
  type: 'file-watch' | 'cron';
  folderPath?: string;
  agencyId: string;
  isActive: boolean;
  watchForAdditions?: boolean;
  watchForModifications?: boolean;
  filePattern?: string;
  cronExpression?: string;
  timezone?: string;
}

export interface TriggerUpdateData {
  id: string;
  type?: 'file-watch' | 'cron';
  folderPath?: string;
  agencyId?: string;
  isActive?: boolean;
  watchForAdditions?: boolean;
  watchForModifications?: boolean;
  filePattern?: string | null;
  cronExpression?: string | null;
  timezone?: string | null;
}

@Injectable()
export class TriggerService {
  constructor(
    @InjectRepository(TriggerEntity)
    private readonly triggerRepository: Repository<TriggerEntity>,
    private readonly eventEmitter: EventEmitter2,
  ) {}

  async queryTriggers(): Promise<TriggerEntity[]> {
    return this.triggerRepository.find();
  }

  async queryTriggerById(id: string): Promise<TriggerEntity | null> {
    return this.triggerRepository.findOne({ where: { id } });
  }

  async createTrigger(data: TriggerCreateData): Promise<TriggerEntity> {
    const trigger = this.triggerRepository.create(data);
    const saved = await this.triggerRepository.save(trigger);
    this.eventEmitter.emit('trigger.created', saved);
    return saved;
  }

  async updateTrigger(data: TriggerUpdateData): Promise<TriggerEntity | null> {
    const trigger = await this.triggerRepository.findOne({ where: { id: data.id } });
    if (!trigger) return null;
    Object.assign(trigger, data);
    const updated = await this.triggerRepository.save(trigger);
    this.eventEmitter.emit('trigger.updated', updated);
    return updated;
  }

  async deleteTrigger(id: string): Promise<TriggerEntity | null> {
    const trigger = await this.triggerRepository.findOne({ where: { id } });
    if (!trigger) return null;
    await this.triggerRepository.remove(trigger);
    this.eventEmitter.emit('trigger.deleted', trigger);
    return trigger;
  }
}
