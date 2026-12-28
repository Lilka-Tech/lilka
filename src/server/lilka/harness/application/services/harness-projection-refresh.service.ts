import { AsyncLocalStorage } from 'node:async_hooks';
import { createHash } from 'node:crypto';
import { lstat, readdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { type BeforeApplicationShutdown, Inject, Injectable, type OnApplicationBootstrap, type OnApplicationShutdown, Optional } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { InjectPinoLogger, type PinoLogger } from 'nestjs-pino';
import { DataSource, EntitySubscriberInterface, InsertEvent, QueryRunner, RemoveEvent, UpdateEvent } from 'typeorm';
import { ConversationEntity } from '@/server/lilka/conversations/domain/entities/conversation.entity';
import { HarnessLocationResolver } from '@/server/lilka/harness/application/services/harness-location-resolver.service';
import { PortableDatabaseHistoryImporter } from '@/server/lilka/harness/history/portable-database-history-importer.service';
import { PortableDatabaseHistoryProjector } from '@/server/lilka/harness/history/portable-database-history-projector.service';
import { PortableSyncStateService } from '@/server/lilka/harness/portable/portable-sync-state.service';
import { PortableConfigurationImportService } from '@/server/lilka/harness/portable-resources/portable-configuration-import.service';
import { PortableConfigurationProjectionService } from '@/server/lilka/harness/portable-resources/portable-configuration-projection.service';
import { KnowledgePortableService } from '@/server/lilka/knowledge-labs/domain/services/knowledge-portable.service';
import { DotAgentsFileMutex } from '@/server/lilka/memories/domain/services/dotagents-file-mutex';
import type { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { ProjectRepository } from '@/server/lilka/projects/domain/repositories/project.repository';
import { ApplyProjectSnapshotUseCase } from '@/server/lilka/projects/domain/use-cases/apply-project-snapshot.use-case';
import { BuildProjectSnapshotUseCase } from '@/server/lilka/projects/domain/use-cases/build-project-snapshot.use-case';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { LocalBootstrapState } from '@/server/shared/database/local-bootstrap-state.service';
import { DOTAGENTS_LAYOUT } from '@/server/shared/dotagents';
import { isLilkaHeadless } from '@/server/shared/helpers/cli-runtime-flags.helper';
import { isHomeProjectPath } from '@/server/shared/helpers/git-workspace.helper';
import { RuntimeLivenessService } from '@/server/shared/modules/runtime/runtime-liveness.service';
import type { UUID } from '@/server/shared/types/uuid';
import type { ResolvedPortableRoot } from '../../portable/portable-root.types';

const INVALIDATION_DEBOUNCE_MS = 300;
const FAILURE_BACKOFF_BASE_MS = 5_000;
const FAILURE_BACKOFF_MAX_MS = 5 * 60_000;
const TERMINAL_TASK_STATUSES = new Set(['completed', 'failed', 'cancelled']);
const LIVE_TASK_ONLY_COLUMNS = new Set([
  'executionRunnerId',
  'executionHeartbeatAt',
  'updatedAt',
  'stepId',
  'stepExecutions',
  'completedStepIds',
  'pendingHumanGate',
  'pendingResumeRoute',
  'tokensIn',
  'tokensOut',
  'costUsd',
  'costStatus',
  'durationMs',
]);
const NON_PROJECTED_MESSAGE_COLUMNS = new Set([
  'persistedAt',
  'lifecycleStatus',
  'firstPartAt',
  'completedAt',
  'failedAt',
  'cancelledAt',
  'acceptedAt',
  'generationStartedAt',
  'usage',
  'finishReason',
  'providerMetadata',
  'providerOptions',
  'contextExcluded',
  'contextExclusionReason',
  'contextExcludedAt',
  'supersededAt',
  'supersessionReason',
]);
type ProjectionBackoff = { until: number; failures: number; fingerprint?: string; mutationVersion: number };
type ProjectionAttempt = { backoff?: ProjectionBackoff; mutationVersion: number; now: number; epoch: number };
const PROJECTED_TABLES = new Set([
  'project_entity',
  'knowledge_lab_entity',
  'knowledge_source_entity',
  'agent_knowledge_lab_binding_entity',
  'agent_entity',
  'agency_entity',
  'step_entity',
  'command_entity',
  'trigger_entity',
  'system_behavior_setting_entity',
  'provider_entity',
  'model_entity',
  'acp_provider_entity',
  'mcp_entity',
  'skill_entity',
  'skill_file_entity',
  'improvement_proposal_entity',
  'conversation_entity',
  'message_entity',
  'task_entity',
  'task_comment_entity',
  'recording_entity',
  'tools',
  'custom_tool_pack',
  'custom_tool_revision',
  'native_plugin',
  'native_plugin_version',
  'native_plugin_component',
  'native_plugin_requirement',
  'native_plugin_agent_binding',
  'tool_call_permission',
  'project_workspace_bundle_entity',
  'project_workspace_lineage_entity',
  'project_workspace_revision_set_entity',
  'project_workspace_revision_entity',
  'project_workspace_promotion_entity',
]);

/**
 * File-first `.agents/` synchronizer:
 * - When `.agents/` changes on disk (external edit / git pull / another agent),
 *   `.agents/` is the source of truth and hydrates SQLite directly.
 * - When the user edits resources through Lilka's UI/API while disk is unchanged,
 *   the updated `.md` files are written atomically directly into `.agents/`.
 *
 * Zero OS locks, zero `lilka.json`, zero checkpoints/tombstones, zero 3-way reconciliation.
 */
@Injectable()
export class HarnessProjectionRefreshService implements OnApplicationBootstrap, BeforeApplicationShutdown, OnApplicationShutdown {
  private readonly fallbackMutex = new DotAgentsFileMutex();
  private timer?: ReturnType<typeof setInterval>;
  private pollTimer?: ReturnType<typeof setInterval>;
  private readonly portableFingerprints = new Map<string, string>();
  private running = false;
  private stopped = false;
  private rerun = false;
  private activeRefresh?: Promise<void>;
  private readonly dirtyProjects = new Set<string>();
  private readonly failureBackoff = new Map<string, ProjectionBackoff>();
  private readonly projectionContext = new AsyncLocalStorage<boolean>();
  private readonly mutationVersions = new Map<string, number>();
  private mutationVersion = 0;
  private backoffTimer?: ReturnType<typeof setTimeout>;
  private subscriber?: EntitySubscriberInterface;
  private readonly activeTransactions = new Set<QueryRunner>();
  private transactionEpoch = 0;

  constructor(
    private readonly projects: ProjectRepository,
    private readonly snapshots: BuildProjectSnapshotUseCase,
    private readonly location: HarnessLocationResolver,
    @InjectDataSource() private readonly dataSource: DataSource,
    @InjectPinoLogger(HarnessProjectionRefreshService.name) private readonly logger: PinoLogger,
    @Optional() private readonly portableDatabaseHistory?: PortableDatabaseHistoryProjector,
    @Optional() private readonly portableConfigurationProjection?: PortableConfigurationProjectionService,
    @Optional() private readonly portableConfigurationImport?: PortableConfigurationImportService,
    @Optional() private readonly applySnapshot?: ApplyProjectSnapshotUseCase,
    @Optional() private readonly portableHistoryImport?: PortableDatabaseHistoryImporter,
    @Optional() @Inject(KnowledgePortableService) private readonly knowledgePortable?: KnowledgePortableService,
    @Optional() private readonly bootstrapState?: LocalBootstrapState,
    @Optional() private readonly portableSyncState?: PortableSyncStateService,
    @Optional() private readonly runtimeLiveness?: RuntimeLivenessService,
    @Optional() private readonly fileMutex?: DotAgentsFileMutex,
  ) {}

  onApplicationBootstrap(): void {
    this.stopped = false;
    if (isLilkaHeadless()) return;
    setTimeout(() => {
      if (this.stopped) return;
      void this.refresh().catch((error) => this.logger.warn(`Initial Harness refresh failed: ${this.message(error)}`));
    }, INVALIDATION_DEBOUNCE_MS).unref?.();
    this.subscriber = {
      afterTransactionStart: (event) => {
        this.activeTransactions.add(event.queryRunner);
        this.transactionEpoch++;
      },
      afterTransactionCommit: (event) => this.releaseTransaction(event.queryRunner),
      afterTransactionRollback: (event) => this.releaseTransaction(event.queryRunner),
      afterInsert: (event: InsertEvent<unknown>) => this.captureMutation(event),
      afterUpdate: (event: UpdateEvent<unknown>) => this.captureMutation(event),
      afterRemove: (event: RemoveEvent<unknown>) => this.captureMutation(event),
    };
    this.dataSource.subscribers.push(this.subscriber);
    this.pollTimer = setInterval(() => {
      void this.refresh().catch((error) => this.logger.warn(`Portable filesystem refresh failed: ${this.message(error)}`));
    }, 1_000);
    this.pollTimer.unref?.();
  }

  async beforeApplicationShutdown(): Promise<void> {
    this.stopped = true;
    this.rerun = false;
    if (this.timer) clearTimeout(this.timer);
    this.timer = undefined;
    if (this.pollTimer) clearInterval(this.pollTimer);
    this.pollTimer = undefined;
    if (this.backoffTimer) clearTimeout(this.backoffTimer);
    this.backoffTimer = undefined;
    try {
      await this.activeRefresh;
    } catch {
      // In-flight refresh already logged its warning.
    }
  }

  onApplicationShutdown(): void {
    this.stopped = true;
    this.rerun = false;
    this.dirtyProjects.clear();
    this.failureBackoff.clear();
    this.mutationVersions.clear();
    this.portableFingerprints.clear();
    this.activeTransactions.clear();
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
    if (this.pollTimer) clearInterval(this.pollTimer);
    this.pollTimer = undefined;
    if (this.backoffTimer) clearTimeout(this.backoffTimer);
    this.backoffTimer = undefined;
    if (this.subscriber) {
      const index = this.dataSource.subscribers.indexOf(this.subscriber);
      if (index >= 0) this.dataSource.subscribers.splice(index, 1);
    }
    this.subscriber = undefined;
  }

  private releaseTransaction(runner: QueryRunner): void {
    this.transactionEpoch++;
    if (runner.isTransactionActive) return;
    this.activeTransactions.delete(runner);
    if (this.rerun || this.dirtyProjects.size > 0) this.invalidate(this.dirtyProjects.values().next().value);
  }

  invalidate(projectId?: string | null): void {
    if (this.stopped) return;
    if (projectId) this.dirtyProjects.add(projectId);
    else this.dirtyProjects.add('*');
    if (this.running) {
      this.rerun = true;
      return;
    }
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = undefined;
      void this.refreshDirty().catch((error) => this.logger.warn(`Harness refresh failed: ${this.message(error)}`));
    }, INVALIDATION_DEBOUNCE_MS);
    this.timer.unref?.();
  }

  private extractProjectId(tableName: string, record: Record<string, unknown> | null): string | null {
    if (!record) return null;
    if (tableName === 'project_entity' && typeof record.id === 'string') return record.id;
    if (typeof record.projectId === 'string') return record.projectId;
    if (typeof record.originProjectId === 'string') return record.originProjectId;
    if (typeof record.scopeProjectId === 'string') return record.scopeProjectId;
    return null;
  }

  private captureMutation(event: InsertEvent<unknown> | UpdateEvent<unknown> | RemoveEvent<unknown>): void {
    const tableName = event.metadata.tableName;
    if (!PROJECTED_TABLES.has(tableName)) return;
    if (this.projectionContext.getStore()) return;
    const entity = (event.entity ?? null) as Record<string, unknown> | null;
    const databaseEntity = ('databaseEntity' in event ? event.databaseEntity : null) as Record<string, unknown> | null;

    if (tableName === 'task_entity') {
      const nextStatus = typeof entity?.status === 'string' ? entity.status : null;
      const prevStatus = typeof databaseEntity?.status === 'string' ? databaseEntity.status : null;
      const effectiveStatus = nextStatus ?? prevStatus;
      if (effectiveStatus && !TERMINAL_TASK_STATUSES.has(effectiveStatus) && (!prevStatus || !TERMINAL_TASK_STATUSES.has(prevStatus))) {
        return;
      }
      if ('updatedColumns' in event && Array.isArray(event.updatedColumns) && event.updatedColumns.length > 0) {
        const touchesOnlyLiveFields = event.updatedColumns.every((column) => LIVE_TASK_ONLY_COLUMNS.has(column.propertyName));
        if (touchesOnlyLiveFields && (!effectiveStatus || !TERMINAL_TASK_STATUSES.has(effectiveStatus))) return;
      }
      if (entity && !databaseEntity && !effectiveStatus) {
        const keys = Object.keys(entity).filter((key) => entity[key] !== undefined);
        if (keys.length > 0 && keys.every((key) => LIVE_TASK_ONLY_COLUMNS.has(key))) return;
      }
    }

    const projectId = this.extractProjectId(tableName, entity) ?? this.extractProjectId(tableName, databaseEntity);
    if (tableName === 'message_entity' && !projectId) {
      if (entity && !databaseEntity) {
        const keys = Object.keys(entity).filter((key) => entity[key] !== undefined);
        if (keys.length > 0 && keys.every((key) => NON_PROJECTED_MESSAGE_COLUMNS.has(key))) return;
      }
      const conversationId =
        typeof entity?.conversationId === 'string'
          ? entity.conversationId
          : typeof databaseEntity?.conversationId === 'string'
            ? databaseEntity.conversationId
            : null;
      if (!conversationId) {
        // Line/task-scoped messages without a conversation are not projected to `.agents/conversations/`.
        const taskId = typeof entity?.taskId === 'string' ? entity.taskId : typeof databaseEntity?.taskId === 'string' ? databaseEntity.taskId : null;
        if (taskId) return;
        this.mutationVersions.set('*', ++this.mutationVersion);
        this.invalidate();
        return;
      }
      void event.manager
        .getRepository(ConversationEntity)
        .findOne({ where: { id: conversationId as UUID } })
        .then((conversation) => {
          if (!conversation?.projectId) return;
          this.mutationVersions.set(conversation.projectId, ++this.mutationVersion);
          this.invalidate(conversation.projectId);
        })
        .catch((error) => this.logger.warn(`Message projection invalidation failed: ${this.message(error)}`));
      return;
    }

    if (tableName === 'task_comment_entity' && !projectId) {
      const taskId = typeof entity?.taskId === 'string' ? entity.taskId : typeof databaseEntity?.taskId === 'string' ? databaseEntity.taskId : null;
      if (taskId && event.manager) {
        void event.manager
          .getRepository(TaskEntity)
          .findOne({ where: { id: taskId as UUID }, select: { id: true, projectId: true } })
          .then((task) => {
            if (!task?.projectId) return;
            this.mutationVersions.set(task.projectId, ++this.mutationVersion);
            this.invalidate(task.projectId);
          })
          .catch((error) => this.logger.warn(`Task comment projection invalidation failed: ${this.message(error)}`));
        return;
      }
    }

    if (tableName === 'task_entity' && !projectId) {
      const taskId = typeof entity?.id === 'string' ? entity.id : typeof databaseEntity?.id === 'string' ? databaseEntity.id : null;
      if (taskId && event.manager) {
        void event.manager
          .getRepository(TaskEntity)
          .findOne({ where: { id: taskId as UUID }, select: { id: true, projectId: true, status: true } })
          .then((task) => {
            if (!task?.projectId || !TERMINAL_TASK_STATUSES.has(task.status)) return;
            this.mutationVersions.set(task.projectId, ++this.mutationVersion);
            this.invalidate(task.projectId);
          })
          .catch((error) => this.logger.warn(`Task projection invalidation failed: ${this.message(error)}`));
        return;
      }
    }

    this.mutationVersions.set(projectId ?? '*', ++this.mutationVersion);
    this.invalidate(projectId);
  }

  private projectMutationVersion(projectId: string): number {
    return this.mutationVersions.get(projectId) ?? 0;
  }

  private async refreshDirty(): Promise<void> {
    const dirty = new Set(this.dirtyProjects);
    this.dirtyProjects.clear();
    await this.refresh(dirty.has('*') ? undefined : dirty, dirty.has('*'));
  }

  async refresh(projectIds?: Set<string>, localInvalidation = false): Promise<void> {
    if (this.shouldAbort() || (this.bootstrapState && !this.bootstrapState.isComplete())) return;
    if ((this.runtimeLiveness?.snapshot().activeGenerations ?? 0) > 0) {
      if (projectIds || localInvalidation) this.rerun = true;
      return;
    }
    if (this.activeTransactions.size > 0) {
      if (projectIds || localInvalidation) this.rerun = true;
      return;
    }
    if (this.running) {
      if (projectIds || localInvalidation) this.rerun = true;
      return;
    }
    const run = this.runRefresh(projectIds, localInvalidation);
    this.activeRefresh = run.finally(() => {
      if (this.activeRefresh === run) this.activeRefresh = undefined;
    });
    await run;
  }

  private async runRefresh(projectIds?: Set<string>, localInvalidation = false): Promise<void> {
    this.running = true;
    const epoch = this.transactionEpoch;
    const now = Date.now();
    try {
      const projects = await this.projects.findAll();
      for (const project of projects) {
        if (await this.refreshProject(project, { projectIds, localInvalidation, epoch, now })) return;
      }
    } finally {
      this.running = false;
      if (!this.stopped && (this.rerun || this.dirtyProjects.size > 0)) {
        this.rerun = false;
        this.invalidate(this.dirtyProjects.values().next().value);
      }
      this.scheduleBackoffRetry();
    }
  }

  private async refreshProject(
    project: ProjectEntity,
    context: { projectIds?: Set<string>; localInvalidation: boolean; epoch: number; now: number },
  ): Promise<boolean> {
    if (this.shouldAbort()) return true;
    if (!this.isProjectInScope(project, context.projectIds)) return false;
    const attempt = {
      backoff: this.failureBackoff.get(project.id),
      mutationVersion: this.projectMutationVersion(project.id),
      now: context.now,
      epoch: context.epoch,
    };
    const portable = await this.resolvePortableRoot(project);
    if (!portable || !this.isPortableProjection(portable)) return false;
    return this.refreshPortableProject(project, portable, { ...attempt, projectIds: context.projectIds, localInvalidation: context.localInvalidation });
  }

  private isProjectInScope(project: ProjectEntity, projectIds?: Set<string>): boolean {
    if (projectIds && !projectIds.has(project.id)) return false;
    if (isHomeProjectPath(project.localFolderPath)) return false;
    if (!project.localFolderPath?.trim() && !project.harnessRepositoryPath?.trim()) return false;
    return project.harnessSharingEnabled && project.harnessAdoptionStatus === 'adopted';
  }

  private resolvePortableRoot(project: ProjectEntity): Promise<ResolvedPortableRoot | null> {
    if (typeof this.location.resolvePortableForProject !== 'function') return Promise.resolve(null);
    return this.location.resolvePortableForProject(project).catch(() => null);
  }

  private isPortableProjection(portable: ResolvedPortableRoot): boolean {
    return portable.migrationState === 'migrated' || portable.migrationState === 'incomplete';
  }

  private async refreshPortableProject(
    project: ProjectEntity,
    portable: ResolvedPortableRoot,
    attempt: ProjectionAttempt & { projectIds?: Set<string>; localInvalidation: boolean },
  ): Promise<boolean> {
    const { backoff, mutationVersion, now, epoch, projectIds, localInvalidation } = attempt;
    if (this.blocksPortableRetry(backoff, mutationVersion, now)) return false;
    try {
      return await this.performPortableRefresh(project, portable, { backoff, mutationVersion, now, epoch, projectIds, localInvalidation });
    } catch (error) {
      await this.recordPortableFailure(project, portable, mutationVersion, error);
    }
    return false;
  }

  private blocksPortableRetry(backoff: ProjectionBackoff | undefined, mutationVersion: number, now: number): boolean {
    return Boolean(backoff && !backoff.fingerprint && backoff.until > now && backoff.mutationVersion === mutationVersion);
  }

  async recordProjectedRoot(projectId: string, portableRoot: string): Promise<void> {
    this.portableFingerprints.set(projectId, await this.portableFingerprint(portableRoot));
  }

  private async performPortableRefresh(
    project: ProjectEntity,
    portable: ResolvedPortableRoot,
    attempt: ProjectionAttempt & { projectIds?: Set<string>; localInvalidation: boolean },
  ): Promise<boolean> {
    const fingerprint = await this.portableFingerprint(portable.root);
    if (this.skipPortableFingerprint(project, fingerprint, attempt)) return false;
    const current = await this.projects.findById(project.id);
    if (!current?.harnessSharingEnabled || current.harnessAdoptionStatus !== 'adopted') return false;
    if (this.shouldAbort()) return true;
    if (this.projectionTransactionChanged(project.id, attempt.mutationVersion)) return false;

    const previousFingerprint = this.portableFingerprints.get(project.id);
    const diskChanged = previousFingerprint === undefined || previousFingerprint !== fingerprint;
    await this.syncFileFirst(project, portable, diskChanged);
    this.failureBackoff.delete(project.id);
    this.portableSyncState?.clearProjectionFailure(project.id);
    this.portableSyncState?.recordSynced(project.id);
    return false;
  }

  private skipPortableFingerprint(
    project: ProjectEntity,
    fingerprint: string,
    attempt: ProjectionAttempt & { projectIds?: Set<string>; localInvalidation: boolean },
  ): boolean {
    const { backoff, mutationVersion, now, projectIds, localInvalidation } = attempt;
    const changedSinceFailure = this.portableChangedSinceFailure(backoff, fingerprint, mutationVersion);
    if (this.backoffBlocksFingerprint(backoff, changedSinceFailure, now)) return true;
    if (changedSinceFailure) this.failureBackoff.delete(project.id);
    return this.unchangedPortableFingerprint(project, fingerprint, backoff, projectIds, localInvalidation);
  }

  private portableChangedSinceFailure(backoff: ProjectionBackoff | undefined, fingerprint: string, mutationVersion: number): boolean {
    return Boolean(backoff && (backoff.fingerprint !== fingerprint || backoff.mutationVersion !== mutationVersion));
  }

  private backoffBlocksFingerprint(backoff: ProjectionBackoff | undefined, changedSinceFailure: boolean, now: number): boolean {
    return Boolean(backoff && backoff.until > now && !changedSinceFailure);
  }

  private unchangedPortableFingerprint(
    project: ProjectEntity,
    fingerprint: string,
    backoff: ProjectionBackoff | undefined,
    projectIds: Set<string> | undefined,
    localInvalidation: boolean,
  ): boolean {
    const locallyDirty = localInvalidation || projectIds?.has(project.id) || this.dirtyProjects.has(project.id) || this.dirtyProjects.has('*');
    return !backoff && !locallyDirty && this.portableFingerprints.get(project.id) === fingerprint;
  }

  private projectionTransactionChanged(projectId: string, mutationVersion: number): boolean {
    if (this.activeTransactions.size === 0 && this.projectMutationVersion(projectId) === mutationVersion) return false;
    this.rerun = true;
    return true;
  }

  private async syncFileFirst(project: ProjectEntity, portable: ResolvedPortableRoot, diskChanged: boolean): Promise<void> {
    const mutex = this.fileMutex ?? this.fallbackMutex;
    await this.projectionContext.run(true, () =>
      mutex.runExclusive(resolve(portable.root), async () => {
        await this.knowledgePortable?.sync(project.id, portable.root);
        if (diskChanged && this.portableConfigurationImport && this.applySnapshot) {
          // `.agents/` is the source of truth: external changes win and hydrate SQLite.
          const baseSnapshot = await this.snapshots.execute(project.id, {
            includePortableKnowledge: true,
            automaticSharing: true,
          });
          const hydrated = await this.portableConfigurationImport.buildSnapshotFromDisk(portable.root, baseSnapshot);
          await this.applySnapshot.execute(project.id, hydrated.snapshot, {
            reviewedHarness: false,
            portableDeletions: hydrated.removedResources,
          });
          await this.portableHistoryImport?.importProject(portable.root, project.id);
        } else {
          // Local UI/API edit with unchanged disk: write directly to `.agents/`.
          if (this.portableConfigurationProjection) {
            const snapshot = await this.snapshots.execute(project.id, {
              includePortableKnowledge: true,
              automaticSharing: true,
            });
            await this.portableConfigurationProjection.project(portable.root, snapshot, { pruneMissing: true });
          }
          await this.portableDatabaseHistory?.projectProject(portable.root, project.id);
        }
        this.portableFingerprints.set(project.id, await this.portableFingerprint(portable.root));
      }),
    );
  }

  private async recordPortableFailure(project: ProjectEntity, portable: ResolvedPortableRoot, mutationVersion: number, error: unknown): Promise<void> {
    this.portableSyncState?.recordProjectionFailure(project.id, portable.root, error);
    const fingerprint = await this.portableFingerprint(portable.root).catch(() => undefined);
    this.registerFailure(project.id, fingerprint, mutationVersion);
    this.logger.warn(`projectId="${project.id}" portable sync failed: ${this.message(error)}`);
  }

  private registerFailure(projectId: string, fingerprint?: string, mutationVersion = this.projectMutationVersion(projectId)): void {
    const previous = this.failureBackoff.get(projectId);
    const failures = (previous?.failures ?? 0) + 1;
    const delay = Math.min(FAILURE_BACKOFF_BASE_MS * 2 ** (failures - 1), FAILURE_BACKOFF_MAX_MS);
    this.failureBackoff.set(projectId, { until: Date.now() + delay, failures, fingerprint, mutationVersion });
  }

  private scheduleBackoffRetry(): void {
    if (this.stopped || this.backoffTimer) return;
    let soonest = Number.POSITIVE_INFINITY;
    const now = Date.now();
    for (const { until } of this.failureBackoff.values()) if (until > now && until < soonest) soonest = until;
    if (!Number.isFinite(soonest)) return;
    this.backoffTimer = setTimeout(
      () => {
        this.backoffTimer = undefined;
        if (this.stopped) return;
        void this.refresh().catch((error) => this.logger.warn(`Harness backoff refresh failed: ${this.message(error)}`));
      },
      Math.max(soonest - now, 0),
    );
    this.backoffTimer.unref?.();
  }

  private message(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
  }

  private shouldAbort(): boolean {
    return this.stopped || this.dataSource.isInitialized === false;
  }

  private async portableFingerprint(root: string): Promise<string> {
    const hash = createHash('sha256');
    const visit = async (path: string): Promise<void> => {
      const stats = await lstat(path, { bigint: true }).catch((error: NodeJS.ErrnoException) => {
        if (error.code === 'ENOENT') return null;
        throw error;
      });
      if (!stats) {
        hash.update(`${path}:missing\n`);
        return;
      }
      if (stats.isDirectory()) {
        for (const entry of (await readdir(path)).sort()) {
          if (entry.endsWith('.tmp')) continue;
          await visit(join(path, entry));
        }
      } else hash.update(`${path}:${stats.ino}:${stats.size}:${stats.mtimeNs}:${stats.ctimeNs}\n`);
    };
    for (const path of [
      DOTAGENTS_LAYOUT.agentsMd,
      DOTAGENTS_LAYOUT.toolsDir,
      DOTAGENTS_LAYOUT.hooksDir,
      DOTAGENTS_LAYOUT.skillsDir,
      DOTAGENTS_LAYOUT.agentsDir,
      DOTAGENTS_LAYOUT.linesDir,
      DOTAGENTS_LAYOUT.commandsDir,
      DOTAGENTS_LAYOUT.triggersDir,
      DOTAGENTS_LAYOUT.improvementsDir,
      'conversations',
      DOTAGENTS_LAYOUT.knowledgeDir,
    ])
      await visit(join(root, path));
    return hash.digest('hex');
  }
}
