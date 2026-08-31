import { Injectable, type OnApplicationBootstrap, type OnApplicationShutdown } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { ProjectRepository } from '@/server/lilka/projects/domain/repositories/project.repository';
import { BuildProjectSnapshotUseCase } from '@/server/lilka/projects/domain/use-cases/build-project-snapshot.use-case';
import { HarnessFilesystemStore } from './harness-filesystem.store';
import { HarnessMigrationService } from './harness-migration.service';

const REFRESH_INTERVAL_MS = 15_000;

/** Keeps configured Git-owned Harness projections and their incremental journal current. */
@Injectable()
export class HarnessProjectionRefreshService implements OnApplicationBootstrap, OnApplicationShutdown {
  private timer?: ReturnType<typeof setInterval>;
  private running = false;

  constructor(
    private readonly projects: ProjectRepository,
    private readonly snapshots: BuildProjectSnapshotUseCase,
    private readonly filesystem: HarnessFilesystemStore,
    private readonly migration: HarnessMigrationService,
    @InjectPinoLogger(HarnessProjectionRefreshService.name) private readonly logger: PinoLogger,
  ) {}

  onApplicationBootstrap(): void {
    void this.refresh().catch((error) => this.logger.warn(`Initial Harness projection refresh failed: ${this.message(error)}`));
    this.timer = setInterval(() => {
      void this.refresh().catch((error) => this.logger.warn(`Harness projection refresh failed: ${this.message(error)}`));
    }, REFRESH_INTERVAL_MS);
    this.timer.unref?.();
  }

  onApplicationShutdown(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
  }

  async refresh(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      const projects = await this.projects.findAll();
      for (const project of projects) {
        const root = project.localFolderPath?.trim();
        if (!root || !(await this.filesystem.isConfigured(root))) continue;
        try {
          const snapshot = await this.snapshots.execute(project.id);
          await this.migration.migrateV4(root, snapshot);
        } catch (error) {
          this.logger.warn(`projectId="${project.id}" Harness projection refresh failed: ${this.message(error)}`);
        }
      }
    } finally {
      this.running = false;
    }
  }

  private message(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
  }
}
