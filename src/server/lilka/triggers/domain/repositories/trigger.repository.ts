import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { Repository } from 'typeorm';
import type { TriggerType } from '@/server/shared/enums/workflows/trigger-type.enum';
import { TriggerEntity } from '../entities/trigger.entity';

export type TriggerCreateData = {
  type: TriggerType;
  name?: string;
  folderPath?: string;
  agencyId?: string;
  agentId?: string;
  isActive: boolean;
  watchForAdditions?: boolean;
  watchForModifications?: boolean;
  filePattern?: string;
  cronExpression?: string;
  timezone?: string;
  conversationId?: string;
  resumePrompt?: string;
  runOnce?: boolean;
  idleDuration?: string;
  sourceAgencyId?: string;
};

export type TriggerUpdateData = {
  id: string;
  type?: TriggerType;
  name?: string | null;
  folderPath?: string | null;
  agencyId?: string | null;
  agentId?: string | null;
  isActive?: boolean;
  watchForAdditions?: boolean;
  watchForModifications?: boolean;
  filePattern?: string | null;
  cronExpression?: string | null;
  timezone?: string | null;
  conversationId?: string | null;
  resumePrompt?: string | null;
  runOnce?: boolean;
  idleDuration?: string | null;
  sourceAgencyId?: string | null;
};

const UPDATABLE_FIELDS = [
  'type',
  'name',
  'folderPath',
  'agencyId',
  'agentId',
  'isActive',
  'watchForAdditions',
  'watchForModifications',
  'filePattern',
  'cronExpression',
  'timezone',
  'conversationId',
  'resumePrompt',
  'runOnce',
  'idleDuration',
  'sourceAgencyId',
] as const satisfies ReadonlyArray<keyof Omit<TriggerUpdateData, 'id'>>;

@Injectable()
export class TriggerRepository {
  constructor(
    @InjectPinoLogger(TriggerRepository.name)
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

  findByType(type: TriggerType): Promise<TriggerEntity[]> {
    return this.repo.find({ where: { type, isActive: true } });
  }

  findByTypeAndSourceAgency(type: TriggerType, sourceAgencyId: string): Promise<TriggerEntity[]> {
    return this.repo.find({ where: { type, sourceAgencyId, isActive: true } });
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
