import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { ProjectVisibility } from '@/server/shared/enums/project/project-visibility.enum';
import type { ProjectSnapshot } from '@/server/shared/schemas/project-snapshot.schema';
import type { ProjectEntity } from '../entities/project.entity';
import { ProjectRepository } from '../repositories/project.repository';
import { ApplyProjectSnapshotUseCase } from './apply-project-snapshot.use-case';
import { LinkProjectToRemoteUseCase } from './link-project-to-remote.use-case';

export type ImportRemoteProjectInput = {
  id: string;
  name: string;
  emoji: string | null;
  description: string | null;
  visibility: ProjectVisibility;
  ownerId: string;
  inviteCode?: string | null;
  version: number;
  snapshot?: ProjectSnapshot;
};

@Injectable()
export class ImportRemoteProjectsUseCase {
  constructor(
    @InjectPinoLogger(ImportRemoteProjectsUseCase.name)
    private readonly logger: PinoLogger,
    private readonly projectRepository: ProjectRepository,
    private readonly applyProjectSnapshotUseCase: ApplyProjectSnapshotUseCase,
    private readonly linkProjectToRemoteUseCase: LinkProjectToRemoteUseCase,
  ) {}

  async execute(remotes: ImportRemoteProjectInput[]): Promise<ProjectEntity[]> {
    this.logger.info(`Importing ${remotes.length} remote projects`);

    const locals = await this.projectRepository.findAll();
    const localByRemoteId = new Map(locals.filter((project) => project.remoteId).map((project) => [project.remoteId, project]));

    for (const remote of remotes) {
      const existing = localByRemoteId.get(remote.id);
      let projectId = existing?.id;

      if (existing) {
        await this.projectRepository.update(existing.id, {
          name: remote.name,
          emoji: remote.emoji,
          description: remote.description,
          visibility: remote.visibility,
          ownerId: remote.ownerId,
          remoteVersion: remote.version,
        });
      } else {
        const created = await this.projectRepository.create({
          name: remote.name,
          emoji: remote.emoji,
          description: remote.description,
          visibility: remote.visibility,
          ownerId: remote.ownerId,
          inviteCode: remote.inviteCode ?? null,
          remoteId: remote.id,
          remoteVersion: remote.version,
          syncEnabled: Boolean(remote.snapshot),
        });
        projectId = created.id;
        localByRemoteId.set(remote.id, created);
      }

      if (!projectId) {
        continue;
      }

      await this.linkProjectToRemoteUseCase.execute({
        projectId,
        remoteId: remote.id,
        remoteVersion: remote.version,
      });

      if (remote.snapshot) {
        await this.applyProjectSnapshotUseCase.execute(projectId, remote.snapshot);
      }
    }

    return this.projectRepository.findAll();
  }
}
