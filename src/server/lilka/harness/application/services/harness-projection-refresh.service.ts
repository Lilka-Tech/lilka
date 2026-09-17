import { Injectable, type OnApplicationBootstrap, type OnApplicationShutdown, Optional } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { DataSource, EntitySubscriberInterface, InsertEvent, QueryRunner, RemoveEvent, UpdateEvent } from 'typeorm';
import { HarnessLocationResolver } from '@/server/lilka/harness/application/services/harness-location-resolver.service';
import { HarnessFilesystemStore } from '@/server/lilka/harness/domain/services/harness-filesystem.store';
import { HarnessMigrationService } from '@/server/lilka/harness/domain/services/harness-migration.service';
import { PortableDatabaseHistoryProjector } from '@/server/lilka/harness/history/portable-database-history-projector.service';
import { PortableSnapshotHistoryProjector } from '@/server/lilka/harness/history/portable-snapshot-history-projector.service';
import { PortableManifestStore } from '@/server/lilka/harness/portable/portable-manifest.store';
import { PortableConfigurationReconciliationService } from '@/server/lilka/harness/portable-resources/portable-configuration-reconciliation.service';
import { ProjectRepository } from '@/server/lilka/projects/domain/repositories/project.repository';
import { ApplyProjectSnapshotUseCase } from '@/server/lilka/projects/domain/use-cases/apply-project-snapshot.use-case';
import { BuildProjectSnapshotUseCase } from '@/server/lilka/projects/domain/use-cases/build-project-snapshot.use-case';
import { isHomeProjectPath } from '@/server/shared/helpers/git-workspace.helper';

