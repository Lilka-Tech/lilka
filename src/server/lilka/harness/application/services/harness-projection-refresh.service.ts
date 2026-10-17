import { AsyncLocalStorage } from 'node:async_hooks';
import { createHash } from 'node:crypto';
import { lstat, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { type BeforeApplicationShutdown, Inject, Injectable, type OnApplicationBootstrap, type OnApplicationShutdown, Optional } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { InjectPinoLogger, type PinoLogger } from 'nestjs-pino';
import { DataSource, EntitySubscriberInterface, InsertEvent, QueryRunner, RemoveEvent, UpdateEvent } from 'typeorm';
import { ConversationEntity } from '@/server/lilka/conversations/domain/entities/conversation.entity';
import { LocalBootstrapState } from '@/server/lilka/database/local-bootstrap-state.service';
import { HarnessLocationResolver } from '@/server/lilka/harness/application/services/harness-location-resolver.service';
import { HarnessFilesystemStore } from '@/server/lilka/harness/domain/services/harness-filesystem.store';
import { HarnessMigrationService } from '@/server/lilka/harness/domain/services/harness-migration.service';
import { PortableDatabaseHistoryImporter } from '@/server/lilka/harness/history/portable-database-history-importer.service';
import { PortableDatabaseHistoryProjector } from '@/server/lilka/harness/history/portable-database-history-projector.service';
import { PortableSnapshotHistoryProjector } from '@/server/lilka/harness/history/portable-snapshot-history-projector.service';
import { PortableManifestStore } from '@/server/lilka/harness/portable/portable-manifest.store';
import { withPortableRootLock } from '@/server/lilka/harness/portable/portable-root-lock';
import { PortableSyncStateService } from '@/server/lilka/harness/portable/portable-sync-state.service';
import { PortableConfigurationReconciliationService } from '@/server/lilka/harness/portable-resources/portable-configuration-reconciliation.service';
import { KnowledgePortableService } from '@/server/lilka/knowledge-labs/domain/services/knowledge-portable.service';
import type { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { ProjectRepository } from '@/server/lilka/projects/domain/repositories/project.repository';
import { ApplyProjectSnapshotUseCase } from '@/server/lilka/projects/domain/use-cases/apply-project-snapshot.use-case';
import { BuildProjectSnapshotUseCase } from '@/server/lilka/projects/domain/use-cases/build-project-snapshot.use-case';
import { isHomeProjectPath } from '@/server/shared/helpers/git-workspace.helper';
import { RuntimeLivenessService } from '@/server/shared/modules/runtime/runtime-liveness.service';
import type { UUID } from '@/server/shared/types/uuid';
import { resolveLilkaDataDirectory } from '../../../../shared/helpers/lilka-data-directory';
import type { ResolvedPortableRoot } from '../../portable/portable-root.types';

const INVALIDATION_DEBOUNCE_MS = 300;
// A projection that keeps failing (e.g. a resource changed outside projection)
// must not be retried on every mutation. Back off per project with exponential
// growth so a persistent failure settles into occasional retries instead of a
// tight reconcile loop, while healthy projects stay responsive.
const FAILURE_BACKOFF_BASE_MS = 5_000;
const FAILURE_BACKOFF_MAX_MS = 5 * 60_000;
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
  'execution_trace_entity',
  'recording_entity',
  'tools',
  'custom_tool_pack',
  'custom_tool_revision',
  'native_plugin',
  'native_plugin_version',
  'native_plugin_component',
  'native_plugin_requirement',
  'native_plugin_agent_binding',
  'agency_version_entity',
  'tool_call_permission',
  'project_workspace_bundle_entity',
  'project_workspace_lineage_entity',
  'project_workspace_revision_set_entity',
  'project_workspace_revision_entity',
  'project_workspace_promotion_entity',
]);

