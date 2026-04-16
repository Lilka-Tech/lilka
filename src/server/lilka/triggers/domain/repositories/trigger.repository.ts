import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { PinoLogger } from 'nestjs-pino';
import type { Repository } from 'typeorm';
import { TriggerEntity } from '../entities/trigger.entity';
import type { TriggerCreateData } from '../types/trigger-create-data.type';
import type { TriggerUpdateData } from '../types/trigger-update-data.type';

const UPDATABLE_FIELDS = [
  'type',
  'folderPath',
  'agencyId',
  'isActive',
  'watchForAdditions',
  'watchForModifications',
  'filePattern',
  'cronExpression',
  'timezone',
] as const satisfies ReadonlyArray<keyof Omit<TriggerUpdateData, 'id'>>;

@Injectable()
export class TriggerRepository {
  constructor(
    private readonly logger: PinoLogger,
    @InjectRepository(TriggerEntity)
    private readonly repo: Repository<TriggerEntity>,
  ) {}

  findAll(): Promise<TriggerEntity[]> {
    this.logger.info('input={}');
    const result = this.repo.find();
    this.logger.info('completed');
    return result;
  }

  findById(id: string): Promise<TriggerEntity | null> {
    this.logger.info(`input=${id}`);
    const result = this.repo.findOne({ where: { id: id as string } });
    this.logger.info('completed');
    return result;
  }

  async create(data: TriggerCreateData): Promise<TriggerEntity> {
    this.logger.info(`input=${JSON.stringify(data)}`);
    const trigger = this.repo.create(data);
    const result = this.repo.save(trigger);
    this.logger.info('completed');
    return result;
  }

  async update(data: TriggerUpdateData): Promise<TriggerEntity | null> {
    this.logger.info(`input=${JSON.stringify(data)}`);
    const trigger = await this.repo.findOne({ where: { id: data.id as string } });
    if (!trigger) return null;

    // Explicit field assignment — never spread arbitrary input into the entity.
    for (const field of UPDATABLE_FIELDS) {
      const value = data[field];
      if (value !== undefined) {
        (trigger as unknown as Record<string, unknown>)[field] = value;
      }
    }

    const result = this.repo.save(trigger);
    this.logger.info('completed');
    return result;
  }

  async remove(id: string): Promise<TriggerEntity | null> {
    this.logger.info(`input=${id}`);
    const trigger = await this.repo.findOne({ where: { id: id as string } });
    if (!trigger) return null;
    await this.repo.remove(trigger);
    this.logger.info('completed');
    return trigger;
  }
}
