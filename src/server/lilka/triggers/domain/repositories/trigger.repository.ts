import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { IsNull, Not, type Repository } from 'typeorm';
import type { TriggerType } from '@/server/shared/enums/workflows/trigger-type.enum';
import { TriggerEntity } from '../entities/trigger.entity';

export type TriggerCreateData = {
  projectId: string;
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
  projectId: string;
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

  findAllByProject(projectId: string): Promise<TriggerEntity[]> {
    this.logger.info('input={}');
    const result = this.repo.find({ where: { projectId } });
    this.logger.debug('completed');
    return result;
  }

  /** Bootstrap/runtime only. Normal request paths must always use project-scoped methods. */
  findAllOwned(): Promise<TriggerEntity[]> {
    return this.repo.find({ where: [{ projectId: Not(IsNull()) }, { historySettingId: Not(IsNull()) }] });
  }

  /** Runtime callback lookup; deliberately excludes legacy orphan rows. */
  findRunnableById(id: string): Promise<TriggerEntity | null> {
    return this.repo.findOne({
      where: [
        { id, projectId: Not(IsNull()) },
        { id, historySettingId: Not(IsNull()) },
      ],
    });
  }

  /** Conservative bootstrap inventory. Never expose through request/runtime paths. */
  findAllForBootstrap(): Promise<TriggerEntity[]> {
    return this.repo.find();
  }

  assignProjectIfOrphan(id: string, projectId: string): Promise<unknown> {
    return this.repo.update({ id, projectId: IsNull() }, { projectId });
  }

  findByProjectAndType(projectId: string, type: TriggerType): Promise<TriggerEntity[]> {
    return this.repo.find({ where: { projectId, type, isActive: true } });
  }

  findByProjectTypeAndSourceAgency(projectId: string, type: TriggerType, sourceAgencyId: string): Promise<TriggerEntity[]> {
    return this.repo.find({ where: { projectId, type, sourceAgencyId, isActive: true } });
  }

  findByProjectAndId(projectId: string, id: string): Promise<TriggerEntity | null> {
    this.logger.debug(`input=${id}`);
    const result = this.repo.findOne({ where: { id: id as string, projectId } });
    this.logger.debug('completed');
    return result;
  }

  async create(data: TriggerCreateData): Promise<TriggerEntity> {
    this.logger.debug(`input=${JSON.stringify(data)}`);
    const trigger = this.repo.create(data);
    const result = this.repo.save(trigger);
    this.logger.debug('completed');
    return result;
  }

  async update(data: TriggerUpdateData): Promise<TriggerEntity | null> {
    this.logger.debug(`input=${JSON.stringify(data)}`);
    const trigger = await this.repo.findOne({ where: { id: data.id as string, projectId: data.projectId } });
    if (!trigger) return null;

    for (const field of UPDATABLE_FIELDS) {
      const value = data[field];
      if (value !== undefined) {
        (trigger as unknown as Record<string, unknown>)[field] = value;
      }
    }

    const result = this.repo.save(trigger);
    this.logger.debug('completed');
    return result;
  }

  async remove(projectId: string, id: string): Promise<TriggerEntity | null> {
    this.logger.debug(`input=${id}`);
    const trigger = await this.repo.findOne({ where: { id: id as string, projectId } });
    if (!trigger) return null;
    await this.repo.remove(trigger);
    this.logger.debug('completed');
    return trigger;
  }
}