/** Keeps configured Git-owned Harness projections and their incremental journal current. */
@Injectable()
export class HarnessProjectionRefreshService implements OnApplicationBootstrap, BeforeApplicationShutdown, OnApplicationShutdown {
  private timer?: ReturnType<typeof setInterval>;
  private pollTimer?: ReturnType<typeof setInterval>;
  private readonly portableFingerprints = new Map<string, string>();
  private readonly legacyProjectionStates = new Map<string, { fingerprint: string; mutationVersion: number }>();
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
    private readonly filesystem: HarnessFilesystemStore,
    private readonly location: HarnessLocationResolver,
    private readonly migration: HarnessMigrationService,
    @InjectDataSource() private readonly dataSource: DataSource,
    @InjectPinoLogger(HarnessProjectionRefreshService.name) private readonly logger: PinoLogger,
    @Optional() private readonly portableHistory?: PortableSnapshotHistoryProjector,
    @Optional() private readonly portableDatabaseHistory?: PortableDatabaseHistoryProjector,
    @Optional() private readonly portableConfigurationReconciliation?: PortableConfigurationReconciliationService,
    @Optional() private readonly portableManifests?: PortableManifestStore,
    @Optional() private readonly applySnapshot?: ApplyProjectSnapshotUseCase,
    @Optional() private readonly portableHistoryImport?: PortableDatabaseHistoryImporter,
    @Optional() @Inject(KnowledgePortableService) private readonly knowledgePortable?: KnowledgePortableService,
    @Optional() private readonly bootstrapState?: LocalBootstrapState,
    @Optional() private readonly portableSyncState?: PortableSyncStateService,
    @Optional() private readonly runtimeLiveness?: RuntimeLivenessService,
  ) {}

  onApplicationBootstrap(): void {
    this.stopped = false;
    // The bootstrap state is completed by the root orchestrator after migrations,
    // canonical seeds and runtime registration. A timer alone cannot establish this ordering.
    setTimeout(() => {
      if (this.stopped) return;
      void this.refresh().catch((error) => this.logger.warn(`Initial Harness projection refresh failed: ${this.message(error)}`));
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
    // Files can be replaced by Git, another installation or an editor. Polling
    // also works on Docker bind mounts where fs.watch delivery is unreliable.
    this.pollTimer = setInterval(() => {
      void this.refresh().catch((error) => this.logger.warn(`Portable filesystem refresh failed: ${this.message(error)}`));
    }, 1_000);
    this.pollTimer.unref?.();
  }

  /**
   * Runs before the TypeORM DataSource is torn down. Stop scheduling new work
   * and drain any refresh already in flight so a long async projection does not
   * issue queries against a handle the shutdown is about to close, which would
   * surface as SQLITE_MISUSE: Database handle is closed.
   */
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
      // A failing in-flight refresh already logs its own warning; shutdown must proceed regardless.
    }
  }

  onApplicationShutdown(): void {
    this.stopped = true;
    this.rerun = false;
    this.dirtyProjects.clear();
    this.failureBackoff.clear();
    this.mutationVersions.clear();
    this.portableFingerprints.clear();
    this.legacyProjectionStates.clear();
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
      void this.refreshDirty().catch((error) => this.logger.warn(`Harness projection refresh failed: ${this.message(error)}`));
    }, INVALIDATION_DEBOUNCE_MS);
    this.timer.unref?.();
  }

  private captureMutation(event: InsertEvent<unknown> | UpdateEvent<unknown> | RemoveEvent<unknown>): void {
    if (!PROJECTED_TABLES.has(event.metadata.tableName)) return;
    // A projection imports its own snapshot into SQLite. Publishing those
    // writes again creates a permanent refresh loop and races chat trace writes.
    if (this.projectionContext.getStore()) return;
    const entity = (event.entity ?? ('databaseEntity' in event ? event.databaseEntity : null)) as Record<string, unknown> | null;
    const projectId =
      typeof entity?.projectId === 'string'
        ? entity.projectId
        : typeof entity?.originProjectId === 'string'
          ? entity.originProjectId
          : typeof entity?.scopeProjectId === 'string'
            ? entity.scopeProjectId
            : null;
    if (event.metadata.tableName === 'message_entity' && !projectId) {
      const conversationId = typeof entity?.conversationId === 'string' ? entity.conversationId : null;
      if (!conversationId) {
        // Repository.update emits only the supplied partial fields; no owning
        // conversation can be recovered from this event. Preserve the mutation
        // instead of silently leaving portable history stale.
        this.mutationVersions.set('*', ++this.mutationVersion);
        this.invalidate();
        return;
      }
      // Messages do not store projectId. Resolve their conversation instead of
      // refreshing every unrelated project after each chat message.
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
    // Projection/import writes emit the same TypeORM events as user edits. Only
    // mutations outside this async operation can resolve its failed input.
    this.mutationVersions.set(projectId ?? '*', ++this.mutationVersion);
    this.invalidate(projectId);
  }

  private projectMutationVersion(projectId: string): number {
    return Math.max(this.mutationVersions.get(projectId) ?? 0, this.mutationVersions.get('*') ?? 0);
  }

  private async refreshDirty(): Promise<void> {
    const dirty = new Set(this.dirtyProjects);
    this.dirtyProjects.clear();
    await this.refresh(dirty.has('*') ? undefined : dirty, dirty.has('*'));
  }

  async refresh(projectIds?: Set<string>, localInvalidation = false): Promise<void> {
    if (this.shouldAbort() || (this.bootstrapState && !this.bootstrapState.isComplete())) return;
    // The projection imports snapshots into SQLite. SQLite has ONE transaction
    // per connection, so running a projection import while a conversation
    // generation is writing (messages/traces) makes their transactions collide
    // on the shared connection — surfacing as "cannot start a transaction
    // within a transaction", "cannot commit - no transaction is active" or
    // "Transaction is not started yet", which aborts the generation. Projection
    // is bookkeeping and can wait: defer while any generation is active and let
    // the 1s poll (and mutation invalidations) retry once they finish.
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
    // Track the in-flight run so shutdown can await it before the DataSource is
    // torn down, preventing queries against a closed SQLite handle.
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
    const harnessRoot = this.projectHarnessRoot(project);
    if (!harnessRoot) return false;
    const attempt = {
      backoff: this.failureBackoff.get(project.id),
      mutationVersion: this.projectMutationVersion(project.id),
      now: context.now,
      epoch: context.epoch,
    };
    const portable = await this.resolvePortableRoot(project);
    if (portable && this.isPortableProjection(portable)) {
      return this.refreshPortableProject(project, portable, { ...attempt, projectIds: context.projectIds, localInvalidation: context.localInvalidation });
    }
    return this.refreshLegacyProject(project, harnessRoot, attempt, context.localInvalidation || Boolean(context.projectIds?.has(project.id)));
  }

  private isProjectInScope(project: ProjectEntity, projectIds?: Set<string>): boolean {
    if (projectIds && !projectIds.has(project.id)) return false;
    if (isHomeProjectPath(project.localFolderPath)) return false;
    if (!project.localFolderPath?.trim() && !project.harnessRepositoryPath?.trim()) return false;
    return project.harnessSharingEnabled && project.harnessAdoptionStatus === 'adopted';
  }

  private projectHarnessRoot(project: ProjectEntity): string | null {
    try {
      return this.location.resolveForProject(project).harnessRoot;
    } catch {
      return null;
    }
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
    await this.projectPortableConfiguration(project, portable);
    this.failureBackoff.delete(project.id);
    this.portableSyncState?.clearProjectionFailure(project.id);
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
    // Snapshot reads can open their own short transactions. Only a concurrent
    // mutation (or a transaction still in progress) makes this snapshot stale.
    if (this.activeTransactions.size === 0 && this.projectMutationVersion(projectId) === mutationVersion) return false;
    this.rerun = true;
    return true;
  }

  private async projectPortableConfiguration(project: ProjectEntity, portable: ResolvedPortableRoot): Promise<void> {
    if (!this.portableConfigurationReconciliation || !this.portableManifests) throw new Error('Portable configuration reconciler is unavailable');
    await this.projectionContext.run(true, () =>
      withPortableRootLock(portable.root, async () => {
        await this.knowledgePortable?.sync(project.id, portable.root);
        const reconciliation = await this.portableConfigurationReconciliation!.synchronize(
          portable.root,
          project.id,
          () => this.snapshots.execute(project.id, { includePortableKnowledge: true, automaticSharing: true }),
          async (snapshot, removedResources) => {
            const applySnapshot = this.applySnapshot;
            if (!applySnapshot) throw new Error('Portable configuration importer is unavailable');
            await applySnapshot.execute(project.id, snapshot, { reviewedHarness: false, portableDeletions: removedResources });
          },
        );
        if (reconciliation.conflicts.length) throw new Error(`Portable configuration conflicts require review: ${JSON.stringify(reconciliation.conflicts)}`);
        await this.projectPortableHistory(project, portable);
        this.portableFingerprints.set(project.id, await this.portableFingerprint(portable.root));
      }),
    );
  }

  private async projectPortableHistory(project: ProjectEntity, portable: ResolvedPortableRoot): Promise<void> {
    const localRoot = join(resolveLilkaDataDirectory(), 'portable', project.id);
    if (this.portableHistoryImport) await this.portableHistoryImport.importProject(portable.root, localRoot, project.id);
    if (this.portableDatabaseHistory) await this.portableDatabaseHistory.projectProject(portable.root, project.id);
    else {
      if (!this.portableHistory) throw new Error('Portable history projector is unavailable');
      await this.portableHistory.project(portable.root, await this.snapshots.execute(project.id));
    }
    if (this.portableHistoryImport) await this.portableHistoryImport.importProject(portable.root, localRoot, project.id);
  }

  private async recordPortableFailure(project: ProjectEntity, portable: ResolvedPortableRoot, mutationVersion: number, error: unknown): Promise<void> {
    this.portableSyncState?.recordProjectionFailure(project.id, portable.root, error);
    const fingerprint = await this.portableFingerprint(portable.root).catch(() => undefined);
    this.registerFailure(project.id, fingerprint, mutationVersion);
    this.logger.warn(`projectId="${project.id}" portable history projection failed: ${this.message(error)}`);
  }

  private async refreshLegacyProject(project: ProjectEntity, harnessRoot: string, attempt: ProjectionAttempt, invalidated = false): Promise<boolean> {
    try {
      const fingerprint = await this.legacyFingerprint(harnessRoot);
      const previous = this.legacyProjectionStates.get(project.id);
      if (!invalidated && previous?.fingerprint === fingerprint && previous.mutationVersion === attempt.mutationVersion) return false;
      const snapshot = await this.prepareLegacyRefresh(project, harnessRoot, attempt);
      if (!snapshot) return false;
      if (this.shouldAbort()) return true;
      if (this.projectionTransactionChanged(project.id, attempt.mutationVersion)) return false;
      await this.projectionContext.run(true, () => this.migration.migrateV4(harnessRoot, snapshot, project.id));
      this.legacyProjectionStates.set(project.id, {
        fingerprint: await this.legacyFingerprint(harnessRoot),
        mutationVersion: this.projectMutationVersion(project.id),
      });
      this.failureBackoff.delete(project.id);
    } catch (error) {
      this.registerFailure(project.id);
      this.logger.warn(`projectId="${project.id}" Harness projection refresh failed: ${this.message(error)}`);
    }
    return false;
  }

  private async prepareLegacyRefresh(project: ProjectEntity, harnessRoot: string, attempt: ProjectionAttempt) {
    const { backoff, mutationVersion, now } = attempt;
    if (backoff && backoff.until > now && backoff.mutationVersion === mutationVersion) return null;
    if (!(await this.filesystem.isConfigured(harnessRoot))) return null;
    const current = await this.projects.findById(project.id);
    if (!current?.harnessSharingEnabled || current.harnessAdoptionStatus !== 'adopted') return null;
    await this.filesystem.readManifest(harnessRoot);
    return this.snapshots.execute(project.id);
  }

  /** Record an exponentially growing cooldown so a persistently failing project stops looping. */
  private registerFailure(projectId: string, fingerprint?: string, mutationVersion = this.projectMutationVersion(projectId)): void {
    const previous = this.failureBackoff.get(projectId);
    const failures = (previous?.failures ?? 0) + 1;
    const delay = Math.min(FAILURE_BACKOFF_BASE_MS * 2 ** (failures - 1), FAILURE_BACKOFF_MAX_MS);
    this.failureBackoff.set(projectId, { until: Date.now() + delay, failures, fingerprint, mutationVersion });
  }

  /** Wake up once the nearest cooldown elapses so a backed-off project is retried without new mutations. */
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
        this.invalidate();
      },
      Math.max(soonest - now, 0),
    );
    this.backoffTimer.unref?.();
  }

  private message(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
  }

  /** A refresh must not touch the database once shutdown began or the handle was closed. */
  private shouldAbort(): boolean {
    // A real DataSource reports isInitialized === false once destroyed. Test doubles
    // omit the flag entirely, so only an explicit false aborts an in-flight refresh.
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
          if (entry.endsWith('.lock') || entry.endsWith('.tmp') || entry.startsWith('.lilka-sync')) continue;
          await visit(join(path, entry));
        }
      } else hash.update(`${path}:${stats.ino}:${stats.size}:${stats.mtimeNs}:${stats.ctimeNs}\n`);
    };
    for (const path of [
      'agents.md',
      'lilka.json',
      '.lilka-skill-publication.json',
      'skills',
      'guides',
      'lilka-agents',
      'agencies',
      'conversations',
      'agency-tasks',
      'knowledge',
    ])
      await visit(join(root, path));
    return hash.digest('hex');
  }

  private async legacyFingerprint(root: string): Promise<string> {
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
          if (entry.endsWith('.lock') || entry.endsWith('.tmp')) continue;
          await visit(join(path, entry));
        }
      } else hash.update(`${path}:${stats.ino}:${stats.size}:${stats.mtimeNs}:${stats.ctimeNs}\n`);
    };
    for (const path of ['manifest.yaml', 'workspace.yaml', 'resources', 'events']) await visit(join(root, path));
    return hash.digest('hex');
  }
}
