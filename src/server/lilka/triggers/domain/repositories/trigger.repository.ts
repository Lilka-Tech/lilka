import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import { TriggerEntity } from '../entities/trigger.entity';
import { PinoLogger } from 'nestjs-pino';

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
  ) {
    this.logger.setContext(TriggerRepository.name);}

  findAll(): Promise<TriggerEntity[]> {
    this.logger.info('Fetching all triggers from DB');
    return this.repo.find();
  }

  findById(id: string): Promise<TriggerEntity | null> {
    this.logger.info(`Fetching trigger ${id} from DB`);
    return this.repo.findOne({ where: { id } });
  }

  async create(data: TriggerCreateData): Promise<TriggerEntity> {
    const trigger = this.repo.create(data);
    return this.repo.save(trigger);
  }

  async update(data: TriggerUpdateData): Promise<TriggerEntity | null> {
    const trigger = await this.repo.findOne({ where: { id: data.id } });
    if (!trigger) return null;

    // Explicit field assignment — never spread arbitrary input into the entity.
    for (const field of UPDATABLE_FIELDS) {
      const value = data[field];
      if (value !== undefined) {
        (trigger as unknown as Record<string, unknown>)[field] = value;
      }
    }

    return this.repo.save(trigger);
  }

  async remove(id: string): Promise<TriggerEntity | null> {
    const trigger = await this.repo.findOne({ where: { id } });
    if (!trigger) return null;
    await this.repo.remove(trigger);
    return trigger;
  }
}
