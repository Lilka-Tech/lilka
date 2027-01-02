import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { IsNull, Not, type Repository } from 'typeorm';
import type { TriggerType } from '@/server/shared/enums/workflows/trigger-type.enum';
import { runSerializedManagerTransaction, runSerializedRepositoryWrite } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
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
  packSlug?: string | null;
  packScope?: 'project' | 'user' | null;
  packTriggerSlug?: string | null;
  targetKind?: 'agency' | 'agent' | 'conversation' | 'eval' | null;
  evalAction?: 'run_suite' | 'run_regression_suites' | 'consolidate_signals' | null;
  evalSuiteSlug?: string | null;
  evalOptionsJson?: string | null;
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
  packSlug?: string | null;
  packScope?: 'project' | 'user' | null;
  packTriggerSlug?: string | null;
  targetKind?: 'agency' | 'agent' | 'conversation' | 'eval' | null;
  evalAction?: 'run_suite' | 'run_regression_suites' | 'consolidate_signals' | null;
  evalSuiteSlug?: string | null;
  evalOptionsJson?: string | null;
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
  'packSlug',
  'packScope',
  'packTriggerSlug',
  'targetKind',
  'evalAction',
  'evalSuiteSlug',
  'evalOptionsJson',
] as const satisfies ReadonlyArray<keyof Omit<TriggerUpdateData, 'id'>>;

@Injectable()
export class TriggerRepository {
  constructor(
    @InjectPinoLogger(TriggerRepository.name)
    private readonly logger: PinoLogger,
    @InjectRepository(TriggerEntity)
    private readonly repo: Repository<TriggerEntity>,
  ) {}

  private async ensureAttemptJournal(): Promise<void> {
    await this.repo.manager.query(
      `CREATE TABLE IF NOT EXISTS trigger_attempt_journal (id TEXT PRIMARY KEY,triggerId TEXT NOT NULL,projectId TEXT,firedAt TEXT NOT NULL,outcome TEXT NOT NULL,taskId TEXT,runId TEXT,conversationId TEXT,errorCode TEXT)`,
    );
    const columns = await this.repo.manager.query('PRAGMA table_info(trigger_attempt_journal)');
    if (columns.some((column: { name: string; notnull: number }) => column.name === 'projectId' && column.notnull === 1)) {
      await runSerializedManagerTransaction(this.repo.manager, async (manager) => {
        await manager.query('ALTER TABLE trigger_attempt_journal RENAME TO trigger_attempt_journal_required_project');
        await manager.query(
          `CREATE TABLE trigger_attempt_journal (id TEXT PRIMARY KEY,triggerId TEXT NOT NULL,projectId TEXT,firedAt TEXT NOT NULL,outcome TEXT NOT NULL,taskId TEXT,runId TEXT,conversationId TEXT,errorCode TEXT)`,
        );
        await manager.query('INSERT INTO trigger_attempt_journal SELECT * FROM trigger_attempt_journal_required_project');
        await manager.query('DROP TABLE trigger_attempt_journal_required_project');
      });
    }
    await this.repo.manager.query('CREATE INDEX IF NOT EXISTS idx_trigger_attempt_latest ON trigger_attempt_journal(projectId,triggerId,firedAt)');
  }

  async beginAttempt(id: string, trigger: TriggerEntity, firedAt: Date): Promise<void> {
    await runSerializedRepositoryWrite(this.repo, async () => {
      await this.ensureAttemptJournal();
      await this.repo.manager.query(
        'INSERT OR IGNORE INTO trigger_attempt_journal (id,triggerId,projectId,firedAt,outcome,conversationId) VALUES (?,?,?,?,?,?)',
        [id, trigger.id, trigger.projectId, firedAt.toISOString(), 'running', trigger.conversationId ?? null],
      );
    });
  }

  async finishAttempt(id: string, outcome: string, refs: { taskId?: string; runId?: string; errorCode?: string } = {}): Promise<void> {
    await runSerializedRepositoryWrite(this.repo, () =>
      this.repo.manager.query("UPDATE trigger_attempt_journal SET outcome=?,taskId=?,runId=?,errorCode=? WHERE id=? AND outcome='running'", [
        outcome,
        refs.taskId ?? null,
        refs.runId ?? null,
        refs.errorCode ?? null,
        id,
      ]),
    );
  }

  async reconcileInterruptedAttempts(): Promise<void> {
    await runSerializedRepositoryWrite(this.repo, async () => {
      await this.ensureAttemptJournal();
      await this.repo.manager.query(
        "UPDATE trigger_attempt_journal SET outcome='interrupted_restart', errorCode=COALESCE(errorCode, 'INTERRUPTED_RESTART') WHERE outcome='running'",
      );
    });
  }

  async executionObservation(
    triggerId: string,
    projectId: string,
  ): Promise<{
    lastAttemptAt: string | null;
    lastTaskId: string | null;
    lastTaskStatus: string | null;
    lastTaskAgencyId: string | null;
    lastRunId: string | null;
    lastConversationId: string | null;
    lastErrorCode: string | null;
  }> {
    await runSerializedRepositoryWrite(this.repo, () => this.ensureAttemptJournal());
    const [attempt] = await this.repo.manager.query(
      'SELECT * FROM trigger_attempt_journal WHERE projectId=? AND triggerId=? ORDER BY firedAt DESC,rowid DESC LIMIT 1',
      [projectId, triggerId],
    );
    const [task] = await this.repo.manager.query(
      `SELECT id,status,agencyId,json_extract(triggerExecution,'$.firedAt') AS firedAt FROM task_entity WHERE projectId=? AND json_extract(triggerExecution,'$.triggerId')=? ORDER BY json_extract(triggerExecution,'$.firedAt') DESC LIMIT 1`,
      [projectId, triggerId],
    );
    const latest = attempt && (!task?.firedAt || attempt.firedAt >= task.firedAt);
    return {
      lastAttemptAt: latest ? attempt.firedAt : (task?.firedAt ?? null),
      lastTaskId: latest ? attempt.taskId : (task?.id ?? null),
      lastTaskStatus: latest ? attempt.outcome : (task?.status ?? null),
      lastTaskAgencyId: task && (!latest || task.id === attempt.taskId) ? task.agencyId : null,
      lastRunId: latest ? attempt.runId : null,
      lastConversationId: latest ? attempt.conversationId : null,
      lastErrorCode: latest ? attempt.errorCode : null,
    };
  }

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

  findByProjectAndPack(projectId: string, packSlug: string): Promise<TriggerEntity[]> {
    return this.repo.find({ where: { projectId, packSlug } });
  }

  findByProjectTypeAndSourceAgency(projectId: string, type: TriggerType, sourceAgencyId: string): Promise<TriggerEntity[]> {
    return this.repo.find({
      where: [
        { projectId, type, sourceAgencyId, isActive: true },
        { projectId, type, sourceAgencyId: IsNull(), targetKind: 'eval', isActive: true },
      ],
    });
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