const INVALIDATION_DEBOUNCE_MS = 300;
// A projection that keeps failing (e.g. a resource changed outside projection)
// must not be retried on every mutation. Back off per project with exponential
// growth so a persistent failure settles into occasional retries instead of a
// tight reconcile loop, while healthy projects stay responsive.
const FAILURE_BACKOFF_BASE_MS = 5_000;
const FAILURE_BACKOFF_MAX_MS = 5 * 60_000;
const PROJECTED_TABLES = new Set([
  'project_entity',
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
export class HarnessProjectionRefreshService implements OnApplicationBootstrap, OnApplicationShutdown {
  private timer?: ReturnType<typeof setInterval>;
  private running = false;
  private stopped = false;
  private rerun = false;
  private readonly dirtyProjects = new Set<string>();
  private readonly failureBackoff = new Map<string, { until: number; failures: number }>();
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
  ) {}

  onApplicationBootstrap(): void {
    this.stopped = false;
    // Defer the initial refresh so it does not run concurrently with the
    // synchronous bootstrap seeds/migrations. SQLite has a single connection and
    // a single transaction at a time; a projection refresh that opens a
    // transaction while a seed migration is mid-transaction fails with
    // "cannot start a transaction within a transaction". A macrotask defer lets
    // the bootstrap seed window drain first; the invalidate() debounce and the
    // activeTransactions guard cover any writes that arrive afterwards.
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
  }

  onApplicationShutdown(): void {
    this.stopped = true;
    this.rerun = false;
    this.dirtyProjects.clear();
    this.failureBackoff.clear();
    this.activeTransactions.clear();
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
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
    if (this.rerun || this.dirtyProjects.size > 0) this.invalidate();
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
    const entity = (event.entity ?? ('databaseEntity' in event ? event.databaseEntity : null)) as Record<string, unknown> | null;
    const projectId =
      typeof entity?.projectId === 'string'
        ? entity.projectId
        : typeof entity?.originProjectId === 'string'
          ? entity.originProjectId
          : typeof entity?.scopeProjectId === 'string'
            ? entity.scopeProjectId
            : null;
    this.invalidate(projectId);
  }

  private async refreshDirty(): Promise<void> {
    const dirty = new Set(this.dirtyProjects);
    this.dirtyProjects.clear();
    await this.refresh(dirty.has('*') ? undefined : dirty);
  }

  async refresh(projectIds?: Set<string>): Promise<void> {
    if (this.stopped) return;
    if (this.activeTransactions.size > 0) {
      this.rerun = true;
      return;
    }
    if (this.running) {
      this.rerun = true;
      return;
    }
    this.running = true;
    const epoch = this.transactionEpoch;
    const now = Date.now();
    try {
      const projects = await this.projects.findAll();
      for (const project of projects) {
        if (this.stopped) return;
        if (projectIds && !projectIds.has(project.id)) continue;
        // The home/Default project is not Git-backed and has no repository to project into.
        if (isHomeProjectPath(project.localFolderPath)) continue;
        if (!project.localFolderPath?.trim() && !project.harnessRepositoryPath?.trim()) continue;
        if (!project.harnessSharingEnabled || project.harnessAdoptionStatus !== 'adopted') continue;
        // Skip a project still cooling down from a recent failure so a persistent
        // fault does not spin the reconcile loop; it will be retried when the
        // backoff window elapses (see scheduleBackoffRetry).
        const backoff = this.failureBackoff.get(project.id);
        if (backoff && backoff.until > now) continue;
        let harnessRoot: string;
        try {
          harnessRoot = this.location.resolveForProject(project).harnessRoot;
        } catch {
          continue;
        }
        const portable =
          typeof this.location.resolvePortableForProject === 'function' ? await this.location.resolvePortableForProject(project).catch(() => null) : null;
        if (portable?.migrationState === 'migrated') {
          try {
            const current = await this.projects.findById(project.id);
            if (!current?.harnessSharingEnabled || current.harnessAdoptionStatus !== 'adopted') continue;
            if (this.stopped) return;
            if (this.activeTransactions.size > 0 || this.transactionEpoch !== epoch) {
              this.rerun = true;
              continue;
            }
            if (!this.portableConfigurationReconciliation || !this.portableManifests) throw new Error('Portable configuration reconciler is unavailable');
            const snapshot = await this.snapshots.execute(project.id);
            const manifest = await this.portableManifests.read(portable.root);
            const reconciliation = await this.portableConfigurationReconciliation.reconcile(portable.root, snapshot, manifest);
            await this.portableManifests.write(portable.root, reconciliation.manifest);
            if (reconciliation.conflicts.length)
              throw new Error(`Portable configuration conflicts require review: ${reconciliation.conflicts.map((item) => item.identity).join(', ')}`);
            if (reconciliation.changedSnapshot) {
              if (!this.applySnapshot) throw new Error('Portable configuration importer is unavailable');
              await this.applySnapshot.execute(project.id, reconciliation.snapshot, { reviewedHarness: false });
            }
            if (this.portableDatabaseHistory) await this.portableDatabaseHistory.projectProject(portable.root, project.id);
            else {
              if (!this.portableHistory) throw new Error('Portable history projector is unavailable');
              await this.portableHistory.project(portable.root, await this.snapshots.execute(project.id));
            }
            this.failureBackoff.delete(project.id);
          } catch (error) {
            this.registerFailure(project.id);
            this.logger.warn(`projectId="${project.id}" portable history projection failed: ${this.message(error)}`);
          }
          continue;
        }
        if (!(await this.filesystem.isConfigured(harnessRoot))) continue;
        try {
          const current = await this.projects.findById(project.id);
          if (!current?.harnessSharingEnabled || current.harnessAdoptionStatus !== 'adopted') continue;
          await this.filesystem.readManifest(harnessRoot);
          const snapshot = await this.snapshots.execute(project.id);
          if (this.stopped) return;
          if (this.activeTransactions.size > 0 || this.transactionEpoch !== epoch) {
            this.rerun = true;
            continue;
          }
          await this.migration.migrateV4(harnessRoot, snapshot, project.id);
          this.failureBackoff.delete(project.id);
        } catch (error) {
          this.registerFailure(project.id);
          this.logger.warn(`projectId="${project.id}" Harness projection refresh failed: ${this.message(error)}`);
        }
      }
    } finally {
      this.running = false;
      if (!this.stopped && (this.rerun || this.dirtyProjects.size > 0)) {
        this.rerun = false;
        this.invalidate();
      }
      this.scheduleBackoffRetry();
    }
  }

  /** Record an exponentially growing cooldown so a persistently failing project stops looping. */
  private registerFailure(projectId: string): void {
    const previous = this.failureBackoff.get(projectId);
    const failures = (previous?.failures ?? 0) + 1;
    const delay = Math.min(FAILURE_BACKOFF_BASE_MS * 2 ** (failures - 1), FAILURE_BACKOFF_MAX_MS);
    this.failureBackoff.set(projectId, { until: Date.now() + delay, failures });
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
}
