import { Injectable, type OnApplicationBootstrap, type OnApplicationShutdown } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { DataSource, EntitySubscriberInterface, InsertEvent, RemoveEvent, UpdateEvent } from 'typeorm';
import { ProjectRepository } from '@/server/lilka/projects/domain/repositories/project.repository';
import { BuildProjectSnapshotUseCase } from '@/server/lilka/projects/domain/use-cases/build-project-snapshot.use-case';
import { HarnessFilesystemStore } from './harness-filesystem.store';
import { HarnessLocationResolver } from './harness-location-resolver.service';
import { HarnessMigrationService } from './harness-migration.service';

const INVALIDATION_DEBOUNCE_MS = 300;
const PROJECTED_TABLES = new Set([
  'project_entity',
  'agent_entity',
  'agency_entity',
  'step_entity',
  'command_entity',
  'trigger_entity',
  'system_behavior_setting_entity',
  'memory_entry_entity',
  'memory_profile_entity',
  'memory_scope_setting_entity',
  'provider_entity',
  'model_entity',
  'mcp_entity',
  'skill_entity',
  'skill_file_entity',
  'improvement_proposal_entity',
]);

/** Keeps configured Git-owned Harness projections and their incremental journal current. */
@Injectable()
export class HarnessProjectionRefreshService implements OnApplicationBootstrap, OnApplicationShutdown {
  private timer?: ReturnType<typeof setInterval>;
  private running = false;
  private rerun = false;
  private readonly dirtyProjects = new Set<string>();
  private subscriber?: EntitySubscriberInterface;

  constructor(
    private readonly projects: ProjectRepository,
    private readonly snapshots: BuildProjectSnapshotUseCase,
    private readonly filesystem: HarnessFilesystemStore,
    private readonly location: HarnessLocationResolver,
    private readonly migration: HarnessMigrationService,
    @InjectDataSource() private readonly dataSource: DataSource,
    @InjectPinoLogger(HarnessProjectionRefreshService.name) private readonly logger: PinoLogger,
  ) {}

  onApplicationBootstrap(): void {
    void this.refresh().catch((error) => this.logger.warn(`Initial Harness projection refresh failed: ${this.message(error)}`));
    this.subscriber = {
      afterInsert: (event: InsertEvent<unknown>) => this.captureMutation(event),
      afterUpdate: (event: UpdateEvent<unknown>) => this.captureMutation(event),
      afterRemove: (event: RemoveEvent<unknown>) => this.captureMutation(event),
    };
    this.dataSource.subscribers.push(this.subscriber);
  }

  onApplicationShutdown(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
    if (this.subscriber) {
      const index = this.dataSource.subscribers.indexOf(this.subscriber);
      if (index >= 0) this.dataSource.subscribers.splice(index, 1);
    }
    this.subscriber = undefined;
  }

  invalidate(projectId?: string | null): void {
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
    const previous = ('databaseEntity' in event ? event.databaseEntity : null) as Record<string, unknown> | null;
    if (event.metadata.tableName.startsWith('memory_')) {
      if (previous?.scopeType === 'project' && typeof previous.scopeId === 'string' && (entity?.scopeType !== 'project' || entity.scopeId !== previous.scopeId)) {
        this.invalidate(previous.scopeId);
      }
      if (entity?.scopeType !== 'project') return;
    }
    const projectId =
      typeof entity?.projectId === 'string'
        ? entity.projectId
        : typeof entity?.scopeProjectId === 'string'
          ? entity.scopeProjectId
          : event.metadata.tableName.startsWith('memory_') && typeof entity?.scopeId === 'string'
            ? entity.scopeId
            : null;
    this.invalidate(projectId);
  }

  private async refreshDirty(): Promise<void> {
    const dirty = new Set(this.dirtyProjects);
    this.dirtyProjects.clear();
    await this.refresh(dirty.has('*') ? undefined : dirty);
  }

  async refresh(projectIds?: Set<string>): Promise<void> {
    if (this.running) {
      this.rerun = true;
      return;
    }
    this.running = true;
    try {
      const projects = await this.projects.findAll();
      for (const project of projects) {
        if (projectIds && !projectIds.has(project.id)) continue;
        if (!project.localFolderPath?.trim() && !project.harnessRepositoryPath?.trim()) continue;
        let harnessRoot: string;
        try {
          harnessRoot = this.location.resolveForProject(project).harnessRoot;
        } catch {
          continue;
        }
        if (!(await this.filesystem.isConfigured(harnessRoot))) continue;
        try {
          const snapshot = await this.snapshots.execute(project.id);
          await this.migration.migrateV4(harnessRoot, snapshot, project.id);
        } catch (error) {
          this.logger.warn(`projectId="${project.id}" Harness projection refresh failed: ${this.message(error)}`);
        }
      }
    } finally {
      this.running = false;
      if (this.rerun || this.dirtyProjects.size > 0) {
        this.rerun = false;
        this.invalidate();
      }
    }
  }

  private message(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
  }
}
