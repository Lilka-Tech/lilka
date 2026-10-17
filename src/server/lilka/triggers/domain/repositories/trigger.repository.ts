import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { IsNull, Not, type Repository } from 'typeorm';
import type { TriggerType } from '@/server/shared/enums/workflows/trigger-type.enum';
import { runSerializedRepositoryWrite } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import { TriggerEntity } from '../entities/trigger.entity';
import { assertTriggerConfiguration } from '../services/trigger-configuration';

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
  scheduledAt?: string;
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
  scheduledAt?: string | null;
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
  'scheduledAt',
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
    return runSerializedRepositoryWrite(this.repo, async () => {
      this.logger.debug(`input=${JSON.stringify(data)}`);
      const trigger = await this.repo.findOne({ where: { id: data.id as string, projectId: data.projectId } });
      if (!trigger) return null;

      for (const field of UPDATABLE_FIELDS) {
        const value = data[field];
        if (value !== undefined) {
          (trigger as unknown as Record<string, unknown>)[field] = value;
        }
      }

      if (trigger.runOnce && trigger.oneShotClaimedAt && data.isActive === true)
        throw new Error('A claimed one-shot cannot be reactivated; create a new schedule');
      // Revalidate under the write queue: two individually valid patches must not create an invalid merged row.
      if (!trigger.historySettingId && !(data.isActive === false && Object.keys(data).every((key) => ['id', 'projectId', 'isActive'].includes(key))))
        assertTriggerConfiguration(trigger);
      const result = this.repo.save(trigger);
      this.logger.debug('completed');
      return result;
    });
  }

  /** Atomic at-most-once claim shared by concurrent callbacks and restarts. */
  async claimOneShot(projectId: string, id: string): Promise<boolean> {
    return runSerializedRepositoryWrite(this.repo, async () => {
      const result = await this.repo.update(
        { id, projectId, isActive: true, runOnce: true, oneShotClaimedAt: IsNull() },
        { isActive: false, oneShotClaimedAt: new Date().toISOString() },
      );
      return result.affected === 1;
    });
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
