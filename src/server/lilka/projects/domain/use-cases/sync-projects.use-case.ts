import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { ProjectSyncContract } from '../contracts/project-sync.contract';
import { ProjectRepository } from '../repositories/project.repository';

@Injectable()
export class SyncProjectsUseCase {
  private syncInterval: ReturnType<typeof setInterval> | null = null;

  constructor(
    @InjectPinoLogger(SyncProjectsUseCase.name)
    private readonly logger: PinoLogger,
    private readonly repository: ProjectRepository,
    private readonly projectSync: ProjectSyncContract,
  ) {
    this.startPeriodicSync();
  }

  async execute(): Promise<void> {
    try {
      await this.pushLocalProjects();
      await this.pullRemoteProjects();
    } catch (err) {
      this.logger.warn(`Project sync failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  private async pushLocalProjects(): Promise<void> {
    const locals = await this.repository.findAll();
    for (const project of locals) {
      if (!project.remoteId) {
        // Push new project to API
        try {
          const remote = await this.projectSync.createRemoteProject({
            name: project.name,
            emoji: project.emoji,
            description: project.description,
            visibility: project.visibility,
            snapshot: {},
          });
          project.remoteId = remote.id;
          project.remoteVersion = remote.version;
          await this.repository.update(project.id, { remoteId: remote.id, remoteVersion: remote.version } as any);
          this.logger.info(`Pushed project ${project.id} → remote ${remote.id}`);
        } catch {
          // Skip on failure
        }
      } else {
        // Sync existing project
        try {
          const result = await this.projectSync.syncRemoteProject(project.remoteId, project.remoteVersion, {});
          if (result.status === 'conflict') {
            // Remote wins — update local version
            project.remoteVersion = result.version;
            await this.repository.update(project.id, { remoteVersion: result.version } as any);
            this.logger.info(`Conflict resolved for project ${project.id}, updated to version ${result.version}`);
          } else {
            project.remoteVersion = result.version;
            await this.repository.update(project.id, { remoteVersion: result.version } as any);
          }
        } catch {
          // Skip on failure
        }
      }
    }
  }

  private async pullRemoteProjects(): Promise<void> {
    const remotes = await this.projectSync.listRemoteProjects();
    const locals = await this.repository.findAll();
    const localRemoteIds = new Set(locals.map((p) => p.remoteId).filter(Boolean));

    for (const remote of remotes) {
      if (!localRemoteIds.has(remote.id)) {
        // New remote project — create locally
        await this.repository.create({
          name: remote.name,
          emoji: remote.emoji,
          description: remote.description,
          visibility: remote.visibility,
          inviteCode: remote.inviteCode,
          remoteId: remote.id,
          remoteVersion: remote.version,
        } as any);
        this.logger.info(`Pulled remote project ${remote.id} → local`);
      }
    }
  }

  private startPeriodicSync(): void {
    this.syncInterval = setInterval(() => this.execute().catch(() => {}), 60_000);
  }
}
